import * as vscode from "vscode";
import { execFile } from "node:child_process";
import { Action, Choice, plan, readProject } from "./plan";

import { launch, Update } from "./startup";

const pending = new Map<string, AbortController>();

async function choose(title: string, values: string[]) {
  return values.length === 1
    ? values[0]
    : vscode.window.showQuickPick(values, { title });
}

async function selectBuild(
  cfg: Awaited<ReturnType<typeof readProject>>,
  environment: string,
) {
  const options = [...cfg.builds].map(([id, build]) => ({
    id,
    label: build.label,
    description: build.profiles.length
      ? "Profiles · " + build.profiles.join(", ")
      : "Default services",
    detail: build.urls.length ? build.urls.join("  ·  ") : undefined,
  }));
  if (options.length === 1) return options[0]?.id;
  const item = await vscode.window.showQuickPick(options, {
    title: "AEVO Project Composer · " + cfg.project + " / " + environment,
    placeHolder: "Choose a launch mode",
    matchOnDescription: true,
  });
  return item?.id;
}

function execute(
  cwd: string,
  args: string[],
  signal: AbortSignal,
  timeout: number,
  envFile = "",
) {
  return new Promise<string>((resolve, reject) => {
    const env = { ...process.env };
    delete env.COMPOSE_PROFILES;
    env.AEVO_ENV_FILE = envFile;
    execFile(
      "docker",
      args,
      {
        cwd,
        signal,
        timeout,
        env,
        shell: false,
        windowsHide: true,
        maxBuffer: 2 ** 20,
      },
      (err, out) => {
        if (!err) return resolve(out.trim());
        // Docker diagnostics may contain expanded secrets. Keep them out of notifications.
        if (err.code === "ENOENT")
          return reject(
            new Error("Docker CLI not found in the workspace host PATH."),
          );
        if (signal.aborted)
          return reject(
            new Error("Cancelled. Check service status before retrying."),
          );
        reject(
          new Error(
            err.killed
              ? "Docker timed out. Check service status."
              : "Docker Compose failed. Check the Docker context, environment files and service health.",
          ),
        );
      },
    );
  });
}

export function folderSetting(folder: vscode.WorkspaceFolder) {
  // Read only the selected folder. Merged values could inherit profiles
  // or paths from user settings or the shared .code-workspace file.
  const values = vscode.workspace
    .getConfiguration("aevoComposer", folder.uri)
    .inspect<unknown>("project");
  return vscode.workspace.workspaceFile
    ? values?.workspaceFolderValue
    : values?.workspaceValue;
}

let nextProgressId = 0;

// The operation belongs to the folder. Closing a notification only detaches its view.
function startupView(
  project: string,
  label: string,
  controller: AbortController,
) {
  const bar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    30,
  );
  const id = "aevoComposer.toggleProgress." + ++nextProgressId;
  bar.name = "AEVO Project Composer";
  bar.command = id;
  let latest: Update = {
    short: "Starting",
    detail: "Preparing Compose services",
  };
  let sink: vscode.Progress<{ message: string }> | undefined;
  let close: (() => void) | undefined;
  function paint() {
    bar.text =
      "$(sync~spin) " +
      project +
      " · " +
      latest.short +
      (close ? " $(chevron-down)" : " $(chevron-up)");
    bar.tooltip =
      latest.detail +
      "\nClick to " +
      (close ? "hide" : "show") +
      " startup details";
    sink?.report({ message: latest.detail });
  }
  function toggle() {
    if (close) {
      close();
      paint();
      return;
    }
    let finish!: () => void;
    const visible = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const hide = () => {
      sink = undefined;
      close = undefined;
      finish();
    };
    close = hide;
    paint();
    void vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "AEVO · " + label,
        cancellable: true,
      },
      async (progress, token) => {
        if (close !== hide) return;
        const sub = token.onCancellationRequested(() => controller.abort());
        try {
          sink = progress;
          paint();
          await visible;
        } finally {
          sub.dispose();
        }
      },
    );
  }
  const command = vscode.commands.registerCommand(id, toggle);
  toggle();
  bar.show();
  return {
    report(update: Update) {
      latest = update;
      paint();
    },
    dispose() {
      close?.();
      command.dispose();
      bar.dispose();
    },
  };
}

async function run(
  ctx: vscode.ExtensionContext,
  action: Action,
  log: vscode.OutputChannel,
) {
  if (!vscode.workspace.isTrusted) throw new Error("Open a trusted workspace.");
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) throw new Error("Open a workspace folder first.");
  const folder =
    folders.length === 1
      ? folders[0]
      : await vscode.window.showWorkspaceFolderPick();
  if (!folder) return;
  const root = folder.uri.fsPath;
  const key = "choice:" + folder.uri.toString();
  if (pending.has(key))
    throw new Error("A command is already active for this folder.");
  const controller = new AbortController();
  pending.set(key, controller);
  try {
    const setting = folderSetting(folder);
    const cfg = await readProject(root, setting).catch((error: Error) => {
      if (setting === undefined) throw error;
      throw new Error(
        "Check aevoComposer.project in .vscode/settings.json. " + error.message,
      );
    });
    const previous = ctx.workspaceState.get<Choice>(key);
    const all = action === "stop" || action === "status";
    let choice = previous;
    if (
      !all &&
      (action === "start" ||
        action === "check" ||
        !choice ||
        !cfg.environments.has(choice.environment) ||
        !cfg.builds.has(choice.build))
    ) {
      const environment = await choose(
        "AEVO Project Composer · Choose environment",
        [...cfg.environments.keys()],
      );
      if (!environment) return;
      const build = await selectBuild(cfg, environment);
      if (!build) return;
      choice = { environment, build };
    }
    const job = plan(cfg, action, choice);
    const label =
      all || !choice
        ? cfg.project + " (all profiles)"
        : [
            cfg.project,
            choice.environment,
            cfg.builds.get(choice.build)?.label,
          ].join(" / ");
    if (action === "start" || action === "restart" || action === "stop") {
      // Keep remote targets explicit and pin the inspected local context.
      const context = await execute(
        cfg.root,
        [
          "context",
          "inspect",
          "--format",
          "{{.Name}} {{.Endpoints.docker.Host}}",
        ],
        controller.signal,
        10000,
      );
      const local = /^([a-zA-Z0-9_.-]+) (?:unix:\/\/\/|npipe:\/\/)/.exec(
        context,
      );
      if (local?.[1] && !process.env.DOCKER_HOST) {
        job.args.unshift("--context", local[1]);
      } else {
        const confirm = await vscode.window.showWarningMessage(
          "Docker Compose " + action + " · " + label,
          {
            modal: true,
            detail:
              "Check the remote or custom Docker endpoint before continuing.",
          },
          "Continue",
        );
        if (confirm !== "Continue") return;
      }
    }
    if (!vscode.workspace.isTrusted || controller.signal.aborted) return;
    const began = Date.now();
    const docker = (args: string[], signal: AbortSignal, timeout: number) =>
      execute(cfg.root, args, signal, timeout, job.envFile);
    let result = "";
    if (action === "start") {
      const view = startupView(cfg.project, label, controller);
      try {
        await launch(
          docker,
          job.args,
          cfg.project,
          job.waitForContainers,
          cfg.timeoutSeconds,
          controller.signal,
          view.report,
        );
        controller.signal.throwIfAborted();
        await ctx.workspaceState.update(key, choice);
        if (job.autoOpen && job.urls.length) {
          const failed: string[] = [];
          for (const [index, url] of job.urls.entries()) {
            controller.signal.throwIfAborted();
            if (!vscode.workspace.isTrusted) return;
            view.report({
              short: "Opening",
              detail: "Opening page " + (index + 1) + "/" + job.urls.length,
            });
            try {
              if (!(await vscode.env.openExternal(vscode.Uri.parse(url))))
                failed.push(url);
            } catch {
              failed.push(url);
            }
          }
          if (failed.length)
            void vscode.window.showWarningMessage(
              "Services started. Could not open " + failed.join(", "),
            );
        }
      } catch (error) {
        if (controller.signal.aborted)
          throw new Error("Cancelled. Check service status before retrying.");
        throw error;
      } finally {
        view.dispose();
      }
    } else {
      result = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "AEVO · " + action + " · " + label,
          cancellable: true,
        },
        async (_, token) => {
          const sub = token.onCancellationRequested(() => controller.abort());
          try {
            return await docker(
              job.args,
              controller.signal,
              (cfg.timeoutSeconds + 120) * 1000,
            );
          } finally {
            sub.dispose();
          }
        },
      );
    }
    log.appendLine(
      action + " · " + label + " · " + (Date.now() - began) + " ms",
    );
    if (action === "status") {
      log.appendLine("SERVICE\tSTATE\tHEALTH");
      log.appendLine(result || "No services.");
      log.show(true);
      return;
    }
    if (job.autoOpen && job.urls.length) return;
    const open = "Open local app";
    const text = action + " complete · " + label;
    if (!job.urls.length) {
      void vscode.window.showInformationMessage(text);
      return;
    }
    void vscode.window
      .showInformationMessage(text, open)
      .then(async (answer) => {
        if (answer !== open) return;
        const url = await choose("Open local URL", job.urls);
        if (url) await vscode.env.openExternal(vscode.Uri.parse(url));
      })
      .then(undefined, () =>
        vscode.window.showErrorMessage("Could not open the local app."),
      );
  } finally {
    pending.delete(key);
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel("AEVO Project Composer");
  ctx.subscriptions.push(log);
  for (const action of [
    "start",
    "restart",
    "stop",
    "status",
    "check",
  ] as const) {
    ctx.subscriptions.push(
      vscode.commands.registerCommand("aevoComposer." + action, async () => {
        try {
          await run(ctx, action, log);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Command failed.";
          void vscode.window.showErrorMessage("AEVO · " + message);
        }
      }),
    );
  }
}
export function deactivate() {
  for (const controller of pending.values()) controller.abort();
}

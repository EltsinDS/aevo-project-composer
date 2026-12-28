import * as fs from "node:fs/promises";
import * as path from "node:path";

export type Action = "start" | "stop" | "restart" | "check" | "status";
export type Choice = { environment: string; build: string };
type Browser = boolean | "ask";
type Build = {
  label: string;
  profiles: string[];
  urls: string[];
  openBrowserOnStart: Browser;
  waitForContainers: string[];
};

function browser(value: unknown): Browser {
  ensure(
    typeof value === "boolean" || value === "ask",
    'Use true, false or "ask" for openBrowserOnStart.',
  );
  return value;
}

function targets(value: unknown): string[] {
  const items =
    typeof value === "string"
      ? value
          .trim()
          .split(/[\s,]+/)
          .filter(Boolean)
      : value;
  ensure(
    Array.isArray(items) &&
      items.length <= 64 &&
      items.every(
        (t) =>
          typeof t === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/.test(t),
      ) &&
      new Set(items).size === items.length,
    "Use up to 64 unique Compose service or container names in waitForContainers.",
  );
  return items;
}

export type Project = {
  root: string;
  project: string;
  compose: string;
  baseEnv?: string;
  environments: Map<string, string | null>;
  builds: Map<string, Build>;
  timeoutSeconds: number;
};

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function record(value: unknown, fields?: string[]) {
  ensure(
    value && typeof value === "object" && !Array.isArray(value),
    "Expected an object.",
  );
  const keys = Object.keys(value);
  ensure(keys.length > 0 && keys.length <= 64, "Use between 1 and 64 entries.");
  ensure(
    keys.every((k) =>
      fields ? fields.includes(k) : /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(k),
    ),
    "Check the project property names.",
  );
  return value as Record<string, unknown>;
}

function strings(value: unknown): string[] {
  ensure(
    Array.isArray(value) &&
      value.every((s) => typeof s === "string") &&
      value.length <= 16 &&
      new Set(value).size === value.length,
    "Expected up to 16 unique strings.",
  );
  return value;
}

export function localUrl(raw: string): string {
  const url = new URL(raw);
  ensure(
    ["http:", "https:"].includes(url.protocol) &&
      (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.hostname.endsWith(".localhost")) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    "Use a loopback HTTP(S) URL without credentials, query or fragment.",
  );
  return url.href;
}

export async function inside(
  root: string,
  value: unknown,
  kind: "file" | "manifest" = "file",
) {
  ensure(
    typeof value === "string" &&
      value.length > 0 &&
      !path.isAbsolute(value) &&
      !value.startsWith("-") &&
      !/[\x00-\x1f]/.test(value) &&
      !value.split(/[\\/]/).includes(".."),
    "Use a relative workspace path.",
  );
  const resolved = await fs
    .realpath(path.join(root, value))
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        if (kind === "manifest") {
          throw new Error(
            "Set aevoComposer.project in .vscode/settings.json or add aevo.compose.json at the workspace root. See Configure a project in the extension README.",
          );
        }
        throw new Error("Missing project file: " + value);
      }
      throw new Error("Cannot access project file: " + value);
    });
  const relative = path.relative(root, resolved);
  const info = await fs.stat(resolved);
  ensure(
    !path.isAbsolute(relative) &&
      !relative.startsWith(".." + path.sep) &&
      relative !== ".." &&
      info.isFile(),
    "Only files inside the selected workspace are supported.",
  );
  return resolved;
}

async function readManifest(root: string): Promise<unknown> {
  const manifest = await inside(root, "aevo.compose.json", "manifest");
  ensure(
    (await fs.stat(manifest)).size <= 65536,
    "Configuration exceeds 64 KiB.",
  );
  try {
    return JSON.parse(await fs.readFile(manifest, "utf8"));
  } catch {
    throw new Error("Cannot read aevo.compose.json. Check the JSON syntax.");
  }
}

export async function readProject(
  folder: string,
  setting?: unknown,
): Promise<Project> {
  const root = await fs.realpath(folder);
  // A malformed folder setting must never silently select another stack.
  const data = setting === undefined ? await readManifest(root) : setting;
  if (setting !== undefined) {
    ensure(
      Buffer.byteLength(JSON.stringify(setting)) <= 65536,
      "Configuration exceeds 64 KiB.",
    );
  }
  const cfg = record(data, [
    "project",
    "compose",
    "baseEnv",
    "environments",
    "builds",
    "timeoutSeconds",
    "waitForContainers",
    "openBrowserOnStart",
  ]);
  const project = cfg.project;
  ensure(
    typeof project === "string" && /^[a-z0-9][a-z0-9_-]{0,62}$/.test(project),
    "Set a unique lowercase Compose project name.",
  );
  const timeoutSeconds =
    cfg.timeoutSeconds === undefined ? 120 : cfg.timeoutSeconds;
  ensure(
    typeof timeoutSeconds === "number" &&
      Number.isInteger(timeoutSeconds) &&
      timeoutSeconds >= 1 &&
      timeoutSeconds <= 900,
    "Timeout must be 1–900 seconds.",
  );
  const compose = await inside(root, cfg.compose);
  const baseEnv =
    cfg.baseEnv === undefined ? undefined : await inside(root, cfg.baseEnv);
  const environments = new Map<string, string | null>();
  for (const [key, src] of Object.entries(record(cfg.environments))) {
    environments.set(key, src === null ? null : await inside(root, src));
  }
  const defaultWait =
    cfg.waitForContainers === undefined ? [] : targets(cfg.waitForContainers);
  const defaultBrowser =
    cfg.openBrowserOnStart === undefined
      ? "ask"
      : browser(cfg.openBrowserOnStart);
  const builds = new Map<string, Build>();
  for (const [key, value] of Object.entries(record(cfg.builds))) {
    const build = record(value, [
      "profiles",
      "urls",
      "label",
      "openBrowserOnStart",
      "waitForContainers",
    ]);
    const label = build.label === undefined ? key : build.label;
    ensure(
      typeof label === "string" &&
        label.length <= 80 &&
        label.trim() &&
        !/[\x00-\x1f]/.test(label),
      "Use a non-empty mode label of up to 80 characters.",
    );
    const profiles = strings(build.profiles);
    ensure(
      (profiles.length === 1 && profiles[0] === "*") ||
        profiles.every((p) => /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(p)),
      "Invalid profile.",
    );
    const urls = strings(build.urls === undefined ? [] : build.urls).map(
      localUrl,
    );
    builds.set(key, {
      label,
      profiles,
      urls: [...new Set(urls)],
      openBrowserOnStart:
        build.openBrowserOnStart === undefined
          ? defaultBrowser
          : browser(build.openBrowserOnStart),
      waitForContainers:
        build.waitForContainers === undefined
          ? defaultWait
          : targets(build.waitForContainers),
    });
  }
  return {
    root,
    project,
    compose,
    baseEnv,
    environments,
    builds,
    timeoutSeconds,
  };
}

export function plan(cfg: Project, action: Action, choice?: Choice) {
  const all = action === "stop" || action === "status";
  const build = choice && cfg.builds.get(choice.build);
  // Compose may interpolate required values even for ps/stop. A preset
  // supplies those values but never limits the profiles of these commands.
  const environment =
    all && (!choice || !cfg.environments.has(choice.environment))
      ? cfg.environments.keys().next().value
      : choice?.environment;
  const env = environment && cfg.environments.get(environment);
  ensure(
    (all || build) && env !== undefined,
    "Select a valid environment and build.",
  );
  const args = [
    "compose",
    "--project-name",
    cfg.project,
    "--file",
    cfg.compose,
  ];
  for (const file of [cfg.baseEnv, env])
    if (file) args.push("--env-file", file);
  const profiles = all ? ["*"] : (build?.profiles ?? []);
  for (const p of profiles) args.push("--profile", p);
  switch (action) {
    case "start":
      args.push(
        "up",
        "--detach",
        "--wait",
        "--wait-timeout",
        String(cfg.timeoutSeconds),
      );
      break;
    case "check":
      args.push("config", "--quiet");
      break;
    case "status":
      args.push(
        "ps",
        "--all",
        "--format",
        "{{.Service}}\t{{.State}}\t{{.Health}}",
      );
      break;
    case "stop":
      args.push("stop");
      break;
    case "restart":
      args.push("restart");
      break;
    default:
      throw new Error("Unknown action.");
  }
  return {
    args,
    envFile: env ?? "",
    urls:
      action === "start" && build && build.openBrowserOnStart !== false
        ? build.urls
        : [],
    autoOpen: action === "start" && build?.openBrowserOnStart === true,
    waitForContainers:
      action === "start" && build ? build.waitForContainers : [],
  };
}

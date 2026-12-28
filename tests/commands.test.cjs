const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function editor({ remote = false, trusted = true, answers = [] } = {}) {
  const commands = {},
    calls = [],
    prompts = [],
    errors = [];
  const root = path.resolve(__dirname, "../examples");
  const config = structuredClone(require("../examples/aevo.compose.json"));
  config.builds.full.label = "With Storybook";
  config.builds.maximum = { label: "Maximum", profiles: ["web", "metrics"] };
  const uri = { fsPath: root, toString: () => root };
  let saved;
  const opened = [],
    progress = [],
    bars = [],
    notifications = [];
  const controls = {};
  const vscode = {
    workspace: {
      isTrusted: trusted,
      workspaceFolders: [{ uri }],
      getConfiguration: () => ({ inspect: () => ({ workspaceValue: config }) }),
    },
    commands: {
      registerCommand: (name, fn) => {
        commands[name] = fn;
        return { dispose: () => delete commands[name] };
      },
    },
    StatusBarAlignment: { Left: 1 },
    Uri: { parse: (x) => x },
    env: {
      openExternal: async (url) => {
        opened.push(url);
        return true;
      },
    },
    ProgressLocation: { Notification: 1 },
    window: {
      createStatusBarItem: () => {
        const bar = {
          show() {},
          dispose() {
            this.disposed = true;
          },
        };
        bars.push(bar);
        return bar;
      },
      createOutputChannel: () => ({ appendLine() {}, show() {} }),
      showQuickPick: async (items) => {
        prompts.push(items.map((v) => v.label ?? v));
        return items[answers.shift()];
      },
      showWarningMessage: async () => {
        prompts.push("confirm");
        return undefined;
      },
      showInformationMessage: async (...args) => {
        notifications.push(args);
      },
      showErrorMessage: (msg) => errors.push(msg),
      withProgress: (_, fn) =>
        fn(
          { report: (msg) => progress.push(msg.message) },
          {
            onCancellationRequested: (cancel) => {
              controls.cancel = cancel;
              return { dispose() {} };
            },
          },
        ),
    },
  };
  function execFile(cmd, args, options, done) {
    assert.equal(cmd, "docker");
    assert.equal(options.shell, false);
    if (args[0] === "context")
      return done(
        null,
        remote ? "remote ssh://test" : "desktop unix:///tmp/docker.sock",
      );
    if (args.includes("config") && args.includes("--services"))
      return done(null, "api\nweb");
    if (args.includes("ps") && args.at(-1).includes(".ExitCode"))
      return done(
        null,
        controls.rows ??
          "api\taevo-composer-example-api-1\trunning\thealthy\t0\nweb\taevo-composer-example-web-1\trunning\t\t0",
      );
    if (args.includes("up") && controls.onUp)
      return controls.onUp(done, options.signal);
    calls.push({ args: [...args], env: options.env.AEVO_ENV_FILE });
    done(null, "ok");
  }
  const api = {};
  vm.runInNewContext(
    fs.readFileSync(require.resolve("../out/extension"), "utf8"),
    {
      exports: api,
      require: (id) =>
        ({
          vscode: vscode,
          "node:child_process": { execFile },
          "./plan": require("../out/plan"),
          "./startup": require("../out/startup"),
        })[id],
      Error,
      AbortController,
      process: { env: {} },
    },
  );
  api.activate({
    subscriptions: [],
    workspaceState: { get: () => saved, update: (_, value) => (saved = value) },
  });
  return {
    run: (action) => commands["aevoComposer." + action](),
    calls,
    config,
    opened,
    progress,
    bars,
    commands,
    notifications,
    controls,
    prompts,
    errors,
    root,
  };
}

test("fresh local Stop and Show Services never prompt", async () => {
  const e = editor();
  await e.run("stop");
  await e.run("status");
  assert.deepEqual(e.errors, []);
  assert.deepEqual(e.prompts, []);
  assert.equal(e.calls.length, 2);
  assert.deepEqual(e.calls[0].args.slice(-3), ["--profile", "*", "stop"]);
  assert.deepEqual(e.calls[0].args.slice(0, 3), [
    "--context",
    "desktop",
    "compose",
  ]);
  assert.ok(e.calls[1].args.includes("ps"));
});
test("Start picks the environment then the configured mode, Stop ignores that mode", async () => {
  const e = editor({ answers: [1, 1] });
  await e.run("start");
  await e.run("stop");
  assert.deepEqual(e.errors, []);
  assert.deepEqual(structuredClone(e.prompts), [
    ["local", "sandbox"],
    ["api", "With Storybook", "Maximum"],
  ]);
  assert.equal(e.calls[0].env, path.join(e.root, "example.sandbox"));
  assert.ok(e.calls[0].args.includes("web"));
  assert.ok(!e.calls[0].args.includes("metrics"));
  assert.deepEqual(e.calls[1].args.slice(-3), ["--profile", "*", "stop"]);
});
test("cancel either picker, decline a remote operation and reject untrusted folders", async () => {
  for (const answers of [[], [1]]) {
    const e = editor({ answers });
    await e.run("start");
    assert.deepEqual(e.errors, []);
    assert.equal(e.calls.length, 0);
  }
  const remote = editor({ remote: true });
  await remote.run("stop");
  assert.deepEqual(remote.prompts, ["confirm"]);
  assert.equal(remote.calls.length, 0);
  const untrusted = editor({ trusted: false });
  await untrusted.run("stop");
  assert.match(untrusted.errors[0], /trusted workspace/);
  assert.equal(untrusted.calls.length, 0);
});

test("collapse and reopen without restarting, then open every selected URL after readiness", async () => {
  const e = editor({ answers: [1, 1] });
  e.config.openBrowserOnStart = true;
  e.config.waitForContainers = "api-1";
  const mode = e.config.builds.full;
  mode.waitForContainers = ["api", "web-1"];
  mode.urls = ["http://localhost:3000", "http://localhost:6006/"];
  let release;
  const started = new Promise((resolve) => {
    e.controls.onUp = (done) => {
      release = () => done(null, "");
      resolve();
    };
  });
  e.controls.rows =
    "api\taevo-composer-example-api-1\trunning\thealthy\t0\nweb\taevo-composer-example-web-1\trunning\tstarting\t0";
  const running = e.run("start");
  try {
    await started;
    await new Promise((resolve) => setImmediate(resolve));
    const bar = e.bars[0];
    assert.match(bar.text, /1\/2 ready/);
    assert.match(e.progress.at(-1), /web-1 starting/);
    assert.deepEqual(e.opened, []);
    e.commands[bar.command]();
    assert.match(bar.tooltip, /show startup/);
    e.commands[bar.command]();
    assert.match(bar.tooltip, /hide startup/);
    assert.deepEqual(e.opened, []);
  } finally {
    e.controls.rows = undefined;
    release();
  }
  const bar = e.bars[0];
  await running;
  assert.deepEqual(e.errors, []);
  assert.deepEqual(e.opened, [
    "http://localhost:3000/",
    "http://localhost:6006/",
  ]);
  assert.equal(e.commands[bar.command], undefined);
  assert.ok(bar.disposed);
  assert.equal(e.notifications.length, 0);
});
test("cancellation and failed up never open URLs", async () => {
  for (const failure of ["cancel", "error"]) {
    const e = editor({ answers: [0, 1] });
    e.config.openBrowserOnStart = true;
    e.controls.onUp = (done, signal) => {
      if (failure === "cancel") e.controls.cancel();
      done(new Error("secret docker diagnostics"), "");
    };
    await e.run("start");
    assert.deepEqual(e.opened, []);
    assert.equal(e.errors.length, 1);
    assert.doesNotMatch(e.errors[0], /secret/);
    assert.ok(e.bars[0].disposed);
  }
});
test("a mode can opt out of automatic opening or restore the picker", async () => {
  for (const policy of [false, "ask"]) {
    const e = editor({ answers: [0, 1] });
    e.config.openBrowserOnStart = true;
    e.config.builds.full.openBrowserOnStart = policy;
    await e.run("start");
    assert.deepEqual(e.errors, []);
    assert.deepEqual(e.opened, []);
    assert.equal(
      e.notifications[0].includes("Open local app"),
      policy === "ask",
    );
  }
});

test("do not open pages when a required service is missing after up", async () => {
  const e = editor({ answers: [0, 1] });
  e.config.timeoutSeconds = 1;
  e.config.openBrowserOnStart = true;
  e.config.waitForContainers = ["db"];
  await e.run("start");
  assert.equal(e.opened.length, 0);
  assert.match(e.errors[0], /Timed out waiting for db waiting/);
  assert.ok(e.bars[0].disposed);
});
test("all replicas of the selected service must be ready", () => {
  const { snapshot } = require("../out/startup");
  const text = [
    "api\tdemo-api-1\trunning\thealthy\t0",
    "api\tdemo-api-2\trunning\tunhealthy\t0",
    "myweb\tdemo-myweb-1\trunning\t\t0",
  ].join("\n");
  assert.deepEqual(snapshot(text, ["api", "web-1"], "demo").pending, [
    "api unhealthy",
    "web-1 waiting",
  ]);
  assert.deepEqual(
    snapshot(text, ["api-1", "demo-myweb-1"], "demo").pending,
    [],
  );
});

test("configured single choices skip both pickers, including custom mode IDs", async () => {
  const e = editor();
  e.config.environments = { staging: "example.sandbox" };
  e.config.builds = {
    tools: { label: "Development tools", profiles: ["web"] },
  };
  await e.run("start");
  await e.run("restart");
  await e.run("status");
  await e.run("stop");
  assert.deepEqual(e.errors, []);
  assert.deepEqual(e.prompts, []);
  assert.equal(e.calls.length, 4);
  assert.deepEqual(e.calls[1].args.slice(-3), ["--profile", "web", "restart"]);
  assert.deepEqual(e.calls[3].args.slice(-3), ["--profile", "*", "stop"]);
});

test("validation and a failed Start never replace the last successful selection", async () => {
  const e = editor({ answers: [1, 1, 0, 0, 0, 0] });
  await e.run("start");
  await e.run("check");
  e.controls.onUp = (done) => done(new Error("failure"), "");
  await e.run("start");
  await e.run("restart");
  assert.equal(e.errors.length, 1);
  assert.equal(e.prompts.length, 6);
  assert.deepEqual(e.calls[1].args.slice(-2), ["config", "--quiet"]);
  const last = e.calls.at(-1);
  assert.deepEqual(last.args.slice(-3), ["--profile", "web", "restart"]);
  assert.equal(last.env, path.join(e.root, "example.sandbox"));
});

test("a second operation on the same folder cannot replace an active Start", async () => {
  const e = editor({ answers: [0, 0] });
  let release;
  const started = new Promise((resolve) => {
    e.controls.onUp = (done) => {
      release = () => done(null, "");
      resolve();
    };
  });
  const first = e.run("start");
  await started;
  try {
    await e.run("stop");
    assert.match(e.errors[0], /already active/);
    assert.equal(e.bars.length, 1);
    assert.equal(e.calls.length, 0);
  } finally {
    release();
    await first;
  }
  await e.run("stop");
  assert.equal(e.calls.at(-1).args.at(-1), "stop");
});

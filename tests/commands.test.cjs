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
  const vscode = {
    workspace: {
      isTrusted: trusted,
      workspaceFolders: [{ uri }],
      getConfiguration: () => ({ inspect: () => ({ workspaceValue: config }) }),
    },
    commands: { registerCommand: (name, fn) => (commands[name] = fn) },
    ProgressLocation: { Notification: 1 },
    window: {
      createOutputChannel: () => ({ appendLine() {}, show() {} }),
      showQuickPick: async (items) => {
        prompts.push(items.map((v) => v.label ?? v));
        return items[answers.shift()];
      },
      showWarningMessage: async () => {
        prompts.push("confirm");
        return undefined;
      },
      showInformationMessage: async () => undefined,
      showErrorMessage: (msg) => errors.push(msg),
      withProgress: (_, fn) =>
        fn({}, { onCancellationRequested: () => ({ dispose() {} }) }),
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
        })[id],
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

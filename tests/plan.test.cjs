const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { readProject, plan, localUrl } = require("../out/plan");
const example = path.join(__dirname, "../examples");
const choice = { environment: "local", build: "full" };

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "composer test "));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, "example");
  await fs.cp(example, root, { recursive: true });
  const manifest = path.join(root, "aevo.compose.json");
  const cfg = JSON.parse(await fs.readFile(manifest, "utf8"));
  return {
    root,
    temp,
    cfg,
    save: () => fs.writeFile(manifest, JSON.stringify(cfg)),
  };
}

test("all actions use argument lists and a single explicit Compose project", async () => {
  const cfg = await readProject(example);
  const start = plan(cfg, "start", choice);
  assert.deepEqual(start.args, [
    "compose",
    "--project-name",
    cfg.project,
    "--file",
    cfg.compose,
    "--env-file",
    cfg.baseEnv,
    "--env-file",
    cfg.environments.get("local"),
    "--profile",
    "web",
    "up",
    "--detach",
    "--wait",
    "--wait-timeout",
    "30",
  ]);
  assert.equal(start.urls.length, 2);
  assert.deepEqual(plan(cfg, "restart", choice).args.slice(-3), [
    "--profile",
    "web",
    "restart",
  ]);
  assert.deepEqual(plan(cfg, "stop", choice).args.slice(-3), [
    "--profile",
    "*",
    "stop",
  ]);
  assert.deepEqual(plan(cfg, "check", choice).args.slice(-2), [
    "config",
    "--quiet",
  ]);
  assert.equal(plan(cfg, "status", choice).urls.length, 0);
  assert.throws(() => plan(cfg, "clean", choice));
  assert.throws(() => plan(cfg, "start", { ...choice, build: "stale" }));
  assert.throws(() => plan(cfg, "start", { ...choice, environment: "other" }));
});

test("paths containing spaces stay intact and source presets remain unchanged", async (t) => {
  const { root } = await fixture(t);
  const before = await fs.readFile(path.join(root, "example.api"));
  const cfg = await readProject(root);
  assert.ok(plan(cfg, "start", choice).args.includes(cfg.compose));
  assert.deepEqual(await fs.readFile(path.join(root, "example.api")), before);
});

test("reject absolute paths, parent traversal and symlinks outside the folder", async (t) => {
  const { root, temp, cfg, save } = await fixture(t);
  await fs.writeFile(path.join(temp, "outside"), "test");
  await fs.symlink(path.join(temp, "outside"), path.join(root, "link"));
  for (const value of [
    "../outside",
    path.join(temp, "outside"),
    "link",
    "--help",
  ]) {
    cfg.compose = value;
    await save();
    await assert.rejects(readProject(root));
  }
});

test("allow only local browser targets", () => {
  for (const target of [
    "https://example.test",
    "file:///tmp/test",
    "http://localhost.example.test",
    "http://me@localhost",
    "http://127.0.0.1/?q=test",
    "http://localhost/#data",
  ])
    assert.throws(() => localUrl(target));
  assert.equal(
    localUrl("http://admin.localhost:4000"),
    "http://admin.localhost:4000/",
  );
});

test("invalid settings stop before invocation", async (t) => {
  const { root, cfg, save } = await fixture(t);
  for (const value of ["--profile", "bad value", "a;b", ""]) {
    cfg.builds.api.profiles = [value];
    await save();
    await assert.rejects(readProject(root));
  }
  cfg.builds.api.profiles = [];
  for (const timeout of [0, 1.5, 901, "100", null]) {
    cfg.timeoutSeconds = timeout;
    await save();
    await assert.rejects(readProject(root));
  }
  cfg.timeoutSeconds = 5;
  cfg.unsupported = true;
  await save();
  await assert.rejects(readProject(root));
});

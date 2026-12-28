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

test("folder settings and the standalone file share schema and plans", async (t) => {
  const { root, cfg } = await fixture(t);
  const { $schema, title, ...schema } = require("../schema.json");
  const { scope, markdownDescription, ...setting } =
    require("../package.json").contributes.configuration.properties[
      "aevoComposer.project"
    ];
  assert.equal(scope, "resource");
  assert.deepEqual(setting, schema);
  const standalone = await readProject(root);
  await fs.unlink(path.join(root, "aevo.compose.json"));
  assert.deepEqual(await readProject(root, cfg), standalone);
  await assert.rejects(
    readProject(root),
    /aevoComposer\.project.*aevo\.compose\.json/,
  );
});

test("explicit folder settings take precedence without merging or fallback", async (t) => {
  const { root, cfg } = await fixture(t);
  const override = {
    ...cfg,
    project: "other",
    builds: { api: { profiles: [] } },
  };
  const selected = await readProject(root, override);
  assert.equal(selected.project, "other");
  assert.deepEqual([...selected.builds.keys()], ["api"]);
  for (const invalid of [
    null,
    {},
    false,
    { project: "broken" },
    { ...cfg, compose: "../compose.yaml" },
  ]) {
    await assert.rejects(readProject(root, invalid));
  }
  await assert.rejects(
    readProject(root, { ...cfg, compose: "missing.yaml" }),
    /Missing project file: missing.yaml/,
  );
  await assert.rejects(
    readProject(root, { ...cfg, project: "a".repeat(65536) }),
    /64 KiB/,
  );
  await fs.writeFile(path.join(root, "aevo.compose.json"), "{");
  assert.equal((await readProject(root, cfg)).project, cfg.project);
  await assert.rejects(readProject(root), /syntax/);
});

test("project commands never require a saved choice or use a stale profile", async () => {
  const cfg = await readProject(example);
  for (const action of ["stop", "status"]) {
    const job = plan(cfg, action);
    assert.deepEqual(
      job,
      plan(cfg, action, { environment: "old", build: "missing" }),
    );
    assert.equal(job.envFile, cfg.environments.get("local"));
    assert.deepEqual(
      job.args.slice(
        job.args.indexOf("--profile"),
        job.args.indexOf("--profile") + 3,
      ),
      ["--profile", "*", action === "stop" ? "stop" : "ps"],
    );
    assert.ok(!job.args.includes("down"));
  }
  for (const action of ["start", "restart", "check"])
    assert.throws(() => plan(cfg, action));
});

test("launch labels support spaces without changing profile IDs", async (t) => {
  const { root, cfg } = await fixture(t);
  cfg.builds.full.label = "App + Storybook";
  const project = await readProject(root, cfg);
  assert.equal(project.builds.get("full").label, cfg.builds.full.label);
  assert.equal(project.builds.get("api").label, "api");
  assert.ok(
    !plan(project, "start", choice).args.includes(cfg.builds.full.label),
  );
  for (const label of ["  ", 42, "first\nsecond", "a".repeat(81)]) {
    cfg.builds.full.label = label;
    await assert.rejects(readProject(root, cfg));
  }
});

test("Maximum can select every declared profile without listing each one", async (t) => {
  const { root, cfg } = await fixture(t);
  const schema =
    require("../schema.json").properties.builds.additionalProperties;
  const pattern = new RegExp(schema.properties.profiles.items.pattern);
  assert.ok(pattern.test("*") && !pattern.test("") && !pattern.test("a*"));
  cfg.builds.maximum = { label: "Maximum", profiles: ["*"] };
  const project = await readProject(root, cfg);
  const job = plan(project, "start", { ...choice, build: "maximum" });
  assert.equal(job.args[job.args.indexOf("--profile") + 1], "*");
  cfg.builds.maximum.profiles.push("web");
  await assert.rejects(readProject(root, cfg));
});

test("project defaults, per-mode overrides and invalid readiness settings", async (t) => {
  const { root, cfg } = await fixture(t);
  cfg.waitForContainers = "api-1 web-1";
  cfg.openBrowserOnStart = true;
  const project = await readProject(root, cfg);
  assert.deepEqual(plan(project, "start", choice).waitForContainers, [
    "api-1",
    "web-1",
  ]);
  assert.equal(plan(project, "restart", choice).autoOpen, false);
  cfg.builds.full.waitForContainers = [];
  assert.deepEqual(
    plan(await readProject(root, cfg), "start", choice).waitForContainers,
    [],
  );
  for (const waitForContainers of [
    ["foo", "foo"],
    ["--foo"],
    "a;rm",
    null,
    [123],
  ]) {
    await assert.rejects(readProject(root, { ...cfg, waitForContainers }));
  }
  await assert.rejects(
    readProject(root, { ...cfg, openBrowserOnStart: "yes" }),
  );
});

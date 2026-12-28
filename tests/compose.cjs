// Manual integration test. Only use the bundled example in a local Docker context.
const { execFile, execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { readProject, plan } = require("../out/plan");
const { launch } = require("../out/startup");
const invoke = require("node:util").promisify(execFile);
const { performance } = require("node:perf_hooks");
async function main() {
  const folder = path.join(__dirname, "../examples");
  const endpoint = execFileSync(
    "docker",
    ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
    { encoding: "utf8" },
  ).trim();
  assert.ok(
    endpoint.startsWith("unix://") && !process.env.DOCKER_HOST,
    "Requires local Docker",
  );
  const load = performance.now();
  const cfg = await readProject(folder);
  cfg.project = "aevo-test-" + randomUUID().slice(0, 12);
  const choice = { environment: "sandbox", build: "full" };
  const base = plan(cfg, "stop", choice).args.slice(0, -1);
  console.log("Read + plan ms", (performance.now() - load).toFixed(2));
  function run(action) {
    const began = performance.now();
    const res = execFileSync(
      "docker",
      plan(
        cfg,
        action,
        ["status", "stop"].includes(action) ? undefined : choice,
      ).args,
      {
        cwd: folder,
        timeout: 60000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    console.log(
      action,
      (performance.now() - began).toFixed(1),
      "ms",
      res.trim(),
    );
    return res;
  }
  run("check");
  try {
    const job = plan(cfg, "start", choice);
    const updates = [];
    await launch(
      async (args, signal, timeout) => {
        const result = await invoke("docker", args, {
          cwd: folder,
          timeout,
          signal,
          env: { ...process.env, AEVO_ENV_FILE: job.envFile },
        });
        return result.stdout.trim();
      },
      job.args,
      cfg.project,
      ["api", "web-1"],
      30,
      new AbortController().signal,
      (update) => {
        updates.push(update);
        console.log(update.detail);
      },
    );
    assert.equal(updates.at(-1).short, "2/2 ready");
    assert.match(run("status"), /healthy/);
    for (const url of plan(cfg, "start", choice).urls) {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      assert.equal(
        await res.text(),
        "sandbox https://sandbox-api.example.test",
      );
    }
    run("restart");
    run("stop");
    const stopped = run("status");
    for (const service of ["api", "web"])
      assert.ok(stopped.includes(service + "\texited"), stopped);
  } finally {
    execFileSync("docker", [...base, "down"], {
      cwd: folder,
      timeout: 30000,
      stdio: "pipe",
    });
  }
}
main().catch((e) => {
  console.error(e.message, e.stderr?.toString());
  process.exitCode = 1;
});

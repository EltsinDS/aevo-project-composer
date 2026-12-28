import { setTimeout as sleep } from "node:timers/promises";

export type Update = { short: string; detail: string };
type Report = (update: Update) => void;
type Docker = (
  args: string[],
  signal: AbortSignal,
  timeout: number,
) => Promise<string>;

function status(state: string, health: string): string {
  if (state === "running")
    return !health || health === "healthy" ? "ready" : health;
  return state;
}

// Ask only for state fields. Never include Docker labels, commands or raw errors in the UI.
const format =
  "{{.Service}}\t{{.Name}}\t{{.State}}\t{{.Health}}\t{{.ExitCode}}";
export function snapshot(text: string, targets: string[], project: string) {
  const rows = text.split(/\r?\n/).flatMap((line) => {
    const [service, name, state, health, exit] = line.split("\t");
    if (!service || !name || !state || health === undefined) return [];
    return [{ service, name, state: status(state, health), raw: state, exit }];
  });
  const pending: string[] = [];
  for (const target of targets) {
    // Match a service (including all its replicas), a full name or a project-relative replica.
    const matches = rows.filter(
      (r) =>
        r.service === target ||
        r.name === target ||
        r.name === project + "-" + target ||
        r.name === project + "_" + target,
    );
    const missing = matches.find((r) => r.state !== "ready");
    if (!matches.length) pending.push(target + " waiting");
    else if (missing) pending.push(target + " " + missing.state);
  }
  const short =
    targets.length - pending.length + "/" + targets.length + " ready";
  const jobs = rows
    .filter(
      (r) =>
        !targets.includes(r.service) &&
        !targets.includes(r.name) &&
        !targets.some(
          (t) => r.name === project + "-" + t || r.name === project + "_" + t,
        ) &&
        !(r.state === "exited" && r.exit === "0"),
    )
    .map((r) => r.service + " " + (r.state === "ready" ? r.raw : r.state));
  return { short, pending, detail: [short, ...jobs, ...pending].join(" · ") };
}

export async function launch(
  docker: Docker,
  args: string[],
  project: string,
  required: string[],
  seconds: number,
  signal: AbortSignal,
  report: Report,
) {
  const prefix = args.slice(0, args.lastIndexOf("up"));
  const ps = [...prefix, "ps", "--all", "--format", format];
  report({ short: "Starting", detail: "Preparing Compose services" });
  const targets = required.length
    ? required
    : (await docker([...prefix, "config", "--services"], signal, 15000))
        .split(/\s+/)
        .filter(Boolean);
  if (!targets.length) throw new Error("No services in the selected mode.");
  signal.throwIfAborted();
  const start = Date.now();
  let last = "";
  const observer = new AbortController();
  const cancel = () => observer.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const sample = async (token: AbortSignal, timeout = 5000) => {
    const state = snapshot(await docker(ps, token, timeout), targets, project);
    if (!token.aborted) {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      last = state.detail;
      report({ short: state.short, detail: last + " · " + elapsed + "s" });
    }
    return state;
  };
  async function observe() {
    while (!observer.signal.aborted) {
      try {
        await sample(observer.signal);
      } catch {
        if (!observer.signal.aborted)
          report({ short: "Starting", detail: "Waiting for Docker Compose" });
      }
      await sleep(2000, undefined, { signal: observer.signal }).catch(() => {});
    }
  }
  const up = docker(args, signal, (seconds + 120) * 1000);
  const monitoring = observe();
  try {
    await up;
  } catch (error) {
    if (last && error instanceof Error)
      throw new Error(error.message + " Last status: " + last);
    throw error;
  } finally {
    observer.abort();
    signal.removeEventListener("abort", cancel);
    await monitoring;
  }
  signal.throwIfAborted();
  // Only a fresh sample after successful up can release configured browser URLs.
  if (!required.length) return;
  const deadline = start + seconds * 1000;
  for (;;) {
    const state = await sample(
      signal,
      Math.min(5000, Math.max(1000, deadline - Date.now())),
    );
    if (!state.pending.length) return;
    if (Date.now() >= deadline)
      throw new Error("Timed out waiting for " + state.pending.join(", "));
    await sleep(Math.min(1000, deadline - Date.now()), undefined, { signal });
  }
}

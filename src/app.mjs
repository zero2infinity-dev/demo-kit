// Starting the app for a recording (or using one that is running), and its setup step.
import { execSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

export async function answers(config) {
  const health = config.start?.health ?? "/";
  try {
    const r = await fetch(config.url.replace(/\/$/, "") + health, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

// Starts the app with the config's command, unless it already answers (then `own` is false and it's left
// running afterwards). `fresh` refuses an app that is already running: its data wouldn't be fresh.
export async function startApp(config, { fresh = false } = {}) {
  if (await answers(config)) {
    if (fresh && config.start) throw new Error(`something already answers at ${config.url}: stop it first`);
    return { own: false, stop() {} };
  }
  if (!config.start) throw new Error(`nothing answers at ${config.url}, and the config has no start command`);
  mkdirSync(config.out, { recursive: true });
  const log = join(config.out, "app.log");
  const out = openSync(log, "w");
  console.log(`• Starting the app: ${config.start.command}`);
  const proc = spawn(config.start.command, { shell: true, cwd: config.root, detached: true,
    env: { ...process.env, ...config.start.env, DEMO_URL: config.url }, stdio: ["ignore", out, out] });
  let exited = false;
  proc.on("exit", () => (exited = true));
  const stop = () => {
    if (!exited) {
      try {
        process.kill(-proc.pid, "SIGTERM"); // the whole group: a wrapper such as uv or npm, and the app
      } catch {}
    }
  };
  process.on("exit", stop);
  const deadline = Date.now() + config.start.timeout * 1000;
  while (!(await answers(config))) {
    if (exited) throw new Error(`the app stopped while starting: see ${log}\n${tail(log)}`);
    if (Date.now() > deadline) {
      stop();
      throw new Error(`the app didn't answer at ${config.url}${config.start.health} within ${config.start.timeout} s: see ${log}`);
    }
    await sleep(0.5);
  }
  return { own: true, stop };
}

function tail(file, lines = 15) {
  return readFileSync(file, "utf8").trimEnd().split("\n").slice(-lines).join("\n");
}

// The setup step, while what it creates doesn't exist. Returns what it wrote, if that is JSON.
export function runSetup(config) {
  const setup = config.setup;
  if (!setup) return null;
  const created = setup.creates && config.at(setup.creates);
  if (!created || !existsSync(created)) {
    console.log(`• Setting up: ${setup.command}`);
    execSync(setup.command, { cwd: config.root, stdio: "inherit", env: { ...process.env, DEMO_URL: config.url } });
  }
  if (created && created.endsWith(".json") && existsSync(created)) return JSON.parse(readFileSync(created, "utf8"));
  return null;
}

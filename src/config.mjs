// An app's demo/demo.config.mjs, with defaults. The app's root is the folder that holds demo/; paths in the
// config are relative to it, except `scenes`, which is relative to the config file.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const DEFAULTS = {
  url: "http://localhost:3000",
  start: null, // { command, env, health, timeout }: how to start the app; without it, it must be running
  setup: null, // { command, creates }: prepares the data the scenes need, while `creates` doesn't exist
  fresh: [], // removed by `demo make` before it starts the app
  scenes: "scenes.mjs",
  title: null, // the first chapter's name; by default the root folder's
  voice: { name: "af_heart", speed: 1.0 },
  pronounce: {},
  viewport: { width: 1280, height: 720, scale: 1.5 }, // recorded at width × scale (1920 × 1080)
  colorScheme: "dark",
  theme: { background: "#161514", text: "#ffffff", muted: "#b9b5ad", accent: "#6cc4a4", highlight: "#f2c14e",
    font: "system-ui, -apple-system, sans-serif" },
  browser: { channel: "chrome", args: [] },
};

// demo/demo.config.mjs in the current folder or the nearest one above it.
export function findConfig(from = process.cwd()) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const file = join(dir, "demo", "demo.config.mjs");
    if (existsSync(file)) return file;
    if (dirname(dir) === dir) return null;
  }
}

export async function loadConfig(file = findConfig()) {
  if (!file) throw new Error("no demo/demo.config.mjs here or above: 'demo init' makes one");
  const own = (await import(pathToFileURL(file).href)).default;
  const config = { ...DEFAULTS, ...own, file, root: dirname(dirname(file)) };
  for (const key of ["voice", "viewport", "theme", "browser"]) config[key] = { ...DEFAULTS[key], ...own[key] };
  config.title ??= config.root.split("/").pop();
  config.start = own.start ? { health: "/", timeout: 120, env: {}, ...own.start } : null;
  config.out = join(config.root, "demo", "out");
  config.at = (path) => resolve(config.root, path);
  if (own.requires && !compatible(own.requires)) {
    console.warn(`! This demo was written for demo-kit ${own.requires}; this is ${VERSION}.`);
  }
  return config;
}

// "0.1" is compatible with 0.1.x; "1" or "1.2" with any 1.x from it on.
function compatible(wanted) {
  const [wm, wn = 0] = String(wanted).split(".").map(Number);
  const [m, n] = VERSION.split(".").map(Number);
  return wm === 0 ? m === 0 && n === wn : m === wm && n >= wn;
}

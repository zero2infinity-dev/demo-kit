// The Python side (Kokoro and the assembly), in one environment shared by every app's demo, with the cache of
// voiced lines next to it: ~/.cache/demo-kit (or $XDG_CACHE_HOME/demo-kit).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const CACHE = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "demo-kit");
export const VOICE_CACHE = join(CACHE, "voice");
const VENV = join(CACHE, "venv");
export const PYTHON = join(VENV, "bin", "python");
export const script = (name) => new URL(`../python/${name}`, import.meta.url).pathname;

const PACKAGES = ["kokoro>=0.9.4", "soundfile", "numpy"];

// Creates the environment on first use (with uv). Kokoro's weights (about 330 MB) download on the first line.
export function ensurePython() {
  if (existsSync(PYTHON)) return PYTHON;
  mkdirSync(CACHE, { recursive: true });
  console.log(`• Setting up Kokoro in ${VENV} (once for all apps)`);
  try {
    execFileSync("uv", ["venv", "--quiet", "--python", "3.12", VENV], { stdio: "inherit" });
    execFileSync("uv", ["pip", "install", "--quiet", "--python", PYTHON, ...PACKAGES], { stdio: "inherit" });
  } catch (e) {
    throw new Error(`couldn't set up Kokoro (it needs uv: 'brew install uv'): ${e.message}`);
  }
  return PYTHON;
}

// For the Python processes: their environment as the active one, since Kokoro's English (misaki) installs a
// spaCy model into it on first use, with uv or pip.
export const pythonEnv = () => ({ ...process.env, VIRTUAL_ENV: VENV, PATH: `${join(VENV, "bin")}:${process.env.PATH}`,
  PYTHONWARNINGS: "ignore" });

export function python(name, args, opts = {}) {
  return execFileSync(ensurePython(), [script(name), ...args], { stdio: "inherit", env: pythonEnv(), ...opts });
}

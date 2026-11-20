// What `demo` does: record (all of it fresh, or some scenes), voice again, look at pages, check the result.
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { startApp, runSetup } from "./app.mjs";
import { Director } from "./director.mjs";
import { python } from "./python.mjs";
import { pronouncer, Voice } from "./voice.mjs";

async function loadScenes(config) {
  const file = join(dirname(config.file), config.scenes);
  const mod = await import(pathToFileURL(file).href);
  const scenes = mod.default ?? mod.scenes;
  if (!Array.isArray(scenes)) throw new Error(`${file} should export a list of scenes ({ name, run(h, page) })`);
  return scenes;
}

async function browser(config) {
  const { width, height, scale } = config.viewport;
  try {
    // The stage shows the app from other local host names inside a page Playwright serves, which Chrome blocks.
    return await chromium.launch({ channel: config.browser.channel,
      args: ["--disable-features=LocalNetworkAccessChecks", `--force-device-scale-factor=${scale}`,
        `--window-size=${width},${height}`, ...config.browser.args] });
  } catch (e) {
    throw new Error(`couldn't start ${config.browser.channel ?? "Chromium"} (set browser.channel in the config, ` +
      `or run 'npx playwright install chromium' and set it to null): ${e.message.split("\n")[0]}`);
  }
}

// The page lays out at width × height and paints at `scale`. That has to be the browser's real scale (the launch
// flag): the screencast ignores an emulated one, Playwright's deviceScaleFactor, and sends width × height frames. So
// there's no emulated viewport either, and the window is sized to give the page exactly that room.
async function newPage(b, config) {
  const { width, height, scale } = config.viewport;
  const context = await b.newContext({ viewport: null, colorScheme: config.colorScheme, acceptDownloads: true });
  await Director.prepare(context, config);
  const page = await context.newPage();
  const room = () => page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
  const cdp = await context.newCDPSession(page);
  const { windowId, bounds } = await cdp.send("Browser.getWindowForTarget");
  const [w, h] = await room();
  await cdp.send("Browser.setWindowBounds", { windowId,
    bounds: { width: bounds.width + width - w, height: bounds.height + height - h } });
  await cdp.detach();
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], { timeout: 5000 })
    .catch(() => {});
  const got = await room();
  if (got[0] !== width || got[1] !== height || Math.abs(got[2] - scale) > 0.01) {
    throw new Error(`wanted a ${width}×${height} page at scale ${scale}, got ${got[0]}×${got[1]} at ${got[2]}`);
  }
  return page;
}

// Records `names` (every scene if none) into demo/out/<names or "full">, then assembles the video.
// `fresh` first removes the config's `fresh` paths, so the setup step runs again on a new app.
export async function record(config, names = [], { fresh = false } = {}) {
  const scenes = await loadScenes(config);
  const unknown = names.filter((n) => !scenes.some((s) => s.name === n));
  if (unknown.length) throw new Error(`no scene ${unknown.join(", ")}; there are: ${scenes.map((s) => s.name).join(", ")}`);
  if (fresh) for (const path of config.fresh) rmSync(config.at(path), { recursive: true, force: true });
  const app = await startApp(config, { fresh });
  try {
    const data = runSetup(config);
    const outDir = join(config.out, names.length ? names.join("-") : "full");
    mkdirSync(outDir, { recursive: true });
    const b = await browser(config);
    const page = await newPage(b, config);
    const h = new Director(page, config, { outDir, data, expect });
    await page.goto(config.url);
    await h.start();
    let finished = false;
    try {
      for (const scene of scenes) {
        if (names.length && !names.includes(scene.name)) continue;
        console.log(`• ${scene.name}`);
        await scene.run(h, page);
      }
      finished = true;
    } catch (e) {
      await page.screenshot({ path: join(outDir, "failed.png") }).catch(() => {});
      e.message += `\n(the screen at that moment: ${join(outDir, "failed.png")})`;
      throw e;
    } finally {
      await h.stop({ finished });
      await b.close();
    }
    python("assemble.py", [outDir]); // which removes the frames once the video is made
  } finally {
    app.stop();
  }
}

// After a change to the pronunciations or the voice: new audio for the lines that sound different, and the video
// assembled again, without recording. The picture stays the video's own (its frames are gone by then).
export async function revoice(config, run = "full") {
  const dir = join(config.out, run);
  if (!existsSync(join(dir, "timeline.json"))) throw new Error(`no finished recording in ${dir}: 'demo record' makes one`);
  const timeline = JSON.parse(readFileSync(join(dir, "timeline.json"), "utf8"));
  const voice = new Voice(config.voice);
  const spoken = pronouncer(config.pronounce);
  let changed = 0;
  try {
    for (const line of timeline.lines) {
      const now = await voice.say(spoken(line.text));
      if (basename(now.file) === basename(line.file)) continue;
      changed++;
      const longer = now.seconds - line.seconds;
      console.log(`• ${line.text}${longer > 0.3 ? `  (${longer.toFixed(2)} s longer: it may run into the next line)` : ""}`);
      Object.assign(line, { file: now.file, seconds: now.seconds });
    }
  } finally {
    voice.close();
  }
  if (!changed) return console.log("No line sounds different: nothing to do.");
  writeFileSync(join(dir, "timeline.json"), JSON.stringify(timeline));
  python("assemble.py", [dir]);
}

// Screenshots and accessibility trees (the names to find things by) of pages, for writing scenes.
export async function explore(config, paths) {
  const app = await startApp(config);
  try {
    runSetup(config);
    const dir = join(config.out, "explore");
    mkdirSync(dir, { recursive: true });
    const b = await browser(config);
    const page = await newPage(b, config);
    for (const path of paths.length ? paths : ["/"]) {
      await page.goto(config.url.replace(/\/$/, "") + path);
      await page.waitForTimeout(1500);
      const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
      await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
      writeFileSync(join(dir, `${name}.yaml`), await page.locator("body").ariaSnapshot());
      console.log(`${join(dir, name)}.png / .yaml`);
    }
    await b.close();
  } finally {
    app.stop();
  }
}

const videoOf = (config, run) => {
  const dir = join(config.out, run);
  const file = ["demo-youtube.mp4", "demo.mp4"].map((f) => join(dir, f)).find(existsSync);  // demo.mp4: an older run
  if (!file) throw new Error(`no video in ${dir} yet`);
  return file;
};
const seconds = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration",
  "-of", "csv=p=0", file], { encoding: "utf8" }));

// One image of a frame every `every` seconds, to look over a whole video at once.
export function sheet(config, run = "full", every = 5) {
  const file = videoOf(config, run);
  const n = Math.ceil(seconds(file) / every);
  const cols = n > 24 ? 6 : 4;
  const out = join(config.out, run, "sheet.png");
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", file, "-vf",
    `fps=1/${every},scale=480:-1,tile=${cols}x${Math.ceil(n / cols)}:padding=4`, "-frames:v", "1", out]);
  console.log(`${out}: ${n} frames, one every ${every} s, left to right`);
}

// Full-size frames at these times (in seconds, or m:ss).
export function frames(config, run, times) {
  const file = videoOf(config, run);
  for (const t of times) {
    const s = t.includes(":") ? t.split(":").reduce((a, b) => a * 60 + Number(b), 0) : Number(t);
    const out = join(config.out, run, `frame-${String(t).replace(":", "m")}.png`);
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", String(s), "-i", file, "-frames:v", "1", out]);
    console.log(out);
  }
}

// What Kokoro will say for `text` (its phonemes, with the config's pronunciations), and the line itself to
// listen to.
export async function say(config, text) {
  const voice = new Voice(config.voice);
  try {
    const spoken = pronouncer(config.pronounce)(text);
    console.log(await voice.phonemes(spoken));
    const line = await voice.say(spoken);
    const out = join(config.out, "say.m4a");
    mkdirSync(config.out, { recursive: true });
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", line.file, "-c:a", "aac", "-b:a", "128k", out]);
    console.log(`${out} (${line.seconds} s)`);
  } finally {
    voice.close();
  }
}

// A demo/ folder to start from: the config and a first scene.
export function init(root = process.cwd()) {
  const dir = join(root, "demo");
  mkdirSync(dir, { recursive: true });
  for (const name of ["demo.config.mjs", "scenes.mjs"]) {
    const to = join(dir, name);
    if (existsSync(to)) console.log(`${to} is there already`);
    else {
      copyFileSync(new URL(`../templates/${name}`, import.meta.url), to);
      console.log(`wrote ${to}`);
    }
  }
  const ignore = join(root, ".gitignore");
  const has = existsSync(ignore) && readFileSync(ignore, "utf8").split("\n").includes("demo/out/");
  if (!has) {
    appendFileSync(ignore, `${existsSync(ignore) && !readFileSync(ignore, "utf8").endsWith("\n") ? "\n" : ""}demo/out/\n`);
    console.log(`added demo/out/ to ${ignore}`);
  }
}

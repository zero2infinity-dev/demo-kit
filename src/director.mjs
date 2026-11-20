// The camera and hands. Records the page with Chromium's screencast, shows a cursor that glides to what it
// clicks, speaks each line, and keeps the timeline that assemble.py turns into the video: the frames, the
// narration, the chapters and the stretches cut out (waiting for the app).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { overlay } from "./overlay.js";
import { pronouncer, Voice } from "./voice.mjs";

const GAP = 0.45; // seconds of quiet after each line
const now = () => Date.now() / 1000;
export const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

export class Director {
  constructor(page, config, { outDir, data, expect }) {
    this.page = page;
    this.config = config;
    this.url = config.url.replace(/\/$/, "");
    this.data = data; // what the config's setup step wrote (JSON), if anything
    this.state = {}; // what one scene leaves for the next
    this.expect = expect; // Playwright's
    this.outDir = outDir;
    this.framesDir = `${outDir}/frames`;
    rmSync(this.framesDir, { recursive: true, force: true });
    mkdirSync(this.framesDir, { recursive: true });
    this.voice = new Voice(config.voice);
    this.spoken = pronouncer(config.pronounce);
    const { width, height, scale } = config.viewport;
    Object.assign(this, { width, height, scale });
    this.size = [Math.round(width * scale), Math.round(height * scale)];
    this.frames = [];
    this.writes = [];
    this.cuts = [];
    this.lines = [];
    this.chapters = [];
    this.cursor = { x: width / 2, y: height * 0.6 };
    this.screens = null; // the stage's layout, while one is shown
  }

  static async prepare(context, config) {
    await context.addInitScript(overlay, config.theme);
  }

  async start() {
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on("Page.screencastFrame", (f) => {
      const file = `${this.framesDir}/${String(this.frames.length).padStart(6, "0")}.png`;
      const png = Buffer.from(f.data, "base64");
      this.captured ??= [png.readUInt32BE(16), png.readUInt32BE(20)]; // the size, from the PNG's header
      this.frames.push({ file, t: f.metadata.timestamp ?? now() });
      this.writes.push(writeFile(file, png));
      this.cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await this.cdp.send("Page.startScreencast", { format: "png", maxWidth: this.size[0], maxHeight: this.size[1],
      everyNthFrame: 1 });
    this.t0 = now();
  }

  // `finished`: the scenes all ran. If not, the frames go (only a video needs them) and the run's timeline stays
  // the one of its last recording, so that `demo revoice` still matches its video.
  async stop({ finished = true } = {}) {
    this.tEnd = now();
    await this.cdp.send("Page.stopScreencast");
    await Promise.all(this.writes);
    this.voice.close();
    if (!finished) return rmSync(this.framesDir, { recursive: true, force: true });
    if (this.captured && this.captured.join() !== this.size.join()) {
      console.warn(`! Captured ${this.captured.join("×")} frames for a ${this.size.join("×")} video: it will look soft.`);
    }
    const timeline = { t0: this.t0, end: this.tEnd, size: this.size,
      title: this.config.title, frames: this.frames, cuts: this.cuts, lines: this.lines, chapters: this.chapters };
    writeFileSync(`${this.outDir}/timeline.json`, JSON.stringify(timeline));
  }

  #cutSoFar() {
    return this.cuts.reduce((s, [a, b]) => s + (b - a), 0);
  }

  // Narration: the line plays while `actions` run; the next line waits until this one has been heard.
  async say(text, actions) {
    const cutStart = now();
    const line = await this.voice.say(this.spoken(text)); // off camera if it had to be voiced
    if (now() - cutStart > 0.05) this.cuts.push([cutStart, now()]);
    const start = now();
    const cut = this.#cutSoFar();
    this.lines.push({ t: start, text, file: line.file, seconds: line.seconds });
    if (actions) await actions();
    const heard = now() - start - (this.#cutSoFar() - cut);
    if (heard < line.seconds + GAP) await sleep(line.seconds + GAP - heard);
  }

  // Waiting for the app (an engine, a build, a download): left out of the video.
  async offCamera(fn) {
    const a = now();
    try {
      return await fn();
    } finally {
      this.cuts.push([a, now()]);
    }
  }

  // Waits off camera until `locator` shows, unless it already does.
  async until(locator, { timeout = 180_000 } = {}) {
    const loc = locator.loc ?? locator;
    if (await loc.first().isVisible()) return;
    await this.offCamera(() => loc.first().waitFor({ timeout }));
  }

  chapter(text) {
    this.chapters.push({ t: now(), text });
    return this.page.evaluate(([t]) => window.__demo.chapter(t, 3200), [text]);
  }

  async goto(path, { wait = 0.6 } = {}) {
    this.screens = null;
    await this.page.goto(path.startsWith("http") ? path : this.url + path);
    await this.page.evaluate(([x, y]) => (window.__demo.install(), window.__demo.place(x, y)), [this.cursor.x, this.cursor.y]);
    await sleep(wait);
  }

  // A locator, a stage target (onStage) or a point.
  async #point(target, { dx = 0.5, dy = 0.5 } = {}) {
    if (typeof target.boundingBox !== "function") return target;
    await target.scrollIntoViewIfNeeded();
    const b = await target.boundingBox();
    if (!b) throw new Error(`not visible: ${target}`);
    return { x: b.x + b.width * dx, y: b.y + b.height * dy };
  }

  async move(target, opts = {}) {
    const p = await this.#point(target, opts);
    const dist = Math.hypot(p.x - this.cursor.x, p.y - this.cursor.y);
    const ms = opts.ms ?? Math.round(Math.min(950, 320 + dist * 0.75));
    await this.page.evaluate(([x, y, ms]) => window.__demo.move(x, y, ms), [p.x, p.y, ms]);
    await sleep(ms / 1000);
    this.cursor = p;
    await this.page.mouse.move(p.x, p.y);
    return p;
  }

  async click(target, opts = {}) {
    await this.move(target, opts);
    await this.page.evaluate(() => window.__demo.ripple());
    await sleep(0.08);
    await this.page.mouse.click(this.cursor.x, this.cursor.y);
    await sleep(opts.after ?? 0.35);
  }

  async drag(from, to, { ms = 700 } = {}) {
    await this.move(from);
    await this.page.mouse.down();
    await this.move(to, { ms });
    await this.page.mouse.up();
    await sleep(0.3);
  }

  // Types like a person. `clear` replaces what the field holds (some fields come filled in).
  async type(target, text, { delay = 75, clear = false } = {}) {
    await this.click(target, { after: 0.15 });
    if (clear) await this.page.keyboard.press("ControlOrMeta+A");
    for (const ch of text) {
      await this.page.keyboard.type(ch);
      await sleep((delay + Math.random() * delay * 0.6) / 1000);
    }
    await sleep(0.3);
  }

  async press(key, after = 0.5) {
    await this.page.keyboard.press(key);
    await sleep(after);
  }

  // A native <select> opens a menu the screencast doesn't show: point at it and set the value.
  async select(target, value) {
    await this.click(target, { after: 0.1 });
    await this.page.keyboard.press("Escape");
    await target.selectOption(String(value));
    await sleep(0.45);
  }

  // Outlines `target` and dims the rest for `seconds`; doesn't wait.
  async spot(target, seconds = 2.5) {
    await target.scrollIntoViewIfNeeded();
    const b = await target.boundingBox();
    await this.page.evaluate(([b, ms]) => window.__demo.spot(b, ms), [b, seconds * 1000]);
  }

  // Smooth scroll so that `target` (a locator, or an offset) is `margin` pixels from the top. What scrolls is the
  // page, or, in an app that keeps the page still (Streamlit), the pane that holds `target`.
  async scroll(target, { margin = 80, ms = 900 } = {}) {
    if (typeof target === "number") await this.page.evaluate(([top, ms]) => window.__demo.scroll(null, top, ms), [target, ms]);
    else await target.evaluate((e, [m, ms]) => window.__demo.scroll(e, m, ms), [margin, ms]);
    await sleep(0.1);
  }

  async title(heading, sub) {
    await this.page.evaluate(([h, s]) => window.__demo.title(h, s), [heading, sub]);
  }

  async untitle() {
    await this.page.evaluate(() => window.__demo.untitle());
    await sleep(0.7);
  }

  showCursor(visible = true) {
    return this.page.evaluate(([v]) => window.__demo.cursor(v), [visible]);
  }

  wait(seconds) {
    return sleep(seconds);
  }

  // JSON from the app's API (off screen), e.g. to pick a legal move or to read an id.
  async api(method, path, body) {
    const r = await fetch(this.url + path, { method, headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body) });
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
    return r.status === 204 ? null : r.json();
  }

  // The app under another host name (http://ann.localhost:8790): a separate origin, so each device on a stage
  // keeps its own storage. Browsers send *.localhost to this computer.
  origin(name) {
    const u = new URL(this.url);
    return `${u.protocol}//${name}.localhost${u.port ? `:${u.port}` : ""}`;
  }

  // Several screens side by side, each a scaled frame with a label: a computer and phones, say.
  //   screens: [{ id, url, label, phone, width, height, scale }]
  // A phone is `width` × 844 (390 by default) scaled to fill the height; a screen is `width` (1000) wide at
  // `scale` (0.6), `height` pixels high on the stage (all of it by default).
  async stage(screens, { gap = 36 } = {}) {
    const top = 40;
    const label = 26;
    const room = this.height - top - label - 24;
    const laid = screens.map((s) => {
      const width = s.width ?? (s.phone ? 390 : 1000);
      const scale = s.scale ?? (s.phone ? room / 844 : 0.6);
      return { ...s, width, scale, w: Math.round(width * scale), h: Math.min(room, s.height ?? room) };
    });
    let x = (this.width - laid.reduce((t, s) => t + s.w, 0) - gap * (laid.length - 1)) / 2;
    for (const s of laid) {
      Object.assign(s, { x, y: top + label });
      x += s.w + gap;
    }
    const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const t = this.config.theme;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;overflow:hidden;background:${t.background};font:600 15px/1 ${t.font}}
      .label{position:absolute;height:${label}px;text-align:center;color:${t.muted}}
      .screen{position:absolute;overflow:hidden;border-radius:12px;background:#1b1a18;box-shadow:0 0 0 1px #3a3835,0 12px 32px rgba(0,0,0,.5)}
      .phone{border-radius:28px;box-shadow:0 0 0 7px #040404,0 0 0 8px #44413d,0 12px 32px rgba(0,0,0,.6)}
      iframe{border:0;display:block;transform-origin:0 0;background:#1b1a18}
    </style></head><body>${laid.map((s) => `
      <div class="label" style="left:${s.x}px;top:${top}px;width:${s.w}px">${esc(s.label)}</div>
      <div class="screen ${s.phone ? "phone" : ""}" style="left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px">
        <iframe id="${esc(s.id)}" src="${esc(s.url)}" style="width:${s.width}px;height:${Math.ceil(s.h / s.scale)}px;transform:scale(${s.scale})"></iframe>
      </div>`).join("")}</body></html>`;
    await this.page.route(`${this.url}/__demo_stage`, (route) => route.fulfill({ contentType: "text/html", body: html }));
    await this.goto("/__demo_stage", { wait: 0 });
    this.screens = Object.fromEntries(laid.map((s) => [s.id, s]));
  }

  // Something inside one of the stage's screens, for click, move, spot and until: `find` gets its frame.
  onStage(id, find) {
    const s = this.screens?.[id];
    if (!s) throw new Error(`no screen ${id} on the stage`);
    const loc = find(this.page.frameLocator(`#${id}`));
    return {
      loc,
      scrollIntoViewIfNeeded: () => loc.scrollIntoViewIfNeeded(),
      boundingBox: async () => {
        const b = await loc.evaluate((e) => e.getBoundingClientRect().toJSON());
        return { x: s.x + b.x * s.scale, y: s.y + b.y * s.scale, width: b.width * s.scale, height: b.height * s.scale };
      },
    };
  }
}

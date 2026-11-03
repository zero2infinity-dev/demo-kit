// The narrator: one long-running Kokoro process, and the app's pronunciations.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { VOICE_CACHE, ensurePython, pythonEnv, script } from "./python.mjs";

// `pronounce` maps a word to its phonemes in misaki's notation ("/mˈIə/") or to other words to say ("Chess Tree").
// The subtitles keep the word as written.
export function pronouncer(pronounce = {}) {
  const rules = Object.entries(pronounce).map(([word, say]) => {
    const re = new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "g");
    return [re, say.startsWith("/") ? `[${word}](${say})` : say];
  });
  return (text) => rules.reduce((t, [re, to]) => t.replace(re, to), text);
}

export class Voice {
  constructor({ name, speed }) {
    this.voice = name;
    this.speed = speed;
    this.proc = spawn(ensurePython(), [script("tts.py"), "--serve", VOICE_CACHE],
      { stdio: ["pipe", "pipe", "inherit"], env: pythonEnv() });
    this.lines = createInterface({ input: this.proc.stdout })[Symbol.asyncIterator]();
  }

  // {file, seconds}: from the cache, or voiced now.
  async say(text) {
    this.proc.stdin.write(JSON.stringify({ text, voice: this.voice, speed: this.speed }) + "\n");
    const { value, done } = await this.lines.next();
    if (done) throw new Error("the voice (tts.py) stopped");
    return JSON.parse(value);
  }

  async phonemes(text) {
    this.proc.stdin.write(JSON.stringify({ text, voice: this.voice, phonemes: true }) + "\n");
    return JSON.parse((await this.lines.next()).value).phonemes;
  }

  close() {
    this.proc.stdin.end();
  }
}

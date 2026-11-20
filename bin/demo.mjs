#!/usr/bin/env node
// demo: narrated demo videos of web apps. See README.md.
import { explore, frames, init, record, revoice, say, sheet } from "../src/commands.mjs";
import { loadConfig, VERSION } from "../src/config.mjs";

const HELP = `demo ${VERSION}: narrated demo videos of web apps, from demo/demo.config.mjs and demo/scenes.mjs

  demo make                    record every scene from fresh data → demo/out/full/demo-youtube.mp4
  demo record [scene ...]      record some scenes (or all), keeping the data → demo/out/<scenes>/
  demo revoice [run]           voice again the lines a pronunciation change affects, without recording
  demo say "text"              what Kokoro will say (phonemes) → demo/out/say.m4a
  demo explore [path ...]      screenshots and accessibility trees of pages → demo/out/explore/
  demo sheet [run] [seconds]   a frame every 5 (or n) seconds in one image → demo/out/<run>/sheet.png
  demo frames run time ...     full-size frames at these times (seconds or m:ss)
  demo init                    start a demo/ folder here

A run is a folder in demo/out: "full" (the default) or the scene names joined by "-".`;

const [command, ...args] = process.argv.slice(2);
try {
  if (!command || command === "help" || command === "--help" || command === "-h") console.log(HELP);
  else if (command === "--version") console.log(VERSION);
  else if (command === "init") init();
  else {
    const config = await loadConfig();
    if (command === "make") {
      if (args.length) throw new Error("'demo make' records everything; 'demo record <scenes>' records some");
      await record(config, [], { fresh: true });
    } else if (command === "record") await record(config, args);
    else if (command === "revoice") await revoice(config, args[0]);
    else if (command === "say") await say(config, args.join(" "));
    else if (command === "explore") await explore(config, args);
    else if (command === "sheet") sheet(config, args[0], args[1] ? Number(args[1]) : undefined);
    else if (command === "frames") frames(config, args[0], args.slice(1));
    else throw new Error(`unknown command '${command}'\n\n${HELP}`);
  }
  process.exit(0);
} catch (e) {
  console.error(`demo: ${e.message}`);
  process.exit(1);
}

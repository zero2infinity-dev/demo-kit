// How demo-kit records this app's demo video. Paths are relative to the folder that holds demo/.
export default {
  requires: "0.1", // the demo-kit version this was written for
  url: "http://localhost:3000",

  // How to start the app for a recording (a port of its own, data of its own). Without it, the app must be
  // running already.
  // start: { command: "npm run dev -- --port 3000", health: "/", env: {} },

  // Data the scenes need (finished games, sample documents...), made once through the app's API. While
  // `creates` exists it isn't made again; if it's JSON, scenes read it as h.data.
  // setup: { command: "node demo/seed.mjs", creates: "demo/out/seed.json" },

  // Removed by `demo make` before starting the app, so the recording starts from fresh data.
  // fresh: ["demo/data", "demo/out/seed.json"],

  scenes: "scenes.mjs",
  voice: { name: "af_heart", speed: 1.0 }, // Kokoro's voices: af_heart, af_bella, bf_emma, am_michael, bm_george...

  // Words the voice says wrong: phonemes in misaki's notation between slashes, or other words. Check one with
  // `demo say "the sentence"`, then `demo revoice` puts a fix into a recording.
  pronounce: {
    // live: "/lˈIv/", // as in a live game
    // SQL: "sequel",
  },

  viewport: { width: 1280, height: 720, scale: 3 }, // laid out at 1280 × 720, recorded at 3840 × 2160
  colorScheme: "dark",
};

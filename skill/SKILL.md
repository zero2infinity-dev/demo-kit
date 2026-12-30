---
name: demo-video
description: Make or change a narrated demo video of a web app with demo-kit (Playwright drives the app in Chrome, Kokoro speaks the narration locally, ffmpeg assembles it with subtitles and chapters). Use when asked for a demo video, screencast, product tour or walkthrough video of an app, or to re-record a scene, change the narration or fix a word the voice says wrong in an existing one (a repo with demo/demo.config.mjs).
---

# Demo videos with demo-kit

demo-kit lives in `~/claude/github/demo-kit`, and its `demo` command is on the PATH (`npm link` there). An app
keeps only its own part in `demo/`: `demo.config.mjs`, `scenes.mjs`, and any glue it needs (a start script, a
seed script). The API and the config are in demo-kit's README.md: read it before writing scenes.

If `demo` is missing: `cd ~/claude/github/demo-kit && npm install && npm link`. The first recording sets up
Kokoro in `~/.cache/demo-kit` (about 330 MB of weights from Hugging Face): say so before it runs.

## A demo for a new app

1. **Find what to show.** The README's features, the routes, and above all the end-to-end tests: they have
   working flows and selectors. List the features and agree on them with the user if it isn't obvious.
2. **`demo init`** in the repo root, then fill in `demo/demo.config.mjs`:
   - `url` on a port of its own, and `start`: a command that runs the app with **its own data folder**, never
     the user's data. A small `demo/start.sh` is fine when the app needs a build first.
   - `setup`: a script that makes, through the app's API, the data the scenes need (finished games, sample
     documents...), writing the ids to JSON that the scenes read as `h.data`. `fresh` lists what `demo make`
     removes first.
3. **`demo explore / /some/page`**: screenshots and accessibility trees in `demo/out/explore/`. Read the YAML
   for the roles, names and labels to find things by.
4. **Write the scenes**: about 4–5 minutes in all at ~150 words a minute, a chapter per feature. Each scene
   gets to where it starts by itself, so `demo record <scene>` works alone. Keep lines short and concrete,
   and show what each line says while it's said.
5. **Record a scene or two at a time** (`demo record intro setup`), look at the result, fix, repeat. Then
   `demo make` for the whole video from fresh data.
6. **Check the app's performance** (next section) and report what you find with the video.
7. **Send the video** with SendUserFile. A run makes only `demo-youtube.mp4` and, when that is over 30 MiB,
   `demo-small.mp4`; don't make other copies of them. Phone and web viewers can't receive more than 30 MiB,
   so send `demo-small.mp4` when it exists, otherwise `demo-youtube.mp4`. For YouTube, the file to upload is
   `demo-youtube.mp4`, with `chapters.txt` in the description and `demo.srt` as its subtitles.

## Checking the app's performance

Do this every time demo-kit runs on an app, a re-recording included. Recording drives every main flow in a real
browser, which is when slowness shows, and the video hides it: `h.until` and `h.offCamera` cut the waits out.

- **Every wait you cut is a suspect.** Note what the app was doing and how long it took. So is anything that
  stutters, freezes or answers a click late.
- **Measure the slow ones** outside the recording: how long until the page is ready, which requests are slow or
  large (over about 1 s, or 1 MB), and whether the page's own script holds it up (long tasks over 200 ms).
- **Demo data is small, so also try a realistic large amount**: ten times the rows, years of history, on a scratch
  copy of the data, never the user's. Look for time or size that grows faster than the data: a query per
  row, whole tables read to show a few rows, everything sent or drawn at once, the same work redone on every visit.
- **Report it**: the flow, the measured time and the likely cause, or that nothing was slow and what you tried. Fix
  it only if the user asks, or if it's small and safe; measure before and after, and re-record what changed.

## Checking a recording

You can see the video but not hear it.

- `demo sheet <run> [seconds]` puts a frame every few seconds in one image: read it. `demo frames <run> 1:05
  2:30` gives full-size frames for detail (legibility, a highlight in the wrong place).
- The voice: check a sentence with `demo say "..."`, which prints Kokoro's phonemes (misaki's notation: I = aɪ
  as in "five", A = eɪ, O = oʊ, W = aʊ, Y = ɔɪ, ˈ before the stressed syllable). Words with two readings
  ("live", "read", "lead") and names are the usual mistakes. Fix them in the config's `pronounce`, then
  `demo revoice` puts the fix into the recording without recording again. It keeps the video's picture as it is
  (a run keeps no frames once its video is made), so a change on screen needs `demo record`.
- Tell the user what you couldn't check (how it sounds), and what to listen for.

## Things that go wrong

- A recording needs room while it runs: its PNG frames (in the run's `frames/`) take about 2 GB per 5 minutes at
  4K. They're removed once the video is made, or when the recording fails. On a nearly full disk, record a scene or
  two at a time, or at a lower `viewport.scale`.
- Native `<select>` menus don't appear in the recording: use `h.select`, which shows the click and sets the
  value.
- Fields can come filled in ("White" in a name field): `h.type(target, text, { clear: true })`.
- Don't assume the app's state: check it in a recording (whose turn it is, which dialog is open). An opening
  line that ends with White's move means Black chooses first.
- Waiting for the app (an engine, a build, a page that loads slowly): `h.until(locator)` or `h.offCamera(fn)`,
  so the wait is cut. A second or so on camera is fine and looks natural.
- Randomness (an engine's reply, generated content): decide at run time from what the app offers (`h.api`
  can read the legal moves, say), not from a fixed list.
- Several devices at once: `h.stage` with `h.origin("ann")` addresses gives each its own storage. The app has to
  accept `*.localhost` host names.
- Data the viewers see must look plausible: a "player" whose moves were Stockfish's got rated ≤ 600 by a
  human-like model. Make demo data the way a person would produce it.
- Nothing private: the demo's own data, made-up names and addresses (not the computer's LAN IP or name).
- A stuck state in the recording ("refining…" for ever) can be a bug in the app: look into it and tell the
  user, rather than recording around it.

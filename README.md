# demo-kit

Narrated demo videos of web apps, made by a script, so they can be made again whenever an app changes.
Playwright drives the app in Chrome with a visible cursor, [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M)
speaks the narration on this computer, and ffmpeg puts it together: a 4K, 60 fps MP4 with subtitles and
chapters, and a copy ready for YouTube.

![A demo recorded by demo-kit: a title card, a highlighted button, and the cursor opening a page and scrolling to its chart](docs/demo.gif)

*Made with demo-kit from four short lines of narration and a few clicks. The GIF is smaller than the video and has no sound.*

An app keeps only its own part, in a `demo/` folder: a config and its scenes.

## Setting up

Needs Node 20+, [uv](https://docs.astral.sh/uv/), ffmpeg and Google Chrome.

```bash
git clone https://github.com/zero2infinity-dev/demo-kit.git ~/claude/github/demo-kit
cd ~/claude/github/demo-kit
npm install
npm link            # puts `demo` on the PATH
```

The first recording sets up Kokoro in `~/.cache/demo-kit/` (once for every app) and downloads its weights
(about 330 MB). Voiced lines are cached there too, so a line is only voiced again when its words change.

For Claude Code, the `demo-video` skill (`skill/SKILL.md`) explains how to make an app's demo with this:

```bash
mkdir -p ~/.claude/skills && ln -s ~/claude/github/demo-kit/skill ~/.claude/skills/demo-video
```

## Using it

In an app's repo:

```bash
demo init                    # demo/demo.config.mjs and a first demo/scenes.mjs; demo/out/ in .gitignore
demo explore / /settings     # screenshots and accessibility trees of pages, for writing scenes
demo record intro            # record some scenes → demo/out/intro/
demo make                    # everything, from fresh data → demo/out/full/
demo sheet                   # a frame every 5 s in one image, to look the video over
demo frames full 1:05        # a full-size frame
demo say "Then it's live."   # the phonemes Kokoro will say, and the line to listen to
demo revoice                 # after a pronunciation fix: new audio, no new recording
```

Each run's folder in `demo/out/` holds:

- `demo-youtube.mp4`: the video, at full size and 60 fps, ready to upload to YouTube.
- `demo-small.mp4`: when `demo-youtube.mp4` is over 30 MiB, a copy under that (up to 1080p, 30 fps) with the
  subtitles and chapters in it, to send or watch.
- `demo.srt` and `chapters.txt`: the subtitles, and the chapter times for a video description.

### Check the app's performance too

Whenever demo-kit runs on an app, check that app for performance issues. A demo goes through every main flow in
a real browser, and the waits it cuts (`h.until`, `h.offCamera`) never show in the video. Note what was slow, measure
it, try the same flows with a realistic large amount of data (on a scratch copy), and report or fix what you find.
The steps are in [skill/SKILL.md](skill/SKILL.md), under "Checking the app's performance".

### Putting it on YouTube

1. Upload `demo-youtube.mp4`: H.264 High at 60 fps, BT.709, stereo AAC at 48 kHz, as
   [YouTube recommends](https://support.google.com/youtube/answer/1722171).
2. Paste `chapters.txt` into the description. YouTube makes
   [chapters](https://support.google.com/youtube/answer/9884579) from it if there are at least three, each 10 s or
   longer.
3. Add `demo.srt` as a subtitle file with timing, under Subtitles in YouTube Studio.

## The config: `demo/demo.config.mjs`

```js
export default {
  requires: "0.1",                      // the demo-kit version it was written for
  title: "ChessTree",                   // the first chapter's name
  url: "http://localhost:8790",
  start: { command: "demo/start.sh", health: "/api/health", env: {}, timeout: 120 },
  setup: { command: "python demo/seed.py", creates: "demo/out/seed.json" },
  fresh: ["demo/data", "demo/out/seed.json"],
  scenes: "scenes.mjs",
  voice: { name: "af_heart", speed: 1.0 },
  pronounce: { Maia: "/mˈIə/", ChessTree: "Chess Tree" },
  viewport: { width: 1280, height: 720, scale: 3 },
  colorScheme: "dark",
  theme: { background: "#161514", accent: "#6cc4a4", highlight: "#f2c14e" },
  browser: { channel: "chrome", args: [] },
};
```

The settings:

- **Paths** are relative to the folder that holds `demo/`, except `scenes`, which is relative to the config.
- **`start`** runs the app for a recording, with `DEMO_URL` set. Without it, the app must already be running.
  - `demo record` and `demo explore` use an app that is already running.
  - `demo make` refuses one, since its data wouldn't be fresh.
- **`setup`** runs while `creates` doesn't exist. A JSON `creates` file is the scenes' `h.data`.
- **`pronounce`** maps a word to phonemes in [misaki](https://github.com/hexgrad/misaki)'s notation, between
  slashes, or to other words to say. The subtitles keep the word as written. Kokoro's voices are listed on its
  [model page](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md). A voice's first letter is its
  language (`a` American English, `b` British English).
- **`viewport`** is the room the page lays out in, `width` × `height`, and `scale` how sharply it's painted: the video
  is `width` × `scale` wide, 3840 × 2160 here. A 1440 × 810 layout gets the same video with `scale: 8 / 3`. The scale
  changes nothing about the layout, and a lower one needs less room while recording: the frames of a 5-minute
  recording take about 2 GB at this size until the video is made.

## Scenes: `demo/scenes.mjs`

A list of scenes, each a name and what happens:

```js
const setup = {
  name: "setup",
  async run(h, page) {
    await h.chapter("Setting up a game");
    await h.say("A new game starts here.", async () => {
      await h.click(page.getByRole("link", { name: "New game" }));
      await h.type(page.getByLabel("Name"), "Friday club");
    });
    await h.click(page.getByRole("button", { name: "Create game" }));
    await h.until(page.getByRole("heading", { name: "Friday club" }));   // cut while it loads
  },
};
export default [intro, setup, outro];
```

`h.say(text, actions)` says the line while `actions` run. The next line waits until it has been heard.
Targets are Playwright locators, or points `{ x, y }`.

### Narration and titles

| | |
|---|---|
| `h.say(text, actions?)` | a line of narration, while `actions` happen on screen |
| `h.chapter(text)` | a chapter: a label on screen, a chapter in the MP4 and in `chapters.txt` |
| `h.title(heading, sub)`, `h.untitle()` | a full-screen title card, and its fade |

### Moving around the page

| | |
|---|---|
| `h.goto(path)` | open a page of the app (or a full URL) |
| `h.click(target)`, `h.move(target)`, `h.drag(from, to)` | with the cursor gliding there |
| `h.type(target, text, { clear })` | types at a person's pace; `clear` replaces what's there |
| `h.press(key)`, `h.select(target, value)` | a key; a `<select>`'s value (its menu wouldn't show) |
| `h.scroll(target or y, { margin, ms })` | smooth scroll to an element or an offset: the page, or the pane that scrolls in an app that keeps the page still (Streamlit) |
| `h.spot(target, seconds)` | outline something and dim the rest |
| `h.showCursor(visible)` | hide or show the cursor |

### Waiting

| | |
|---|---|
| `h.until(locator)`, `h.offCamera(fn)` | waits that are cut out of the video |
| `h.wait(seconds)` | a pause on camera |

### Several screens at once

| | |
|---|---|
| `h.stage(screens)` | screens side by side: `{ id, url, label, phone, width, height, scale }` |
| `h.onStage(id, find)` | a target inside one: `find` gets that screen's frame locator |
| `h.origin(name)` | the app at `name.localhost`: a separate origin, so each device keeps its own storage |

### Data and state

| | |
|---|---|
| `h.api(method, path, body)` | the app's API, off screen (to read an id, or pick a legal move) |
| `h.data`, `h.state`, `h.expect`, `h.url` | the setup's JSON; state shared between scenes; Playwright's `expect`; the app's URL |

## How it works

1. **Recording.** Chromium's screencast captures every frame the page paints, up to 60 a second, as a PNG in the run's
   `frames/` folder. Chrome runs at the real device scale (`--force-device-scale-factor`) because the screencast
   ignores an emulated one, such as Playwright's `deviceScaleFactor`. The cursor, highlights and titles are drawn into
   the page.
2. **Voice.** Each line is voiced before it plays (`python/tts.py`, cached by voice and text). When a line
   isn't in the cache yet, voicing it is cut out of the video, as waits are.
3. **Timeline.** `timeline.json` records when each frame, line, chapter and cut happened.
4. **Assembly.** `python/assemble.py` turns it into the video. Each frame lasts until the next, less any cut;
   the lines are mixed into one voice track; the subtitles are timed by each line's length. The picture goes from RGB
   to BT.709 once, at a low CRF, since it's what YouTube's own encode starts from. Then the frames are removed: they
   take GBs at 4K, and nothing needs them once the video is made. A recording that fails removes its frames too, and
   leaves the run's earlier video and timeline as they were.
5. **Voicing again.** `demo revoice` voices the lines whose pronunciation changed and assembles the run again from
   `timeline.json`. The picture doesn't change, so it keeps the video's own, the same packets at the same times,
   and makes the sound, subtitles and chapters again.

## License

[MIT](LICENSE)

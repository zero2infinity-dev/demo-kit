"""Turns the recorder's timeline into the video: the frames into H.264, the lines into one voice track,
plus subtitles and chapters.

    python assemble.py RUN_DIR

Writes in that folder demo.mp4 (with a subtitle track and chapters), demo-youtube.mp4 (the same video and sound, as
YouTube asks for them), demo.srt and chapters.txt, and, when demo.mp4 is bigger than many places take (30 MiB),
demo-small.mp4 too.

Then it removes the frames, which take GBs at 4K. Run again on a folder without them (demo revoice), it keeps the
picture of the video it made before, the same packets at the same times, and makes the rest again.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

FPS = 60
RATE = 24_000  # Kokoro's sample rate
LEAD = 0.1  # the voice starts just after the line's actions do
CUE_CHARS = 84  # longest subtitle line
SMALL = 30 * 2**20  # a common upload limit (chat apps, phones)


def merged(cuts: list[list[float]], t0: float, end: float) -> list[list[float]]:
    out: list[list[float]] = []
    for a, b in sorted(cuts):
        a, b = max(a, t0), min(b, end)
        if b <= a:
            continue
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def cues(text: str, start: float, seconds: float) -> list[tuple[float, float, str]]:
    """The line split into subtitle-sized parts, each shown for its share of the line's length."""
    parts = []
    for sentence in re.split(r"(?<=[.!?:])\s+", text.strip()):
        while len(sentence) > CUE_CHARS:
            cut = sentence.rfind(", ", 0, CUE_CHARS)
            cut = cut + 1 if cut > 30 else sentence.rfind(" ", 0, CUE_CHARS)
            parts.append(sentence[:cut].strip())
            sentence = sentence[cut:].strip()
        parts.append(sentence)
    total = sum(len(p) for p in parts)
    out, t = [], start
    for p in parts:
        d = seconds * len(p) / total
        out.append((t, t + d, p))
        t += d
    return out


def stamp(t: float, sep: str = ",") -> str:
    ms = round(t * 1000)
    return f"{ms // 3_600_000:02}:{ms // 60_000 % 60:02}:{ms // 1000 % 60:02}{sep}{ms % 1000:03}"


def earlier_video(run: Path, total: float) -> Path:
    """The video made from this timeline before its frames were removed."""
    for video in (run / "demo-youtube.mp4", run / "demo.mp4"):
        if video.exists():
            seconds = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                      "stream=duration", "-of", "csv=p=0", str(video)],
                                     capture_output=True, text=True, check=True).stdout.strip()
            if abs(float(seconds) - total) < 0.05:
                return video
    sys.exit(f"{run}: no frames (they're removed once the video is made) and no video of this timeline.json, so "
             f"there's nothing to assemble: record it again with 'demo record'")


def main(run_dir: str) -> None:
    run = Path(run_dir)
    tl = json.loads((run / "timeline.json").read_text())
    t0, end = tl["t0"], tl["end"]
    cuts = merged(tl["cuts"], t0, end)

    def at(t: float) -> float:
        """Wall-clock time → time in the video."""
        t = min(max(t, t0), end)
        return t - t0 - sum(min(b, t) - a for a, b in cuts if a < t)

    total = at(end)

    # Video: each frame shows until the next one, less whatever was cut. Without the frames (removed once the video
    # was made), the picture is the earlier video's: voicing again changes nothing in it.
    frames = sorted(tl["frames"], key=lambda f: f["t"])
    from_frames = all(Path(f["file"]).exists() for f in frames)
    if from_frames:
        listing = []
        for i, f in enumerate(frames):
            a = t0 if i == 0 else f["t"]
            b = frames[i + 1]["t"] if i + 1 < len(frames) else end
            d = at(b) - at(a)
            if d > 0:  # 6 places: rounder, and the picture falls behind the voice
                listing.append(f"file '{f['file']}'\nduration {d:.6f}")
        listing.append(f"file '{frames[-1]['file']}'")  # the concat demuxer drops the last duration otherwise
        (run / "frames.txt").write_text("\n".join(listing) + "\n")
        w, h = (round(v) // 2 * 2 for v in tl["size"])  # 4:2:0 needs even sizes
        # Through RGB, so every frame takes the same path to BT.709 (a recording's PNGs, or an older one's JPEGs,
        # which go wrong in the scaler's direct YUV to YUV conversion). Low CRF: this is what YouTube's own encode
        # starts from.
        source = ["-f", "concat", "-safe", "0", "-i", str(run / "frames.txt")]
        picture = [
            "-vf", f"fps={FPS},format=rgb24,scale={w}:{h}:force_original_aspect_ratio=decrease:"
                   f"flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=limited,"
                   f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,format=yuv420p,"
                   f"setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709",
            "-c:v", "libx264", "-preset", "slow", "-crf", "10", "-profile:v", "high",
        ]
    else:
        # The same packets at the same times. demo-youtube.mp4 has no edit list, so its times start later.
        source = ["-i", str(earlier_video(run, total))]
        picture = ["-c:v", "copy", "-bsf:v", "setts=pts=PTS-STARTPTS:dts=DTS-STARTPTS"]

    # Voice and subtitles.
    voice = np.zeros(int(total * RATE) + RATE, dtype=np.float32)
    subtitles = []
    for line in tl["lines"]:
        start = at(line["t"]) + LEAD
        data, rate = sf.read(line["file"], dtype="float32")
        assert rate == RATE
        i = int(start * RATE)
        n = min(len(data), len(voice) - i)
        voice[i : i + n] += data[:n]
        subtitles += cues(line["text"], start, line["seconds"])
    sf.write(run / "voice.wav", voice[: int(total * RATE)], RATE)
    srt = [f"{k}\n{stamp(a)} --> {stamp(b)}\n{text}\n" for k, (a, b, text) in enumerate(subtitles, 1)]
    (run / "demo.srt").write_text("\n".join(srt))

    # Chapters, for the player and for a video description.
    chapters = [(at(c["t"]), c["text"]) for c in tl["chapters"]]
    if not chapters or chapters[0][0] > 0.5:
        chapters.insert(0, (0.0, tl.get("title") or "Introduction"))
    meta = [";FFMETADATA1"]
    for k, (a, title) in enumerate(chapters):
        b = chapters[k + 1][0] if k + 1 < len(chapters) else total
        meta += ["[CHAPTER]", "TIMEBASE=1/1000", f"START={round(a * 1000)}", f"END={round(b * 1000)}", f"title={title}"]
    (run / "chapters.ffmeta").write_text("\n".join(meta) + "\n")
    (run / "chapters.txt").write_text("".join(f"{int(a) // 60}:{int(a) % 60:02} {title}\n" for a, title in chapters))

    # Written beside it first, since the earlier video can be demo.mp4 itself.
    made = run / "demo.new.mp4"
    try:
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *source,
            "-i", str(run / "voice.wav"), "-i", str(run / "demo.srt"), "-i", str(run / "chapters.ffmeta"),
            "-map", "0:v", "-map", "1:a", "-map", "2:s", "-map_chapters", "3",
            *picture,
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ac", "2", "-c:a", "aac", "-b:a", "384k", "-ar", "48000",
            "-c:s", "mov_text", "-metadata:s:s:0", "language=eng",
            "-t", f"{total:.3f}", "-movflags", "+faststart", str(made),
        ], check=True)
        made.replace(run / "demo.mp4")
    finally:
        made.unlink(missing_ok=True)
    print(f"{run / 'demo.mp4'}: {int(total) // 60}:{int(total) % 60:02}, {len(tl['lines'])} lines, "
          f"{len(cuts)} cuts ({sum(b - a for a, b in cuts):.0f} s left out)")

    # YouTube asks for no edit lists, and takes subtitles and chapters separately (demo.srt, chapters.txt).
    youtube = run / "demo-youtube.mp4"
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(run / "demo.mp4"),
        "-map", "0:v", "-map", "0:a", "-c", "copy", "-map_chapters", "-1", "-use_editlist", "0",
        "-movflags", "+faststart", str(youtube),
    ], check=True)
    print(f"{youtube}: {youtube.stat().st_size / 2**20:.1f} MiB, to upload to YouTube")

    small = run / "demo-small.mp4"
    small.unlink(missing_ok=True)
    if (run / "demo.mp4").stat().st_size > SMALL:
        # 25 MiB over the length, less the audio: the bitrate for a copy under the limit, at a size that bitrate suits.
        kbps = max(300, int((25 * 2**20 * 8 / total - 140_000) / 1000))
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(run / "demo.mp4"), "-map", "0",
            "-vf", "fps=30,scale=-2:'min(1080,ih)':flags=lanczos",
            "-c:v", "libx264", "-preset", "slow", "-b:v", f"{kbps}k", "-maxrate", f"{kbps * 2}k",
            "-bufsize", f"{kbps * 4}k", "-c:a", "aac", "-b:a", "128k", "-c:s", "copy",
            "-movflags", "+faststart", str(small),
        ], check=True)
        print(f"{small}: {small.stat().st_size / 2**20:.1f} MiB, for places that take up to 30 MiB")

    if from_frames:
        size = sum(Path(f["file"]).stat().st_size for f in frames)
        shutil.rmtree(run / "frames", ignore_errors=True)
        (run / "frames.txt").unlink(missing_ok=True)
        room = f"{size / 2**30:.1f} GiB" if size >= 2**30 else f"{size / 2**20:.0f} MiB"
        print(f"Removed the {len(frames)} frames ({room}), now that the video is made")


if __name__ == "__main__":
    main(sys.argv[1])

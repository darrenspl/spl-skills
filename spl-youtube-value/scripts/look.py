#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11,<13"]
# ///
"""Pull still pictures out of a video, so an AI model can see what is on screen.

  uv run look.py SOURCE --out DIR                       pictures from the whole video
  uv run look.py SOURCE --out DIR --start 2:15 --end 2:45   a closer look at one part
  uv run look.py SOURCE --out DIR --detail none --at 4:32,7:10   only these moments

SOURCE is a file or any link yt-dlp can read. A second run with the same DIR uses the
video that is already there. Prints the folder, then one line for each picture: its time, why, and its file name.

How many pictures to take, and the detail levels, are adapted from claude-video by Bradley Bonanno
(https://github.com/bradautomates/claude-video), MIT license, see ../LICENSE-claude-video.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import subprocess
import sys
from pathlib import Path

from extract_video import (
    ExtractionError,
    FrameCandidate,
    detect_scene_candidates,
    extract_frame,
    format_human_timestamp,
    image_signature,
    require_executable,
    run_command,
    signatures_are_duplicates,
)
from youtube_ingest import yt_dlp_tries

CAPS = {"none": 0, "quick": 50, "balanced": 100, "all": None}
MAX_FPS = 2.0


def seconds(value: str) -> float:
    try:
        parts = [float(part) for part in value.strip().split(":")]
    except ValueError:
        parts = []
    if not 1 <= len(parts) <= 3 or any(not 0 <= part < float("inf") for part in parts):
        raise argparse.ArgumentTypeError(f"not a time: {value!r} (use SS, MM:SS, or HH:MM:SS)")
    total = 0.0
    for part in parts:
        total = total * 60 + part
    return total


def moments(value: str) -> list[float]:
    return sorted({seconds(part) for part in value.split(",") if part.strip()})


def budget(span: float, focused: bool) -> int:
    """How many pictures suit a stretch of video this long. A named part gets more."""
    steps = ((5, 10), (15, 30), (30, 60), (60, 80)) if focused else ((30, 30), (60, 40), (180, 60), (600, 80))
    return next((count for limit, count in steps if span <= limit), 100)


def evenly(items: list, count: int | None) -> list:
    if count is None or len(items) <= count:
        return items
    if count <= 1:
        return items[:count]
    return [items[round(i * (len(items) - 1) / (count - 1))] for i in range(count)]


def uniform(start: float, end: float, count: int) -> list[FrameCandidate]:
    step = (end - start) / max(1, count)
    return [FrameCandidate(start + step * i, "interval") for i in range(max(1, count))]


def keyframes(video: Path, start: float, end: float) -> list[FrameCandidate]:
    found = run_command((
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-skip_frame", "nokey",
        "-read_intervals", f"{start:.3f}%{end:.3f}", "-show_entries", "frame=pts_time",
        "-of", "csv=p=0", str(video),
    )).stdout
    times = [float(line.strip(",")) for line in found.split() if line.strip(",") not in ("", "N/A")]
    return [FrameCandidate(time, "keyframe") for time in times if start <= time < end]


def get_video(source: str, out: Path) -> Path:
    if not source.startswith(("http://", "https://")):
        path = Path(source).expanduser().resolve()
        if not path.is_file():
            raise ExtractionError(f"No such file: {path}")
        return path
    # The name comes from the link, so one DIR can hold two videos and never mix them.
    name = "video-" + hashlib.sha256(source.encode()).hexdigest()[:12]

    def ready() -> list[Path]:
        return [p for p in out.glob(name + ".*") if p.stem == name and p.suffix in (".mp4", ".mkv", ".webm", ".mov")]

    for program in () if ready() else yt_dlp_tries():
        subprocess.run(
            [*program, "--no-playlist", "-f", "bv*[height<=720]+ba/b[height<=720]/bv+ba/b",
             "--merge-output-format", "mp4", "-o", str(out / (name + ".%(ext)s")), "--", source],
            stdout=sys.stderr,
        )
        if ready():
            break
    if not ready():
        raise ExtractionError("yt-dlp got no video. Its own message is above.")
    return ready()[0]


def pick(video: Path, start: float, end: float, args: argparse.Namespace, cap: int | None) -> list[FrameCandidate]:
    if args.detail == "none" or cap == 0:
        return []
    count = min(budget(end - start, args.focused), int((end - start) * MAX_FPS) or 1)
    if args.fps:
        return uniform(start, end, int((end - start) * min(args.fps, MAX_FPS)) or 1)
    if args.detail == "quick":
        found, enough = keyframes(video, start, end), 4
    else:
        found, enough = detect_scene_candidates(video, 0.20, start, end), 8
        found.insert(0, FrameCandidate(start, "boundary"))
    if len(found) < enough:  # a still video: keep the few changes and add even steps
        found += uniform(start, end, count)
    once = {round(item.timestamp, 3): item for item in found}  # one picture for one moment
    return [once[time] for time in sorted(once)]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source")
    parser.add_argument("--out", type=Path, required=True, help="work folder")
    parser.add_argument("--detail", choices=CAPS, default="balanced",
                        help="none: only --at. quick: 50 at most. balanced: 100 at most. all: every scene, no limit")
    parser.add_argument("--start", type=seconds, default=0.0)
    parser.add_argument("--end", type=seconds)
    parser.add_argument("--at", type=moments, default=[], help="exact times, with commas between")
    parser.add_argument("--max-frames", type=int, help="your own limit")
    parser.add_argument("--fps", type=float, help="pictures a second, evenly spaced, 2 at most")
    parser.add_argument("--width", type=int, default=512, help="use 1024 to read small text")
    parser.add_argument("--keep-duplicates", action="store_true")
    args = parser.parse_args()
    if (args.max_frames is not None and args.max_frames < 1) or args.width < 64 or (args.fps is not None and args.fps <= 0):
        parser.error("--max-frames and --fps must be above 0, and --width at least 64")

    require_executable("ffmpeg")
    require_executable("ffprobe")
    out = args.out.expanduser().resolve()
    out.mkdir(parents=True, exist_ok=True)
    video = get_video(args.source, out)
    length = run_command(("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video))).stdout
    try:
        duration = float(length)
    except ValueError:
        raise ExtractionError("This file has no length, so it may not be a video.") from None
    end = min(args.end if args.end is not None else duration, duration)
    if args.start >= end:
        raise ExtractionError(f"--start must be before --end, and the video is {format_human_timestamp(duration)} long.")
    args.focused = args.start > 0 or args.end is not None

    cap = args.max_frames if args.max_frames is not None else CAPS[args.detail]
    asked = [t for t in args.at if args.start <= t <= end]
    if cap:
        asked = evenly(asked, cap)
    room = None if cap is None else max(0, cap - len(asked))
    found = pick(video, args.start, end, args, room)
    # Three times the limit leaves enough after look-alikes go, without cutting out a thousand pictures.
    found = evenly(found, None if room is None else room * 3)

    shots = out / "frames"
    shots.mkdir(exist_ok=True)
    for kind in ("frame", "asked"):  # only what an earlier run made
        for old in shots.iterdir():
            if re.fullmatch(kind + r"_\d{6}\.\d{3}\.jpg", old.name):
                old.unlink()

    def shoot(item: FrameCandidate, kind: str) -> Path | None:
        path = shots / f"{kind}_{item.timestamp:010.3f}.jpg"
        try:
            extract_frame(video, item.timestamp, path, args.width)
        except ExtractionError as exc:  # the very last moment often has no picture
            print(f"no picture at {format_human_timestamp(item.timestamp)}: {exc}", file=sys.stderr)
            return None
        return path

    kept, last, same = [], None, 0
    for item in found:
        path = shoot(item, "frame")
        if path is None:
            continue
        mark = image_signature(path)
        if last and not args.keep_duplicates and signatures_are_duplicates(mark, last, hash_distance=4, pixel_difference=2.0):
            path.unlink()
            same += 1
            continue
        last = mark
        kept.append((item.timestamp, item.reason, path))
    final = evenly(kept, room)
    for row in kept:
        if row not in final:
            row[2].unlink()
    final += [(t, "asked", path) for t in asked if (path := shoot(FrameCandidate(t, "asked"), "asked"))]
    if not final:
        raise ExtractionError("No pictures came out. Try other times, or --detail balanced.")

    print(f"Video: {video}")
    print(f"Length: {format_human_timestamp(duration)}. Looked at: {format_human_timestamp(args.start)} to {format_human_timestamp(end)}")
    print(f"Pictures: {len(final)} ({same} look-alikes dropped, {len(args.at) - len(asked)} asked times left out)")
    if not args.focused and duration > 600 and args.detail in ("quick", "balanced"):
        print("NOTE: over 10 minutes, so pictures are far apart. Use --start and --end for the part that matters.")
    if len(final) > 250:
        print("NOTE: this many pictures costs many tokens to read.")
    print(f"Folder: {shots}")
    for time, reason, path in sorted(final):
        print(f"{format_human_timestamp(time)}  {reason}  {path.name}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ExtractionError as exc:
        print(f"error: {exc}", file=sys.stderr)
        raise SystemExit(2)

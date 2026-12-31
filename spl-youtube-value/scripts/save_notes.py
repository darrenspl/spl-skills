#!/usr/bin/env python3
"""Copy finished notes from the work folder to the video's own folder.

Usage: python3 save_notes.py WORK_DIR VIDEO_DIR

WORK_DIR/transcript.md, when there is one, goes to ~/.local/share/spl-youtube-value/VIDEO_ID/
instead, with the pictures in WORK_DIR/stills. They are someone else's work, so they never sit in a
folder that goes in git.

With no WORK_DIR/video_data.json (not a YouTube video) the transcript goes beside the notes.
An older file that differs is first kept as a dated copy.
"""

import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

NAMES = ("notes.md", "implementation-guide.md")
KEEP = Path.home() / ".local" / "share" / "spl-youtube-value"


def save(work: Path, dest: Path) -> None:
    missing = [n for n in NAMES if not (work / n).is_file() or not (work / n).stat().st_size]
    if missing:
        sys.exit(f"Nothing saved. Missing or empty in {work}: {', '.join(missing)}")
    sources = {dest / n: work / n for n in NAMES}
    if (work / "chapters.txt").is_file():
        sources[dest / "chapters.txt"] = work / "chapters.txt"
    kept = dest
    if (work / "video_data.json").is_file():
        video_id = json.loads((work / "video_data.json").read_text(encoding="utf-8"))["video_id"]
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
            sys.exit(f"Nothing saved. Bad video_id in {work / 'video_data.json'}: {video_id!r}")
        kept = KEEP / video_id
    if (work / "transcript.md").is_file():
        sources[kept / "transcript.md"] = work / "transcript.md"
    else:
        print("No transcript.md in the work folder, so none is kept.")
    sources.update({kept / "stills" / s.name: s for s in sorted((work / "stills").glob("*.jpg"))})
    # ponytail: no lock. Two saves of one video at the same moment keep the last one;
    # the other is still in its own work folder. Add a lock if that ever happens.
    ready = {target: source.read_bytes() for target, source in sources.items()}  # read all before changing any
    stamp = datetime.now().strftime("%Y-%m-%d-%H%M%S-%f")
    for target, new in ready.items():
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            old = target.read_bytes()
            if old == new:
                continue
            backup = target.with_suffix(f".{stamp}{target.suffix}")
            with open(backup, "xb") as f:  # "x" never writes over an older copy
                f.write(old)
            print(f"Kept the old {target.name} as {backup}")
        part = target.with_name(f".{target.name}.{stamp}.part")
        with open(part, "xb") as f:
            f.write(new)
        os.replace(part, target)
        print(f"Saved {target}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    save(Path(sys.argv[1]).expanduser(), Path(sys.argv[2]).expanduser())

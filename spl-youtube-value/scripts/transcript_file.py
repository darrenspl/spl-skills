#!/usr/bin/env python3
"""Turn a transcript somebody already has into the transcript.md the other scripts read.

Usage: python3 transcript_file.py FILE WORK_DIR

FILE is .srt, .vtt, a .json from extract_video.py or fetch_transcript.py, or text. Text is copied as it is.
"""

import html
import json
import re
import sys
from pathlib import Path

from fetch_transcript import _parse_vtt, format_timestamp


def cues(raw: str) -> list:
    """Every cue as it is, also words said twice."""
    found = []
    for block in re.split(r"\n\s*\n", raw.replace("\r\n", "\n")):
        time = re.search(r"(?:(\d+):)?(\d+):(\d+)[.,]\d+\s*-->.*", block)
        if time:
            words = html.unescape(re.sub(r"<[^>]+>", "", block[time.end():]))
            if words.strip():
                found.append({"start": int(time[1] or 0) * 3600 + int(time[2]) * 60 + int(time[3]),
                              "text": " ".join(words.split())})
    return found


def convert(source: Path) -> str:
    raw = source.read_text(encoding="utf-8-sig")
    kind = source.suffix.lower()
    if kind not in (".srt", ".vtt", ".json"):
        return raw
    if kind == ".json":
        data = json.loads(raw)
        lines = (data.get("transcript") or data).get("segments")
    else:  # captions a machine made for YouTube say each line two or three times
        lines = _parse_vtt(raw) if "\nKind: captions" in raw and "<c>" in raw else cues(raw)
    if not lines:
        sys.exit(f"No words found in {source}")
    body = "\n\n".join(f"[{format_timestamp(line['start'])}] {line['text']}" for line in lines)
    return f"# {source.stem}\n\nCaptions: from a file, so names may be wrong\n\n{body}\n"


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    text = convert(Path(sys.argv[1]).expanduser())
    target = Path(sys.argv[2]).expanduser() / "transcript.md"
    target.parent.mkdir(parents=True, exist_ok=True)
    with open(target, "x", encoding="utf-8") as f:  # "x" never writes over a transcript that is there
        f.write(text)
    print(f"Wrote {target}, {len(text.split())} words")

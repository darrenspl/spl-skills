#!/usr/bin/env python3
"""Validate a video learning pack."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any


LEARNING_FILES = {
    # 1 is the older pack layout. Those packs stay valid.
    1: ("summary.md", "notes.md", "chapters.txt", "implementation-plan.md"),
    2: ("notes.md", "implementation-guide.md", "chapters.txt"),
}
COMPONENT_FILES = {
    "transcript": ("transcript.md", "transcript.txt", "transcript.srt", "transcript.vtt", "transcript.json"),
    "screenshots": ("screenshots/index.md", "screenshots/contact-sheet.jpg"),  # and at least one picture
    "storyboard": ("storyboard.md",),
}
CHAPTER_RE = re.compile(r"^(\d{2}):(\d{2}):(\d{2})\s+\S.*$")


class ValidationError(RuntimeError):
    """A failed learning-pack invariant."""


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def read_json(path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValidationError(f"Could not read JSON: {path}") from exc
    if not isinstance(payload, dict):
        raise ValidationError(f"Expected a JSON object: {path}")
    return payload


def require_nonempty(path: Path) -> None:
    if not path.is_file() or path.stat().st_size == 0:
        raise ValidationError(f"Missing or empty file: {path}")


def chapter_seconds(line: str) -> int:
    match = CHAPTER_RE.fullmatch(line)
    if not match:
        raise ValidationError(f"Invalid chapter line: {line!r}")
    hours, minutes, seconds = (int(value) for value in match.groups())
    if minutes >= 60 or seconds >= 60:
        raise ValidationError(f"Invalid chapter timestamp: {line!r}")
    return hours * 3600 + minutes * 60 + seconds


def validate(folder: Path, learning: dict[str, Any] | None = None) -> dict[str, int]:
    manifest = read_json(folder / "manifest.json")
    if learning is None:
        learning = read_json(folder / "learning-manifest.json")

    source = manifest.get("source", {})
    source_name = source.get("name")
    if not isinstance(source_name, str):
        raise ValidationError("manifest.json has no source name.")
    source_path = folder / source_name
    require_nonempty(source_path)
    if source_path.stat().st_size != source.get("size_bytes"):
        raise ValidationError("Source size does not match manifest.json.")
    if sha256_file(source_path) != source.get("sha256"):
        raise ValidationError("Source SHA-256 does not match manifest.json.")

    components = manifest.get("components", {})
    for name in ("transcript", "screenshots", "storyboard"):
        component = components.get(name, {})
        if component.get("status") != "complete":
            raise ValidationError(f"Extraction component is not complete: {name}")
        files = component.get("files") or ()
        wanted = COMPONENT_FILES[name]
        if not set(wanted) <= set(files) or len(files) <= len(wanted) - (name != "screenshots"):
            raise ValidationError(f"Extraction component misses files: {name}")
        for relative in files:
            require_nonempty(folder / relative)

    required = LEARNING_FILES.get(learning.get("schema_version"))
    if required is None:
        raise ValidationError("Unsupported learning-manifest schema.")
    for relative in required:
        require_nonempty(folder / relative)
    if learning.get("purpose") != "third-party-learning-pack":
        raise ValidationError("Unexpected learning-manifest purpose.")
    if learning.get("implementation_status") != "planned-not-executed":
        raise ValidationError("Implementation status must remain planned-not-executed.")
    if learning.get("source_sha256") != source.get("sha256"):
        raise ValidationError("Learning manifest source hash does not match extraction.")

    transcript_path = folder / "transcript.json"
    require_nonempty(transcript_path)
    if learning.get("transcript_sha256") != sha256_file(transcript_path):
        raise ValidationError("Learning manifest transcript hash does not match transcript.")
    if tuple(learning.get("files", ())) != required:
        raise ValidationError("Learning manifest file inventory is incomplete or out of order.")

    chapters = [
        line.strip()
        for line in (folder / "chapters.txt").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if not chapters:
        raise ValidationError("chapters.txt has no markers.")
    times = [chapter_seconds(line) for line in chapters]
    if times[0] != 0:
        raise ValidationError("The first chapter must begin at 00:00:00.")
    if times != sorted(set(times)):
        raise ValidationError("Chapter timestamps must be unique and strictly ascending.")
    try:
        duration = float(source["media"]["duration_seconds"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValidationError("manifest.json has no source duration.") from exc
    if times[-1] > duration:
        raise ValidationError("A chapter timestamp exceeds the source duration.")

    return {
        "components": 3,
        "learning_files": len(required),
        "chapters": len(chapters),
    }


def write_manifest(folder: Path, repo: str) -> None:
    """Tie the written files to this exact video and transcript, once they pass."""
    learning = {
        "schema_version": 2,
        "purpose": "third-party-learning-pack",
        "source_sha256": read_json(folder / "manifest.json").get("source", {}).get("sha256"),
        "transcript_sha256": sha256_file(folder / "transcript.json"),
        "target_repository": repo,
        "implementation_status": "planned-not-executed",
        "files": list(LEARNING_FILES[2]),
    }
    validate(folder, learning)  # a pack that fails keeps the manifest it had
    target = folder / "learning-manifest.json"
    if target.exists():
        old = target.read_bytes()
        kept = folder / ".previous" / sha256_file(target)[:12] / "learning"
        kept.mkdir(parents=True, exist_ok=True)
        (kept / target.name).write_bytes(old)
    target.write_text(json.dumps(learning, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="lesson folder containing the learning pack")
    parser.add_argument("--write", metavar="REPO", help="write learning-manifest.json first; REPO is where the ideas go, or none")
    args = parser.parse_args()
    try:
        folder = args.folder.expanduser().resolve(strict=True)
        if not folder.is_dir():
            raise ValidationError(f"Not a directory: {folder}")
        if args.write:
            write_manifest(folder, args.write)
        result = validate(folder)
    except (OSError, ValidationError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(
        "Learning pack valid: "
        f"components={result['components']}, files={result['learning_files']}, "
        f"chapters={result['chapters']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

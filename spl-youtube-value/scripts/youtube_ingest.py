#!/usr/bin/env python3
"""Resumably ingest YouTube media and sidecars into one folder per video."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import uuid
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse


VIDEO_EXTENSIONS = frozenset({".avi", ".m4v", ".mkv", ".mov", ".mp4", ".webm"})


class IngestError(RuntimeError):
    """An expected, user-actionable ingestion failure."""


def atomic_write_json(path: Path, payload: dict[str, object]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp-{uuid.uuid4().hex}")
    temporary.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    os.replace(temporary, path)


def validate_url(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise argparse.ArgumentTypeError("expected an http(s) YouTube URL")
    return value


NEWEST = ["uv", "tool", "run", "--refresh-package", "yt-dlp", "--from", "yt-dlp[default]", "yt-dlp"]


def yt_dlp(base: list[str] | None = None) -> list[str]:
    """yt-dlp, told to use node when that is what this machine has. By itself it looks only for deno,
    and with no JavaScript runtime YouTube refuses many videos (HTTP 403)."""
    command = base or ["yt-dlp"]
    if shutil.which(command[0]) and shutil.which("node") and not shutil.which("deno"):
        options = subprocess.run([*command, "--help"], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if "--js-runtimes" in options.stdout:  # an older yt-dlp does not know it, and would stop
            return [*command, "--js-runtimes", "node"]
    return command


def yt_dlp_tries() -> Iterator[list[str]]:
    """First the yt-dlp of this machine. When that fails: the newest one, which uv keeps apart from it.
    YouTube changes often, and a yt-dlp a few weeks old then stops working for some videos."""
    if shutil.which("yt-dlp"):
        yield yt_dlp()
    if shutil.which("uv"):
        print("Trying the newest yt-dlp.", file=sys.stderr)
        yield yt_dlp(NEWEST)


def build_command(args: argparse.Namespace, output_root: Path, program: list[str]) -> list[str]:
    template = str(
        output_root
        / "%(uploader_id,channel_id,uploader)s"
        / "%(title)s [%(id)s]"
        / "%(title)s [%(id)s].%(ext)s"
    )
    command = [
        *program,
        "--ignore-errors",
        "--continue",
        "--no-overwrites",
        "--write-info-json",
        "--write-description",
        "--write-thumbnail",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        args.sub_languages,
        "--convert-subs",
        "vtt",
        "--merge-output-format",
        "mp4",
        "--download-archive",
        str(output_root / ".download-archive.txt"),
        "--output",
        template,
    ]
    if args.metadata_only:
        command.append("--skip-download")
    else:
        command.extend(("--format", args.format))
    if args.single:
        command.append("--no-playlist")
    if args.limit:
        command.extend(("--playlist-end", str(args.limit)))
    if args.cookies_from_browser:
        command.extend(("--cookies-from-browser", args.cookies_from_browser))
    command.append(args.url)
    return command


def inventory(output_root: Path) -> dict[str, int]:
    files = [path for path in output_root.rglob("*") if path.is_file()]
    return {
        "video_files": sum(path.suffix.lower() in VIDEO_EXTENSIONS for path in files),
        "subtitle_files": sum(path.suffix.lower() in {".srt", ".vtt"} for path in files),
        "metadata_files": sum(path.name.endswith(".info.json") for path in files),
        "thumbnail_files": sum(
            path.suffix.lower() in {".avif", ".jpg", ".jpeg", ".png", ".webp"}
            for path in files
        ),
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Ingest one YouTube video, playlist, or channel into local lesson folders."
    )
    parser.add_argument("url", type=validate_url)
    parser.add_argument(
        "--output-root",
        type=Path,
        default=Path("youtube-ingest"),
        help="destination root (default: ./youtube-ingest)",
    )
    parser.add_argument(
        "--format",
        default="bestvideo*+bestaudio/best",
        help="yt-dlp format selector",
    )
    parser.add_argument(
        "--sub-languages",
        default="en.*,en",
        help="yt-dlp subtitle language selector",
    )
    parser.add_argument("--single", action="store_true", help="do not expand playlists")
    parser.add_argument("--limit", type=int, help="maximum playlist/channel items")
    parser.add_argument(
        "--cookies-from-browser",
        help="browser name passed to yt-dlp when authorized content requires it",
    )
    parser.add_argument(
        "--metadata-only",
        action="store_true",
        help="write metadata, thumbnails, and available subtitles without video media",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="print the argument vector without running it"
    )
    return parser


def execute(args: argparse.Namespace) -> int:
    if args.limit is not None and args.limit <= 0:
        raise IngestError("--limit must be positive.")
    if not (shutil.which("yt-dlp") or shutil.which("uv") or args.dry_run):
        raise IngestError("Neither 'yt-dlp' nor 'uv' was found on PATH.")

    output_root = args.output_root.expanduser().resolve()
    output_root.mkdir(parents=True, exist_ok=True)
    if args.dry_run:
        print(json.dumps(build_command(args, output_root, next(yt_dlp_tries(), ["yt-dlp"])), ensure_ascii=False))
        return 0

    errors = []
    for program in yt_dlp_tries():
        result = subprocess.run(
            build_command(args, output_root, program),
            check=False,
            text=True,
            encoding="utf-8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        if result.returncode == 0:
            break
        errors += [line.strip() for line in result.stderr.splitlines() if line.startswith("ERROR")] or [result.stderr[-500:]]
    counts = inventory(output_root)
    manifest: dict[str, object] = {
        "schema_version": 1,
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source_url": args.url,
        "output_root": str(output_root),
        "metadata_only": args.metadata_only,
        "single": args.single,
        "limit": args.limit,
        "sub_languages": args.sub_languages,
        "inventory": counts,
        "yt_dlp_exit_code": result.returncode,
    }
    atomic_write_json(output_root / ".spl-youtube-ingest.json", manifest)

    required_key = "metadata_files" if args.metadata_only else "video_files"
    if result.returncode != 0 and counts[required_key] == 0:
        raise IngestError("yt-dlp failed without producing usable output:\n" + "\n".join(errors)[-2000:])
    if result.returncode != 0:  # the counts below hold older videos too
        print("NOTE: some of what you asked for failed:\n" + "\n".join(errors)[-2000:], file=sys.stderr)
    print(
        "Ingested inventory: "
        f"videos={counts['video_files']}, metadata={counts['metadata_files']}, "
        f"subtitles={counts['subtitle_files']}, thumbnails={counts['thumbnail_files']}"
    )
    print(f"Output: {output_root}")
    return 0


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        return execute(args)
    except IngestError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("error: interrupted", file=sys.stderr)
        return 130


if __name__ == "__main__":
    raise SystemExit(main())

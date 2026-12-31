#!/usr/bin/env python3
"""
YouTube Transcript & Metadata Fetcher
======================================
Extracts transcript and metadata from a YouTube video using multiple
fallback strategies. Designed for cloud/container environments where
direct YouTube API access may be restricted.

Usage:
    python fetch_transcript.py [--output <path>] -- <youtube_url_or_id>
    (the -- lets a raw ID start with a dash)

Output:
    JSON file with video metadata, chapters, heatmap, description links, and transcript text.
    transcript.md beside it: the transcript with a time on every line.
"""

import argparse
import html
import importlib.util
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from youtube_ingest import yt_dlp


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def extract_video_id(url_or_id: str) -> str:
    """Extract YouTube video ID from any YouTube video link or a raw ID."""
    text = url_or_id.strip()
    if re.fullmatch(r'[A-Za-z0-9_-]{11}', text):
        return text

    url = urlparse(text if '://' in text else f'https://{text}')
    host = (url.hostname or '').removeprefix('www.')
    parts = url.path.strip('/').split('/')
    found = ''
    if host == 'youtu.be':
        found = parts[0]
    elif re.fullmatch(r'(.+\.)?youtube(-nocookie)?\.com', host):
        if len(parts) > 1 and parts[0] in ('live', 'shorts', 'embed', 'v'):
            found = parts[1]
        else:
            found = parse_qs(url.query).get('v', [''])[0]

    # A stray mark pasted after the ID is fine, a longer ID is not
    match = re.match(r'[A-Za-z0-9_-]{11}(?![A-Za-z0-9_-])', found)
    if match and match.group() not in ('videoseries', 'live_stream'):  # playlist and channel players
        return match.group()
    raise ValueError(f"Not a YouTube video link or ID: {url_or_id!r}")


def missing_tools() -> list:
    """The tools this script needs that are not on this machine."""
    missing = [] if importlib.util.find_spec("youtube_transcript_api") else ["youtube-transcript-api"]
    return missing if shutil.which("yt-dlp") else [*missing, "yt-dlp"]


def format_timestamp(seconds: float) -> str:
    """Convert seconds to HH:MM:SS or MM:SS format."""
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def parse_description_links(description: str) -> list:
    """
    Extract all URLs from a description string.
    Returns [{"url": str, "context": str}] where context is surrounding text.
    """
    if not description:
        return []

    url_pattern = re.compile(
        r'(https?://[^\s\)\]\>\"\'\,]+)',
        re.IGNORECASE
    )
    results = []
    seen_urls = set()

    for match in url_pattern.finditer(description):
        url = match.group(1).rstrip('.,;:!?')
        if url in seen_urls:
            continue
        seen_urls.add(url)

        # Grab surrounding context (~80 chars on each side)
        start = max(0, match.start() - 80)
        end = min(len(description), match.end() + 80)
        context = description[start:end].replace('\n', ' ').strip()
        results.append({"url": url, "context": context})

    return results


def build_chapter_segments(snippets: list, chapters: list) -> list:
    """
    Group transcript snippets into short timed segments, each with its chapter title.
    A new segment starts at each chapter and every 30 seconds, so there is a time
    at least once a minute. Every snippet lands in exactly one segment.
    """
    segments = []
    for s in snippets:
        if isinstance(s, dict):
            t = s.get("start", 0)
            text = s.get("text", "")
        else:
            t = s.start
            text = s.text
        text = " ".join(text.split())
        if not text:
            continue

        # YouTube chapters have only a start: each one runs until the next begins
        chapter = None
        for c in chapters:
            if c["start_time"] <= t:
                chapter = c["title"]

        if not segments or chapter != segments[-1]["chapter"] or t - segments[-1]["start"] >= 30:
            segments.append({"start": t, "text": text, "chapter": chapter})
        else:
            segments[-1]["text"] += " " + text

    return segments


def transcript_markdown(data: dict) -> str:
    """The transcript as text a person or a helper can search, with a time on every line."""
    meta = data["metadata"]
    said = data["transcript"]
    made = "made by machine, so names may be wrong" if said["is_auto_generated"] else "uploaded, not made by YouTube"
    lines = [f"# {meta['title']}", "", data["url"], f"Channel: {meta['channel']}",
             f"Captions: {made} ({said['language']})", ""]
    chapter = None
    for seg in said["segments"]:
        if seg["chapter"] != chapter:
            chapter = seg["chapter"]
            lines += [f"## {chapter}", ""]
        lines += [f"[{format_timestamp(seg['start'])}] {seg['text']}", ""]
    return "\n".join(lines)


def best_track(tracks: list, spoken: str | None) -> int | None:
    """
    Which of these (language code, made by machine) caption tracks to use, by its place in the list.
    English first, then the spoken language, then any other that a machine heard (a dubbed video has
    many), and in each of them uploaded before machine-made.
    """
    def base(code):
        return code.split("-")[0]

    heard = {base(code) for code, machine in tracks if machine}
    return min(range(len(tracks)), default=None, key=lambda i: (
        base(tracks[i][0]) != "en", base(tracks[i][0]) != base(spoken or ""),
        base(tracks[i][0]) not in heard, tracks[i][1]))


# ---------------------------------------------------------------------------
# Strategy 1 — youtube-transcript-api
# ---------------------------------------------------------------------------

def try_youtube_transcript_api(video_id: str, chapters: list, spoken: str | None) -> dict | None:
    """
    Strategy 1: Use youtube-transcript-api library.
    Works well in non-cloud environments. Often blocked on cloud IPs.
    """
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        ytt_api = YouTubeTranscriptApi()

        tracks = list(ytt_api.list(video_id))
        best = best_track([(t.language_code, t.is_generated) for t in tracks], spoken)
        if best is None:
            return None
        transcript = tracks[best].fetch()

        snippets = transcript.snippets
        full_text = ' '.join([s.text for s in snippets])
        segments = build_chapter_segments(snippets, chapters)

        return {
            "method": "youtube-transcript-api",
            "full_text": full_text.strip(),
            "segments": segments,
            "language": transcript.language_code,
            "is_auto_generated": transcript.is_generated
        }

    except ImportError:
        print("[INFO] youtube-transcript-api not installed", file=sys.stderr)
        return None
    except Exception as e:
        print(f"[INFO] youtube-transcript-api failed: {e}", file=sys.stderr)
        return None


# ---------------------------------------------------------------------------
# Strategy 2 — yt-dlp subtitles
# ---------------------------------------------------------------------------

def _parse_vtt(raw: str) -> list:
    """
    Parse a VTT/SRT file into a list of {"start": float, "text": str} dicts.
    Uses timestamp-aware deduplication (Fabric-style) to filter VTT artifacts
    while preserving legitimate repeated phrases (e.g. song choruses).
    """
    lines = raw.split('\n')
    results = []
    seen_segments: dict[str, float] = {}  # text -> last timestamp it appeared
    current_start = 0.0

    def parse_timestamp(ts: str) -> float:
        """Convert HH:MM:SS.mmm or MM:SS.mmm to float seconds."""
        ts = ts.strip()
        parts = ts.replace(',', '.').split(':')
        try:
            if len(parts) == 3:
                return float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
            elif len(parts) == 2:
                return float(parts[0]) * 60 + float(parts[1])
        except ValueError:
            pass
        return 0.0

    for number, line in enumerate(lines):
        line = line.strip()

        if not line:
            continue
        if line.startswith('WEBVTT') or line.startswith('Kind:') or line.startswith('Language:'):
            continue
        # A number right above a time is a cue's own number. Any other was said, such as a year
        if line.isdigit() and '-->' in ''.join(lines[number + 1:number + 2]):
            continue

        # Timestamp line: 00:00:00.000 --> 00:00:05.000
        if '-->' in line:
            parts = line.split('-->')
            current_start = parse_timestamp(parts[0])
            continue

        # Remove VTT formatting tags and bracketed content
        clean = re.sub(r'<[^>]+>', '', line)
        clean = html.unescape(re.sub(r'\[.*?\]', '', clean)).strip()
        if not clean:
            continue

        # Timestamp-aware deduplication (10-second gap threshold)
        last_seen = seen_segments.get(clean)
        if last_seen is not None and (current_start - last_seen) < 10:
            continue  # Skip VTT artifact duplicate

        seen_segments[clean] = current_start
        results.append({"start": current_start, "text": clean})

    return results


def caption_tracks(data: dict) -> list:
    """The (yt-dlp code, made by machine) caption tracks in yt-dlp's video data, without translations."""
    machine = list(data.get("automatic_captions") or {})
    # yt-dlp lists every language YouTube can translate to, and marks what was heard with -orig
    heard = [c for c in machine if c.endswith("-orig")]
    uploaded = [c for c in data.get("subtitles") or {} if c != "live_chat"]
    if not heard and not uploaded:  # nothing is marked: any other than the spoken language is a translation
        spoken = (data.get("language") or "").split("-")[0]
        heard = [c for c in machine if spoken in ("", c.split("-")[0])]
    return [(c, False) for c in uploaded] + [(c, True) for c in heard]


def try_yt_dlp_subtitles(video_id: str, chapters: list, spoken: str | None, tracks: list | None) -> dict | None:
    """
    Strategy 2: Use yt-dlp to download the best one of the caption tracks it listed.
    One track is one request, since YouTube soon refuses more.
    """
    if tracks is None:  # the first try to list them failed
        again = fetch_enriched_metadata(video_id)
        spoken, tracks = again["metadata"]["language"], again["caption_tracks"] or []
    best = best_track(tracks, spoken)
    if best is None:
        print("[INFO] yt-dlp: no captions listed", file=sys.stderr)
        return None
    code, is_auto = tracks[best]
    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            url = f"https://www.youtube.com/watch?v={video_id}"
            subtitle_path = os.path.join(tmpdir, "subs")

            cmd = [
                *yt_dlp(),
                "--write-auto-sub" if is_auto else "--write-sub",
                "--sub-lang", code,
                "--skip-download",
                "--sub-format", "vtt",
                "-o", subtitle_path,
                url
            ]
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)

            # Find the subtitle file
            sub_file = None
            for f in os.listdir(tmpdir):
                if f.endswith('.vtt') or f.endswith('.srt'):
                    sub_file = os.path.join(tmpdir, f)
                    break

            if sub_file is None:
                print("[INFO] yt-dlp: no subtitle file found", file=sys.stderr)
                return None

            with open(sub_file, 'r', encoding='utf-8') as fh:
                raw = fh.read()

            parsed = _parse_vtt(raw)
            if not parsed:
                return None

            full_text = ' '.join(p["text"] for p in parsed)
            segments = build_chapter_segments(parsed, chapters)

            return {
                "method": "yt-dlp-subtitles",
                "full_text": full_text,
                "segments": segments,
                # yt-dlp adds -orig, or an 11 character track ID, to some codes
                "language": re.sub(r"-(orig|[\w-]{11})$", "", code),
                "is_auto_generated": is_auto
            }

    except FileNotFoundError:
        print("[INFO] yt-dlp not found", file=sys.stderr)
        return None
    except subprocess.TimeoutExpired:
        print("[INFO] yt-dlp timed out", file=sys.stderr)
        return None
    except Exception as e:
        print(f"[INFO] yt-dlp subtitles failed: {e}", file=sys.stderr)
        return None


# ---------------------------------------------------------------------------
# Enriched metadata via --dump-json
# ---------------------------------------------------------------------------

def fetch_enriched_metadata(video_id: str) -> dict:
    """
    Fetch ALL video metadata in a single yt-dlp --dump-json call.
    Returns a dict with: metadata, chapters, heatmap, description_links, caption_tracks.
    Falls back to empty/unknown values on failure.
    """
    empty = {
        "metadata": {
            "title": "Unknown",
            "channel": "Unknown",
            "duration": "Unknown",
            "language": None,
            "description": "",
            "tags": [],
            "category": "Unknown",
            "upload_date": "Unknown",
            "view_count": 0,
            "like_count": 0
        },
        "chapters": [],
        "heatmap": [],
        "description_links": [],
        "caption_tracks": None
    }

    try:
        url = f"https://www.youtube.com/watch?v={video_id}"
        cmd = [
            *yt_dlp(),
            "--skip-download",
            "--dump-json",
            url
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)

        if result.returncode != 0 or not result.stdout.strip():
            print(f"[INFO] yt-dlp --dump-json failed (rc={result.returncode})", file=sys.stderr)
            return empty

        data = json.loads(result.stdout)

        # --- Metadata ---
        duration_secs = data.get("duration", 0) or 0
        metadata = {
            "title": data.get("title", "Unknown") or "Unknown",
            "channel": data.get("channel") or data.get("uploader") or "Unknown",
            "duration": format_timestamp(float(duration_secs)),
            "language": data.get("language"),
            "description": data.get("description", "") or "",
            "tags": data.get("tags") or [],
            "category": (data.get("categories") or ["Unknown"])[0],
            "upload_date": data.get("upload_date", "Unknown") or "Unknown",
            "view_count": data.get("view_count") or 0,
            "like_count": data.get("like_count") or 0
        }

        # --- Chapters ---
        raw_chapters = data.get("chapters") or []
        chapters = []
        for i, ch in enumerate(raw_chapters):
            start = float(ch.get("start_time", 0))
            # end_time may be present; otherwise use next chapter's start or duration
            if "end_time" in ch and ch["end_time"] is not None:
                end = float(ch["end_time"])
            elif i + 1 < len(raw_chapters):
                end = float(raw_chapters[i + 1].get("start_time", duration_secs))
            else:
                end = float(duration_secs)
            chapters.append({
                "title": ch.get("title", f"Chapter {i + 1}"),
                "start_time": start,
                "end_time": end
            })

        # --- Heatmap ---
        raw_heatmap = data.get("heatmap") or []
        heatmap = []
        for point in raw_heatmap:
            heatmap.append({
                "start_time": float(point.get("start_time", 0)),
                "end_time": float(point.get("end_time", 0)),
                "value": float(point.get("value", 0))
            })

        # --- Description links ---
        description_links = parse_description_links(metadata["description"])

        return {
            "metadata": metadata,
            "chapters": chapters,
            "heatmap": heatmap,
            "description_links": description_links,
            "caption_tracks": caption_tracks(data)
        }

    except json.JSONDecodeError as e:
        print(f"[INFO] Failed to parse yt-dlp JSON output: {e}", file=sys.stderr)
        return empty
    except Exception as e:
        print(f"[INFO] fetch_enriched_metadata failed: {e}", file=sys.stderr)
        return empty


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Fetch YouTube video transcript and metadata")
    parser.add_argument("url", help="YouTube URL or video ID")
    parser.add_argument("--output", "-o", default="video_data.json",
                        help="Output JSON path (default: video_data.json in CWD)")
    args = parser.parse_args()

    # Move the last result aside first, so a run that fails cannot leave it behind as a good one
    output_path = Path(args.output)
    transcript_path = output_path.with_name("transcript.md")
    if output_path == transcript_path:
        sys.exit("[ERROR] --output is the JSON file, so it cannot be named transcript.md")
    for path in (output_path, transcript_path):
        if path.is_file():
            path.replace(path.with_name(path.name + ".old"))

    try:
        video_id = extract_video_id(args.url)
    except ValueError as e:
        sys.exit(f"[ERROR] {e}")
    missing = missing_tools()
    if missing:
        sys.exit(f"[ERROR] Missing tool: {', '.join(missing)}. Nothing was fetched.")
    print(f"[INFO] Video ID: {video_id}", file=sys.stderr)

    # --- Fetch enriched metadata (single yt-dlp call) ---
    print("[INFO] Fetching metadata via --dump-json...", file=sys.stderr)
    enriched = fetch_enriched_metadata(video_id)
    metadata = enriched["metadata"]
    chapters = enriched["chapters"]
    heatmap = enriched["heatmap"]
    description_links = enriched["description_links"]

    print(f"[INFO] Title: {metadata.get('title', 'Unknown')}", file=sys.stderr)
    if chapters:
        print(f"[INFO] Chapters found: {len(chapters)}", file=sys.stderr)

    # --- Try transcript extraction strategies in order ---
    transcript = None
    strategies = [
        ("youtube-transcript-api", lambda vid: try_youtube_transcript_api(vid, chapters, metadata["language"])),
        ("yt-dlp subtitles",       lambda vid: try_yt_dlp_subtitles(
            vid, chapters, metadata["language"], enriched["caption_tracks"])),
    ]

    for name, strategy in strategies:
        print(f"[INFO] Trying {name}...", file=sys.stderr)
        transcript = strategy(video_id)
        if transcript and transcript.get("full_text"):
            print(f"[INFO] Success with {name}!", file=sys.stderr)
            break

    # --- Word count ---
    word_count = 0
    if transcript and transcript.get("full_text"):
        word_count = len(transcript["full_text"].split())

    # --- Build output using new schema ---
    output = {
        "video_id": video_id,
        "data_mark": secrets.token_hex(8),  # the video cannot know it, so it cannot fake the end mark
        "url": f"https://www.youtube.com/watch?v={video_id}",
        "metadata": metadata,
        "chapters": chapters,
        "heatmap": heatmap,
        "description_links": description_links,
        "transcript": transcript,
        "extraction_successful": transcript is not None and bool(transcript.get("full_text")),
        "word_count": word_count
    }

    # --- Write output ---
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(output, f, indent=2, ensure_ascii=False)
    if output["extraction_successful"]:
        transcript_path.write_text(transcript_markdown(output), encoding='utf-8')

    print(f"[INFO] Output written to {output_path}", file=sys.stderr)

    # --- Print summary to stdout ---
    if output["extraction_successful"]:
        chapter_count = len(chapters)
        method = transcript["method"]
        print(f"SUCCESS: Extracted {word_count} words via {method} ({chapter_count} chapters)")
    else:
        print("FALLBACK_NEEDED: Transcript extraction failed. User must provide transcript.")

    return 0 if output["extraction_successful"] else 1


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "faster-whisper==1.2.1",
#   "av<17",  # faster-whisper 1.2.1 passes an option that newer ones refuse
#   "pillow>=11,<13",
# ]
# ///
"""Portable local transcript, screenshot, and storyboard extraction."""

from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import math
import os
import re
import shutil
import subprocess
import sys
import textwrap
import time
import uuid
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence


APP_VERSION = "0.2.0"
MANIFEST_SCHEMA_VERSION = 1
VIDEO_EXTENSIONS = frozenset({".avi", ".m4v", ".mkv", ".mov", ".mp4", ".webm"})
DEFAULT_INITIAL_PROMPT = ""
COURSE_TERM_NORMALIZATIONS: tuple[tuple[re.Pattern[str], str], ...] = ()
TRANSCRIPT_FILES = (
    "transcript.md",
    "transcript.txt",
    "transcript.srt",
    "transcript.vtt",
    "transcript.json",
)
STORYBOARD_FILES = ("storyboard.md",)


class ExtractionError(RuntimeError):
    """An expected, user-actionable extraction failure."""


@dataclass(frozen=True)
class MediaInfo:
    duration_seconds: float
    size_bytes: int
    format_name: str
    video_codec: str
    width: int
    height: int
    frame_rate: str
    audio_codec: str
    sample_rate: int
    channels: int


@dataclass(frozen=True)
class FrameCandidate:
    timestamp: float
    reason: str
    scene_score: float | None = None


@dataclass(frozen=True)
class TranscriptSegment:
    id: int
    start: float
    end: float
    text: str
    words: tuple[dict[str, Any], ...]
    avg_logprob: float
    no_speech_prob: float


def utc_now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def compact_error(message: str, *, limit: int = 12) -> str:
    lines = [line.strip() for line in message.splitlines() if line.strip()]
    return "\n".join(lines[-limit:])


def run_command(command: Sequence[str]) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        [str(part) for part in command],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if result.returncode != 0:
        details = compact_error(result.stderr or result.stdout)
        program = Path(str(command[0])).name
        raise ExtractionError(f"{program} exited with status {result.returncode}:\n{details}")
    return result


def require_executable(name: str) -> None:
    if shutil.which(name) is None:
        raise ExtractionError(f"Required executable '{name}' was not found on PATH.")


def package_version(name: str) -> str:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return "not-installed"


def ffmpeg_version() -> str:
    result = run_command(("ffmpeg", "-version"))
    return result.stdout.splitlines()[0].strip()


def probe_media(source: Path) -> MediaInfo:
    result = run_command(
        (
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            (
                "format=duration,size,format_name:"
                "stream=index,codec_type,codec_name,width,height,r_frame_rate,"
                "sample_rate,channels"
            ),
            "-of",
            "json",
            str(source),
        )
    )
    try:
        payload = json.loads(result.stdout)
        streams = payload["streams"]
        video = next(stream for stream in streams if stream.get("codec_type") == "video")
        audio = next(stream for stream in streams if stream.get("codec_type") == "audio")
        media_format = payload["format"]
        duration = float(media_format["duration"])
    except (KeyError, StopIteration, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise ExtractionError("The input must contain readable video and audio streams.") from exc

    if duration <= 0:
        raise ExtractionError("The input reports a non-positive duration.")

    return MediaInfo(
        duration_seconds=duration,
        size_bytes=int(media_format["size"]),
        format_name=str(media_format.get("format_name", "unknown")),
        video_codec=str(video.get("codec_name", "unknown")),
        width=int(video.get("width", 0)),
        height=int(video.get("height", 0)),
        frame_rate=str(video.get("r_frame_rate", "unknown")),
        audio_codec=str(audio.get("codec_name", "unknown")),
        sample_rate=int(audio.get("sample_rate", 0)),
        channels=int(audio.get("channels", 0)),
    )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def source_identity(source: Path, media: MediaInfo) -> dict[str, Any]:
    stat = source.stat()
    return {
        "path": str(source),
        "name": source.name,
        "size_bytes": stat.st_size,
        "mtime_ns": stat.st_mtime_ns,
        "sha256": sha256_file(source),
        "media": asdict(media),
    }


def derive_output_dir(source: Path) -> Path:
    return source.parent


def discover_videos(target: Path) -> list[Path]:
    """Return supported videos below a directory, excluding generated/metadata files."""
    if target.is_file():
        return [target]

    ignored_parts = {".previous", ".work", "__MACOSX"}
    return sorted(
        path
        for path in target.rglob("*")
        if path.is_file()
        and path.suffix.lower() in VIDEO_EXTENSIONS
        and not path.name.startswith("._")
        and not any(part in ignored_parts for part in path.parts)
    )


def validate_batch_layout(videos: Sequence[Path]) -> None:
    """Protect fixed co-located output names from same-folder collisions."""
    by_parent: dict[Path, list[Path]] = {}
    for video in videos:
        by_parent.setdefault(video.parent, []).append(video)
    collisions = {
        parent: paths for parent, paths in by_parent.items() if len(paths) > 1
    }
    if collisions:
        parent, paths = next(iter(collisions.items()))
        names = ", ".join(path.name for path in paths)
        raise ExtractionError(
            "Batch extraction requires one video per folder because outputs are co-located. "
            f"Found multiple videos in {parent}: {names}"
        )


def format_vtt_timestamp(seconds: float) -> str:
    milliseconds = max(0, round(seconds * 1000))
    hours, milliseconds = divmod(milliseconds, 3_600_000)
    minutes, milliseconds = divmod(milliseconds, 60_000)
    secs, milliseconds = divmod(milliseconds, 1_000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{milliseconds:03d}"


def format_srt_timestamp(seconds: float) -> str:
    return format_vtt_timestamp(seconds).replace(".", ",")


def format_human_timestamp(seconds: float) -> str:
    total_seconds = max(0, int(seconds))
    hours, remainder = divmod(total_seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}"


def format_filename_timestamp(seconds: float) -> str:
    return format_vtt_timestamp(seconds).replace(":", "-").replace(".", "-")


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp-{uuid.uuid4().hex}")
    temporary.write_text(content, encoding="utf-8")
    os.replace(temporary, path)


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    atomic_write_text(path, json.dumps(payload, indent=2, ensure_ascii=False) + "\n")


def load_manifest(path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ExtractionError(f"Could not read existing manifest: {path}") from exc
    if payload.get("schema_version") != MANIFEST_SCHEMA_VERSION:
        raise ExtractionError("The existing output uses an unsupported manifest schema.")
    return payload


def ensure_manifest(
    output_dir: Path,
    source: dict[str, Any],
    tools: dict[str, str],
) -> dict[str, Any]:
    manifest_path = output_dir / "manifest.json"
    if manifest_path.exists():
        manifest = load_manifest(manifest_path)
        prior_source = manifest.get("source", {})
        if (
            prior_source.get("sha256") != source["sha256"]
            or prior_source.get("size_bytes") != source["size_bytes"]
        ):
            raise ExtractionError(
                "The output directory belongs to a different source file; choose another --output."
            )
        return manifest

    source_path = Path(source["path"])
    if output_dir.exists():
        if output_dir == source_path.parent:
            reserved = (
                *TRANSCRIPT_FILES,
                *STORYBOARD_FILES,
                "screenshots",
                ".work",
                ".previous",
            )
            conflicts = [name for name in reserved if (output_dir / name).exists()]
            if conflicts:
                raise ExtractionError(
                    "The lesson folder contains extractor filenames but no manifest: "
                    + ", ".join(conflicts)
                )
        elif any(output_dir.iterdir()):
            raise ExtractionError(
                "The custom output directory is non-empty but has no extractor manifest; "
                "choose another --output."
            )

    output_dir.mkdir(parents=True, exist_ok=True)
    manifest = {
        "schema_version": MANIFEST_SCHEMA_VERSION,
        "extractor_version": APP_VERSION,
        "created_at": utc_now(),
        "updated_at": utc_now(),
        "source": source,
        "tools": tools,
        "components": {},
    }
    atomic_write_json(manifest_path, manifest)
    return manifest


def component_files_exist(output_dir: Path, component: dict[str, Any]) -> bool:
    files = component.get("files")
    return bool(files) and all((output_dir / relative).is_file() for relative in files)


def backup_component(output_dir: Path, name: str) -> str | None:
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S.%fZ")
    backup_dir = output_dir / ".previous" / stamp / name
    moved = False

    if name == "transcript":
        for relative in TRANSCRIPT_FILES:
            source = output_dir / relative
            if source.exists():
                backup_dir.mkdir(parents=True, exist_ok=True)
                os.replace(source, backup_dir / source.name)
                moved = True
    elif name == "screenshots":
        source = output_dir / "screenshots"
        if source.exists():
            backup_dir.parent.mkdir(parents=True, exist_ok=True)
            os.replace(source, backup_dir)
            moved = True
    elif name == "storyboard":
        source = output_dir / "storyboard.md"
        if source.exists():
            backup_dir.mkdir(parents=True, exist_ok=True)
            os.replace(source, backup_dir / source.name)
            moved = True
    else:
        raise ExtractionError(f"Unknown component: {name}")

    return str(backup_dir.relative_to(output_dir)) if moved else None


def promote_component(work_dir: Path, output_dir: Path, name: str) -> None:
    if name == "transcript":
        for relative in TRANSCRIPT_FILES:
            source = work_dir / relative
            if not source.is_file():
                raise ExtractionError(f"Transcript staging file is missing: {relative}")
            os.replace(source, output_dir / relative)
        return

    if name == "screenshots":
        source = work_dir / "screenshots"
        if not source.is_dir():
            raise ExtractionError("Screenshot staging directory is missing.")
        os.replace(source, output_dir / "screenshots")
        return

    if name == "storyboard":
        source = work_dir / "storyboard.md"
        if not source.is_file():
            raise ExtractionError("Storyboard staging file is missing.")
        os.replace(source, output_dir / "storyboard.md")
        return

    raise ExtractionError(f"Unknown component: {name}")


def run_component(
    *,
    name: str,
    output_dir: Path,
    manifest: dict[str, Any],
    options: dict[str, Any],
    force: bool,
    generator: Callable[[Path], dict[str, Any]],
) -> tuple[dict[str, Any], str]:
    manifest_path = output_dir / "manifest.json"
    existing = manifest.get("components", {}).get(name, {})
    same_options = existing.get("options") == options
    complete = existing.get("status") == "complete" and component_files_exist(
        output_dir, existing
    )

    if complete and same_options and not force:
        print(f"{name.capitalize()} is already complete; skipping.")
        return manifest, "skipped"
    if existing.get("status") == "complete" and not same_options and not force:
        raise ExtractionError(
            f"{name.capitalize()} was created with different options; rerun with --force."
        )

    work_dir = output_dir / ".work" / f"{name}-{uuid.uuid4().hex}"
    work_dir.mkdir(parents=True, exist_ok=False)
    component = {
        "status": "running",
        "options": options,
        "started_at": utc_now(),
        "work_dir": str(work_dir.relative_to(output_dir)),
    }
    manifest.setdefault("components", {})[name] = component
    manifest["updated_at"] = utc_now()
    atomic_write_json(manifest_path, manifest)

    started = time.monotonic()
    try:
        result = generator(work_dir)
        backup = backup_component(output_dir, name)
        promote_component(work_dir, output_dir, name)
        component = {
            **result,
            "status": "complete",
            "options": options,
            "started_at": component["started_at"],
            "completed_at": utc_now(),
            "elapsed_seconds": round(time.monotonic() - started, 3),
        }
        if backup:
            component["previous_output"] = backup
        manifest["components"][name] = component
        manifest["updated_at"] = utc_now()
        atomic_write_json(manifest_path, manifest)
        shutil.rmtree(work_dir)
        work_root = output_dir / ".work"
        if work_root.exists() and not any(work_root.iterdir()):
            work_root.rmdir()
        return manifest, "completed"
    except Exception as exc:
        component["status"] = "failed"
        component["failed_at"] = utc_now()
        component["error"] = compact_error(str(exc), limit=4)
        manifest["components"][name] = component
        manifest["updated_at"] = utc_now()
        atomic_write_json(manifest_path, manifest)
        raise


def normalize_speech(text: str) -> str:
    return " ".join(text.strip().split())


def normalize_course_terms(text: str) -> str:
    for pattern, replacement in COURSE_TERM_NORMALIZATIONS:
        text = pattern.sub(replacement, text)
    return text


def group_segments(
    segments: Sequence[TranscriptSegment],
    *,
    pause_seconds: float = 1.5,
    max_duration: float = 45.0,
    max_words: int = 120,
) -> list[tuple[float, float, str]]:
    if not segments:
        return []

    groups: list[tuple[float, float, str]] = []
    group_start = segments[0].start
    group_end = segments[0].end
    parts = [segments[0].text]
    word_count = len(segments[0].text.split())

    for segment in segments[1:]:
        pause = segment.start - group_end
        proposed_words = word_count + len(segment.text.split())
        proposed_duration = segment.end - group_start
        if (
            pause > pause_seconds
            or proposed_duration > max_duration
            or proposed_words > max_words
        ):
            groups.append((group_start, group_end, " ".join(parts)))
            group_start = segment.start
            parts = [segment.text]
            word_count = len(segment.text.split())
        else:
            parts.append(segment.text)
            word_count = proposed_words
        group_end = segment.end

    groups.append((group_start, group_end, " ".join(parts)))
    return groups


def render_vtt(segments: Sequence[TranscriptSegment]) -> str:
    lines = ["WEBVTT", ""]
    for segment in segments:
        lines.append(str(segment.id))
        lines.append(
            f"{format_vtt_timestamp(segment.start)} --> {format_vtt_timestamp(segment.end)}"
        )
        lines.extend(textwrap.wrap(segment.text, width=84, break_long_words=False) or [""])
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def render_srt(segments: Sequence[TranscriptSegment]) -> str:
    lines: list[str] = []
    for segment in segments:
        lines.extend(
            (
                str(segment.id),
                f"{format_srt_timestamp(segment.start)} --> {format_srt_timestamp(segment.end)}",
                *(textwrap.wrap(segment.text, width=84, break_long_words=False) or [""]),
                "",
            )
        )
    return "\n".join(lines).rstrip() + "\n"


def render_transcript_markdown(
    *,
    lesson_title: str,
    source_name: str,
    duration: float,
    model: str,
    language: str | None,
    groups: Sequence[tuple[float, float, str]],
) -> str:
    lines = [
        f"# {lesson_title}",
        "",
        f"- Source: `{source_name}`",
        f"- Duration: {format_human_timestamp(duration)}",
        f"- Transcription model: `{model}`",
        f"- Language: `{language}`",
        "",
        "## Transcript",
        "",
    ]
    for start, _end, text in groups:
        # check_notes.py reads this same "[time] words" line
        lines.extend((f"[{format_human_timestamp(start)}] {text}", ""))
    return "\n".join(lines).rstrip() + "\n"


def generate_transcript(
    *,
    work_dir: Path,
    source: Path,
    media: MediaInfo,
    model_name: str,
    device: str,
    compute_type: str,
    language: str | None,
    cpu_threads: int,
    initial_prompt: str,
) -> dict[str, Any]:
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise ExtractionError(
            "Python dependencies are missing; run this script through 'uv run'."
        ) from exc

    print(f"Transcribing locally with {model_name} ({device}/{compute_type})...")
    model = WhisperModel(
        model_name,
        device=device,
        compute_type=compute_type,
        cpu_threads=cpu_threads,
    )
    raw_segments, info = model.transcribe(
        str(source),
        beam_size=5,
        language=language,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
        word_timestamps=True,
        condition_on_previous_text=False,
        initial_prompt=initial_prompt or None,
    )

    segments: list[TranscriptSegment] = []
    for raw in raw_segments:
        text = normalize_course_terms(normalize_speech(raw.text))
        if not text:
            continue
        words = tuple(
            {
                "start": round(float(word.start), 3) if word.start is not None else None,
                "end": round(float(word.end), 3) if word.end is not None else None,
                "word": normalize_course_terms(word.word),
                "probability": round(float(word.probability), 6),
            }
            for word in (raw.words or ())
        )
        segments.append(
            TranscriptSegment(
                id=len(segments) + 1,
                start=round(float(raw.start), 3),
                end=round(float(raw.end), 3),
                text=text,
                words=words,
                avg_logprob=round(float(raw.avg_logprob), 6),
                no_speech_prob=round(float(raw.no_speech_prob), 6),
            )
        )

    if not segments:
        raise ExtractionError("Transcription produced no spoken segments.")
    if segments[-1].end > media.duration_seconds + 2:
        raise ExtractionError("The transcript ends beyond the source duration.")

    detected_language = str(getattr(info, "language", language))
    groups = group_segments(segments)
    markdown = render_transcript_markdown(
        lesson_title=source.parent.name,
        source_name=source.name,
        duration=media.duration_seconds,
        model=model_name,
        language=detected_language,
        groups=groups,
    )
    plain_text = "\n\n".join(text for _start, _end, text in groups).rstrip() + "\n"
    transcript_json = {
        "schema_version": 1,
        "source_name": source.name,
        "lesson_title": source.parent.name,
        "duration_seconds": media.duration_seconds,
        "model": model_name,
        "device": device,
        "compute_type": compute_type,
        "language": detected_language,
        "language_probability": round(float(getattr(info, "language_probability", 0)), 6),
        "term_normalizations": [
            {"pattern": pattern.pattern, "replacement": replacement}
            for pattern, replacement in COURSE_TERM_NORMALIZATIONS
        ],
        "segments": [asdict(segment) for segment in segments],
    }

    atomic_write_text(work_dir / "transcript.md", markdown)
    atomic_write_text(work_dir / "transcript.txt", plain_text)
    atomic_write_text(work_dir / "transcript.srt", render_srt(segments))
    atomic_write_text(work_dir / "transcript.vtt", render_vtt(segments))
    atomic_write_json(work_dir / "transcript.json", transcript_json)

    return {
        "files": list(TRANSCRIPT_FILES),
        "segment_count": len(segments),
        "paragraph_count": len(groups),
        "word_count": sum(len(segment.text.split()) for segment in segments),
        "language": detected_language,
        "language_probability": transcript_json["language_probability"],
        "last_segment_end": segments[-1].end,
    }


_PTS_TIME_RE = re.compile(r"pts_time:([-+0-9.eE]+)")
_SCENE_SCORE_RE = re.compile(r"lavfi\.scene_score=([-+0-9.eE]+)")


def parse_scene_metadata(output: str) -> list[FrameCandidate]:
    candidates: list[FrameCandidate] = []
    pending_timestamp: float | None = None
    for line in output.splitlines():
        timestamp_match = _PTS_TIME_RE.search(line)
        if timestamp_match:
            pending_timestamp = float(timestamp_match.group(1))
            continue
        score_match = _SCENE_SCORE_RE.search(line)
        if score_match and pending_timestamp is not None:
            candidates.append(
                FrameCandidate(
                    timestamp=pending_timestamp,
                    reason="scene",
                    scene_score=float(score_match.group(1)),
                )
            )
            pending_timestamp = None
    return candidates


def detect_scene_candidates(
    source: Path, threshold: float, start: float = 0.0, end: float | None = None
) -> list[FrameCandidate]:
    span = ("-ss", f"{start:.3f}") if start else ()
    if end is not None:
        span += ("-to", f"{end:.3f}")
    filter_graph = (
        f"scale=480:-2,select=gt(scene\\,{threshold}),metadata=print:file=-"
    )
    result = run_command(
        (
            "ffmpeg",
            "-hide_banner",
            "-nostdin",
            "-loglevel",
            "error",
            *span,
            "-i",
            str(source),
            "-vf",
            filter_graph,
            "-an",
            "-sn",
            "-f",
            "null",
            "-",
        )
    )
    return [
        FrameCandidate(found.timestamp + start, found.reason, found.scene_score)
        for found in parse_scene_metadata(result.stdout)
    ]


def select_frame_candidates(
    scenes: Iterable[FrameCandidate],
    *,
    duration: float,
    min_gap: float,
    max_gap: float,
) -> list[FrameCandidate]:
    if duration <= 0:
        raise ValueError("duration must be positive")
    start = min(1.0, duration / 4)
    end = max(start, duration - 1.0)

    filtered = sorted(
        (
            scene
            for scene in scenes
            if start + min_gap <= scene.timestamp <= end - min_gap
        ),
        key=lambda scene: scene.timestamp,
    )

    clustered: list[FrameCandidate] = []
    cluster: list[FrameCandidate] = []
    for scene in filtered:
        if cluster and scene.timestamp - cluster[-1].timestamp >= min_gap:
            clustered.append(max(cluster, key=lambda item: item.scene_score or 0))
            cluster = []
        cluster.append(scene)
    if cluster:
        clustered.append(max(cluster, key=lambda item: item.scene_score or 0))

    anchors = [FrameCandidate(start, "boundary"), *clustered]
    if end > start:
        anchors.append(FrameCandidate(end, "boundary"))

    selected: list[FrameCandidate] = [anchors[0]]
    for anchor in anchors[1:]:
        previous = selected[-1]
        gap = anchor.timestamp - previous.timestamp
        if gap > max_gap:
            interval_count = math.ceil(gap / max_gap) - 1
            spacing = gap / (interval_count + 1)
            for index in range(1, interval_count + 1):
                selected.append(
                    FrameCandidate(previous.timestamp + spacing * index, "interval")
                )
        selected.append(anchor)
    return selected


def extract_frame(source: Path, timestamp: float, output: Path, image_width: int) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    # 1998 px is the tallest picture an AI model reads without shrinking it.
    filter_graph = (
        f"scale=w=min({image_width}\\,iw):h=min(1998\\,ih):"
        "force_original_aspect_ratio=decrease:force_divisible_by=2"
    )
    run_command(
        (
            "ffmpeg",
            "-hide_banner",
            "-nostdin",
            "-loglevel",
            "error",
            "-ss",
            f"{timestamp:.3f}",
            "-i",
            str(source),
            "-frames:v",
            "1",
            "-vf",
            filter_graph,
            "-q:v",
            "2",
            "-y",
            str(output),
        )
    )
    if not output.is_file() or output.stat().st_size == 0:
        raise ExtractionError(f"FFmpeg did not create a frame at {timestamp:.3f} seconds.")


def image_signature(path: Path) -> tuple[int, tuple[int, ...]]:
    try:
        from PIL import Image
    except ImportError as exc:
        raise ExtractionError(
            "Python dependencies are missing; run this script through 'uv run'."
        ) from exc

    with Image.open(path) as image:
        grayscale = image.convert("L")
        hash_image = grayscale.resize((9, 8))
        hash_data = getattr(hash_image, "get_flattened_data", hash_image.getdata)
        pixels = list(hash_data())
        difference_hash = 0
        for row in range(8):
            for column in range(8):
                left = pixels[row * 9 + column]
                right = pixels[row * 9 + column + 1]
                difference_hash = (difference_hash << 1) | int(left > right)
        comparison_image = grayscale.resize((64, 36))
        comparison_data = getattr(
            comparison_image, "get_flattened_data", comparison_image.getdata
        )
        comparison = tuple(comparison_data())
    return difference_hash, comparison


def signatures_are_duplicates(
    first: tuple[int, tuple[int, ...]],
    second: tuple[int, tuple[int, ...]],
    *,
    hash_distance: int,
    pixel_difference: float,
) -> bool:
    first_hash, first_pixels = first
    second_hash, second_pixels = second
    distance = (first_hash ^ second_hash).bit_count()
    mean_difference = sum(
        abs(left - right) for left, right in zip(first_pixels, second_pixels, strict=True)
    ) / len(first_pixels)
    return distance <= hash_distance and mean_difference <= pixel_difference


def create_contact_sheet(
    frames: Sequence[dict[str, Any]], screenshots_dir: Path
) -> None:
    try:
        from PIL import Image, ImageDraw, ImageFont, ImageOps
    except ImportError as exc:
        raise ExtractionError("Python dependencies are missing; run 'uv sync' first.") from exc

    if not frames:
        raise ExtractionError("Cannot create a contact sheet without screenshots.")

    columns = min(4, len(frames))
    tile_width, image_height, label_height = 320, 180, 30
    rows = math.ceil(len(frames) / columns)
    canvas = Image.new("RGB", (columns * tile_width, rows * (image_height + label_height)), "#151515")
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default(size=14)

    for index, frame in enumerate(frames):
        with Image.open(screenshots_dir / frame["file"]).convert("RGB") as image:
            thumbnail = ImageOps.fit(image, (tile_width, image_height))
            x = (index % columns) * tile_width
            y = (index // columns) * (image_height + label_height)
            canvas.paste(thumbnail, (x, y))
        label = f"{index + 1:03d}  {format_human_timestamp(frame['timestamp'])}"
        draw.text((x + 9, y + image_height + 7), label, fill="#f2f2f2", font=font)

    canvas.save(screenshots_dir / "contact-sheet.jpg", format="JPEG", quality=90)


def render_screenshot_index(
    *, lesson_title: str, source_name: str, frames: Sequence[dict[str, Any]]
) -> str:
    lines = [
        f"# Screenshots — {lesson_title}",
        "",
        f"Source: `{source_name}`",
        "",
        "[Open the contact sheet](contact-sheet.jpg)",
        "",
    ]
    for frame in frames:
        timestamp = format_human_timestamp(frame["timestamp"])
        lines.extend(
            (
                f"## {timestamp}",
                "",
                f"![Lesson screenshot at {timestamp}]({frame['file']})",
                "",
            )
        )
    return "\n".join(lines).rstrip() + "\n"


def generate_screenshots(
    *,
    work_dir: Path,
    source: Path,
    media: MediaInfo,
    scene_threshold: float,
    min_gap: float,
    max_gap: float,
    image_width: int,
    duplicate_hash_distance: int,
    duplicate_pixel_difference: float,
) -> dict[str, Any]:
    print("Finding visual changes and coverage intervals...")
    scenes = detect_scene_candidates(source, scene_threshold)
    candidates = select_frame_candidates(
        scenes,
        duration=media.duration_seconds,
        min_gap=min_gap,
        max_gap=max_gap,
    )

    screenshots_dir = work_dir / "screenshots"
    candidate_dir = work_dir / ".candidates"
    screenshots_dir.mkdir(parents=True, exist_ok=True)
    candidate_dir.mkdir(parents=True, exist_ok=True)

    kept: list[dict[str, Any]] = []
    signatures: list[tuple[int, tuple[int, ...]]] = []
    rejected_duplicates = 0
    for candidate_index, candidate in enumerate(candidates, start=1):
        temporary = candidate_dir / f"candidate-{candidate_index:04d}.jpg"
        extract_frame(source, candidate.timestamp, temporary, image_width)
        signature = image_signature(temporary)
        duplicate = any(
            signatures_are_duplicates(
                signature,
                prior,
                hash_distance=duplicate_hash_distance,
                pixel_difference=duplicate_pixel_difference,
            )
            for prior in signatures
        )
        if duplicate and candidate.reason != "boundary":
            rejected_duplicates += 1
            temporary.unlink()
            continue

        frame_number = len(kept) + 1
        filename = (
            f"{frame_number:03d}_{format_filename_timestamp(candidate.timestamp)}.jpg"
        )
        os.replace(temporary, screenshots_dir / filename)
        signatures.append(signature)
        kept.append(
            {
                "file": filename,
                "timestamp": round(candidate.timestamp, 3),
                "reason": candidate.reason,
                "scene_score": (
                    round(candidate.scene_score, 6)
                    if candidate.scene_score is not None
                    else None
                ),
            }
        )

    shutil.rmtree(candidate_dir)
    if len(kept) < 2:
        raise ExtractionError("Screenshot selection produced fewer than two frames.")

    create_contact_sheet(kept, screenshots_dir)
    atomic_write_text(
        screenshots_dir / "index.md",
        render_screenshot_index(
            lesson_title=source.parent.name,
            source_name=source.name,
            frames=kept,
        ),
    )
    files = ["screenshots/index.md", "screenshots/contact-sheet.jpg"]
    files.extend(f"screenshots/{frame['file']}" for frame in kept)
    return {
        "files": files,
        "frame_count": len(kept),
        "scene_candidate_count": len(scenes),
        "combined_candidate_count": len(candidates),
        "rejected_duplicate_count": rejected_duplicates,
        "frames": kept,
    }


def load_transcript_segments(path: Path) -> list[TranscriptSegment]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        segments = [
            TranscriptSegment(
                id=int(item["id"]),
                start=float(item["start"]),
                end=float(item["end"]),
                text=str(item["text"]),
                words=tuple(item.get("words", ())),
                avg_logprob=float(item.get("avg_logprob", 0)),
                no_speech_prob=float(item.get("no_speech_prob", 0)),
            )
            for item in payload["segments"]
        ]
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise ExtractionError(f"Could not read transcript data from {path}.") from exc
    if not segments:
        raise ExtractionError("The transcript has no segments for the storyboard.")
    return segments


def render_storyboard(
    *,
    lesson_title: str,
    source_name: str,
    duration: float,
    groups: Sequence[tuple[float, float, str]],
    frames: Sequence[dict[str, Any]],
) -> str:
    if not frames:
        raise ExtractionError("The screenshot manifest has no frames for the storyboard.")

    ordered_frames = sorted(frames, key=lambda frame: float(frame["timestamp"]))
    lines = [
        f"# Storyboard — {lesson_title}",
        "",
        f"- Source: `{source_name}`",
        f"- Duration: {format_human_timestamp(duration)}",
        f"- Transcript blocks: {len(groups)}",
        f"- Screenshots: {len(ordered_frames)}",
        "",
        "Each transcript block is paired with the latest retained frame visible at its start.",
        "",
    ]
    frame_index = 0
    last_frame_used = -1
    for start, end, text in groups:
        while (
            frame_index + 1 < len(ordered_frames)
            and float(ordered_frames[frame_index + 1]["timestamp"]) <= start
        ):
            frame_index += 1
        lines.extend(
            (
                f"## {format_human_timestamp(start)}–{format_human_timestamp(end)}",
                "",
            )
        )
        if frame_index != last_frame_used:
            frame = ordered_frames[frame_index]
            timestamp = format_human_timestamp(float(frame["timestamp"]))
            lines.extend(
                (
                    f"![Lesson screenshot at {timestamp}](screenshots/{frame['file']})",
                    "",
                )
            )
            last_frame_used = frame_index
        lines.extend((text, ""))
    return "\n".join(lines).rstrip() + "\n"


def generate_storyboard(
    *,
    work_dir: Path,
    output_dir: Path,
    source: Path,
    media: MediaInfo,
    frames: Sequence[dict[str, Any]],
    block_seconds: float,
) -> dict[str, Any]:
    segments = load_transcript_segments(output_dir / "transcript.json")
    groups = group_segments(segments, max_duration=block_seconds)
    atomic_write_text(
        work_dir / "storyboard.md",
        render_storyboard(
            lesson_title=source.parent.name,
            source_name=source.name,
            duration=media.duration_seconds,
            groups=groups,
            frames=frames,
        ),
    )
    return {
        "files": list(STORYBOARD_FILES),
        "block_count": len(groups),
        "frame_count": len(frames),
    }


def refresh_manifest_derivatives(
    output_dir: Path, manifest: dict[str, Any], tools: dict[str, str]
) -> dict[str, Any]:
    """Backfill cheap derived files when an older complete bundle is opened."""
    changed = False
    transcript = manifest.get("components", {}).get("transcript", {})
    transcript_json = output_dir / "transcript.json"
    transcript_srt = output_dir / "transcript.srt"
    if transcript.get("status") == "complete" and transcript_json.is_file():
        if not transcript_srt.exists():
            atomic_write_text(
                transcript_srt,
                render_srt(load_transcript_segments(transcript_json)),
            )
            changed = True
        files = list(transcript.get("files", ()))
        if "transcript.srt" not in files:
            files.append("transcript.srt")
            transcript["files"] = files
            changed = True

    if manifest.get("extractor_version") != APP_VERSION:
        manifest["extractor_version"] = APP_VERSION
        changed = True
    if manifest.get("tools") != tools:
        manifest["tools"] = tools
        changed = True
    if changed:
        manifest["updated_at"] = utc_now()
        atomic_write_json(output_dir / "manifest.json", manifest)
    return manifest


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Extract local transcripts, deduplicated screenshots, and storyboards from videos."
        )
    )
    parser.add_argument(
        "mode", choices=("all", "transcript", "screenshots", "storyboard")
    )
    parser.add_argument("input", type=Path, help="source video or folder of videos")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        help="output directory (defaults to the source video's folder)",
    )
    parser.add_argument("--model", default="small", help="faster-whisper model")
    parser.add_argument("--device", default="cpu", choices=("cpu", "cuda", "auto"))
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument(
        "--language",
        default=None,
        help="language code such as en; default auto-detects",
    )
    parser.add_argument(
        "--initial-prompt",
        default=DEFAULT_INITIAL_PROMPT,
        help="course vocabulary supplied to the speech model",
    )
    parser.add_argument("--cpu-threads", type=int, default=0)
    parser.add_argument("--scene-threshold", type=float, default=0.18)
    parser.add_argument("--min-gap", type=float, default=8.0)
    parser.add_argument("--max-gap", type=float, default=45.0)
    parser.add_argument("--image-width", type=int, default=1600)
    parser.add_argument("--duplicate-hash-distance", type=int, default=4)
    parser.add_argument("--duplicate-pixel-difference", type=float, default=7.0)
    parser.add_argument(
        "--block-seconds",
        type=float,
        default=30.0,
        help="maximum transcript-block duration in storyboard.md",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="regenerate requested components and preserve prior output under .previous",
    )
    parser.add_argument("--version", action="version", version=APP_VERSION)
    return parser


def validate_arguments(args: argparse.Namespace) -> None:
    if not 0 < args.scene_threshold < 1:
        raise ExtractionError("--scene-threshold must be between 0 and 1.")
    if args.min_gap <= 0 or args.max_gap <= 0:
        raise ExtractionError("--min-gap and --max-gap must be positive.")
    if args.max_gap <= args.min_gap:
        raise ExtractionError("--max-gap must be greater than --min-gap.")
    if args.image_width < 320:
        raise ExtractionError("--image-width must be at least 320.")
    if args.cpu_threads < 0:
        raise ExtractionError("--cpu-threads cannot be negative.")
    if args.duplicate_hash_distance < 0:
        raise ExtractionError("--duplicate-hash-distance cannot be negative.")
    if args.duplicate_pixel_difference < 0:
        raise ExtractionError("--duplicate-pixel-difference cannot be negative.")
    if args.block_seconds <= 0:
        raise ExtractionError("--block-seconds must be positive.")


def execute_video(args: argparse.Namespace, source: Path) -> None:
    output_dir = (
        args.output.expanduser().resolve()
        if args.output
        else derive_output_dir(source)
    )
    if args.mode == "storyboard" and not (output_dir / "manifest.json").is_file():
        raise ExtractionError(
            "Storyboard generation requires an existing completed extraction manifest."
        )
    if source == output_dir or source in output_dir.parents:
        raise ExtractionError("The output directory cannot contain the source file path.")

    print(f"Probing {source.parent.name}/{source.name}...")
    media = probe_media(source)
    identity = source_identity(source, media)
    tools = {
        "python": sys.version.split()[0],
        "ffmpeg": ffmpeg_version(),
        "faster-whisper": package_version("faster-whisper"),
        "pillow": package_version("Pillow"),
    }
    manifest = ensure_manifest(output_dir, identity, tools)
    manifest = refresh_manifest_derivatives(output_dir, manifest, tools)

    statuses: list[str] = []
    if args.mode in ("all", "transcript"):
        transcript_options = {
            "model": args.model,
            "device": args.device,
            "compute_type": args.compute_type,
            "language": args.language,
            "cpu_threads": args.cpu_threads,
            "beam_size": 5,
            "vad_filter": True,
            "min_silence_duration_ms": 500,
            "word_timestamps": True,
            "condition_on_previous_text": False,
            "initial_prompt": args.initial_prompt,
            "term_normalization_version": 1,
        }
        manifest, status = run_component(
            name="transcript",
            output_dir=output_dir,
            manifest=manifest,
            options=transcript_options,
            force=args.force,
            generator=lambda work_dir: generate_transcript(
                work_dir=work_dir,
                source=source,
                media=media,
                model_name=args.model,
                device=args.device,
                compute_type=args.compute_type,
                language=args.language,
                cpu_threads=args.cpu_threads,
                initial_prompt=args.initial_prompt,
            ),
        )
        statuses.append(f"transcript={status}")

    if args.mode in ("all", "screenshots"):
        screenshot_options = {
            "scene_threshold": args.scene_threshold,
            "min_gap_seconds": args.min_gap,
            "max_gap_seconds": args.max_gap,
            "image_width": args.image_width,
            "duplicate_hash_distance": args.duplicate_hash_distance,
            "duplicate_pixel_difference": args.duplicate_pixel_difference,
        }
        manifest, status = run_component(
            name="screenshots",
            output_dir=output_dir,
            manifest=manifest,
            options=screenshot_options,
            force=args.force,
            generator=lambda work_dir: generate_screenshots(
                work_dir=work_dir,
                source=source,
                media=media,
                scene_threshold=args.scene_threshold,
                min_gap=args.min_gap,
                max_gap=args.max_gap,
                image_width=args.image_width,
                duplicate_hash_distance=args.duplicate_hash_distance,
                duplicate_pixel_difference=args.duplicate_pixel_difference,
            ),
        )
        statuses.append(f"screenshots={status}")

    transcript = manifest.get("components", {}).get("transcript", {})
    screenshots = manifest.get("components", {}).get("screenshots", {})
    dependencies_ready = (
        transcript.get("status") == "complete"
        and screenshots.get("status") == "complete"
        and component_files_exist(output_dir, transcript)
        and component_files_exist(output_dir, screenshots)
    )
    if dependencies_ready:
        storyboard_options = {
            "block_seconds": args.block_seconds,
            "transcript_completed_at": transcript.get("completed_at"),
            "screenshots_completed_at": screenshots.get("completed_at"),
        }
        existing_storyboard = manifest.get("components", {}).get("storyboard", {})
        dependencies_changed = bool(existing_storyboard) and (
            existing_storyboard.get("options") != storyboard_options
        )
        frames = screenshots.get("frames", ())
        manifest, status = run_component(
            name="storyboard",
            output_dir=output_dir,
            manifest=manifest,
            options=storyboard_options,
            force=args.force or dependencies_changed,
            generator=lambda work_dir: generate_storyboard(
                work_dir=work_dir,
                output_dir=output_dir,
                source=source,
                media=media,
                frames=frames,
                block_seconds=args.block_seconds,
            ),
        )
        statuses.append(f"storyboard={status}")
    elif args.mode in ("all", "storyboard"):
        raise ExtractionError(
            "Storyboard generation requires complete transcript and screenshot components."
        )

    print(f"Output: {output_dir}")
    print("Result: " + ", ".join(statuses))


def execute(args: argparse.Namespace) -> int:
    validate_arguments(args)
    require_executable("ffprobe")
    require_executable("ffmpeg")

    try:
        target = args.input.expanduser().resolve(strict=True)
    except FileNotFoundError as exc:
        raise ExtractionError(f"Input does not exist: {args.input}") from exc

    if target.is_dir() and args.output:
        raise ExtractionError(
            "--output is only valid for one video; folder runs always co-locate each bundle."
        )
    videos = discover_videos(target)
    if not videos:
        raise ExtractionError(f"No supported video files were found under {target}.")
    validate_batch_layout(videos)
    if target.is_dir():
        print(f"Discovered {len(videos)} video(s); processing serially.")
    for index, source in enumerate(videos, start=1):
        if len(videos) > 1:
            print(f"Video {index}/{len(videos)}")
        execute_video(args, source)
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return execute(args)
    except ExtractionError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("error: interrupted", file=sys.stderr)
        return 130


if __name__ == "__main__":
    raise SystemExit(main())

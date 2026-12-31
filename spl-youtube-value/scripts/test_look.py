"""Checks for look.py and its neighbors. Run: uv run --with pytest --with pillow pytest -q"""

import argparse
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import check_notes
import extract_video
import look
import transcript_file
import validate_learning_pack as pack
import youtube_ingest


class Look(unittest.TestCase):
    def test_times(self):
        self.assertEqual([look.seconds(t) for t in ("50", "2:15", "1:12:00", "0:03.5")], [50, 135, 4320, 3.5])
        for bad in ("", "a", "1:2:3:4", "-5", "nan", "inf"):
            with self.assertRaises(argparse.ArgumentTypeError):
                look.seconds(bad)

    def test_evenly_keeps_first_and_last(self):
        self.assertEqual(look.evenly(list(range(100)), 3), [0, 50, 99])
        self.assertEqual(look.evenly([1, 2], None), [1, 2])
        self.assertEqual(look.evenly([1, 2], 0), [])

    def test_a_named_part_gets_more_pictures(self):
        self.assertGreater(look.budget(60, True), look.budget(60, False))

    def test_uniform_stays_inside(self):
        times = [c.timestamp for c in look.uniform(10, 20, 5)]
        self.assertEqual(times, [10, 12, 14, 16, 18])


class Download(unittest.TestCase):
    def test_node_is_named_only_when_yt_dlp_knows_the_option(self):
        for tools, text, extra in (
            ({"yt-dlp", "node"}, "--js-runtimes RUNTIME", ["--js-runtimes", "node"]),
            ({"yt-dlp", "node"}, "an older one", []),
            ({"yt-dlp", "node", "deno"}, "--js-runtimes RUNTIME", []),
            ({"yt-dlp"}, "--js-runtimes RUNTIME", []),
        ):
            with mock.patch.object(youtube_ingest.shutil, "which", lambda name: name if name in tools else None), \
                 mock.patch.object(youtube_ingest.subprocess, "run", return_value=mock.Mock(stdout=text)):
                self.assertEqual(youtube_ingest.yt_dlp(), ["yt-dlp", *extra])


    def test_the_newest_one_is_the_second_try(self):
        with mock.patch.object(youtube_ingest.shutil, "which", lambda name: name), \
             mock.patch.object(youtube_ingest.subprocess, "run", return_value=mock.Mock(stdout="")):
            self.assertEqual(list(youtube_ingest.yt_dlp_tries()), [["yt-dlp"], youtube_ingest.NEWEST])
        with mock.patch.object(youtube_ingest.shutil, "which", lambda name: None):
            self.assertEqual(list(youtube_ingest.yt_dlp_tries()), [])

    def test_a_picture_can_come_after_the_last_word(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "video_data.json").write_text('{"metadata": {"duration": "3:20"}}')
            end = check_notes.video_end(Path(d))
            (Path(d) / "video_data.json").write_text('{"metadata": {"duration": "0:00"}}')
            (Path(d) / "manifest.json").write_text('{"source": {"media": {"duration_seconds": 200.4}}}')
            self.assertEqual(check_notes.video_end(Path(d)), 200)
        self.assertEqual(end, 200)
        self.assertEqual(check_notes.check("A chart (3:00)", ["hi"], [30], end)[0], [])
        self.assertEqual(len(check_notes.check("A chart (3:30)", ["hi"], [30], end)[0]), 1)


class Pack(unittest.TestCase):
    def test_speech_transcript_works_with_the_quote_check(self):
        text = extract_video.render_transcript_markdown(
            lesson_title="L", source_name="v.mp4", duration=4000, model="small", language="en",
            groups=[(3661.0, 3665.0, "the trunks are really long")])
        words, times = check_notes.read_transcript(text)
        self.assertEqual(len(words), 5)
        self.assertEqual(set(times), {3661})

    def make(self, folder: Path, schema: int) -> None:
        (folder / "v.mp4").write_bytes(b"video")
        sha = hashlib.sha256(b"video").hexdigest()
        (folder / "screenshots").mkdir(exist_ok=True)
        files = {n: list(f) for n, f in pack.COMPONENT_FILES.items()}
        files["screenshots"].append("screenshots/001_a.jpg")
        for name in sum(files.values(), []):
            (folder / name).write_text("x")
        (folder / "manifest.json").write_text(json.dumps({
            "source": {"name": "v.mp4", "size_bytes": 5, "sha256": sha, "media": {"duration_seconds": 60}},
            "components": {n: {"status": "complete", "files": f} for n, f in files.items()}}))
        (folder / "transcript.json").write_text("{}")
        for name in pack.LEARNING_FILES[schema]:
            (folder / name).write_text("00:00:00 Start\n00:00:30 Middle Part\n")

    def test_new_pack(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            self.make(folder, 2)
            pack.write_manifest(folder, "none")
            self.assertEqual(pack.validate(folder)["chapters"], 2)
            (folder / "v.mp4").write_bytes(b"other")
            with self.assertRaises(pack.ValidationError):
                pack.validate(folder)

    def test_old_pack_still_passes(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            self.make(folder, 2)
            pack.write_manifest(folder, "none")
            self.make(folder, 1)
            (folder / "implementation-guide.md").unlink()
            manifest = folder / "learning-manifest.json"
            data = json.loads(manifest.read_text())
            data.update(schema_version=1, files=list(pack.LEARNING_FILES[1]))
            manifest.write_text(json.dumps(data))
            self.assertEqual(pack.validate(folder)["learning_files"], 4)

    def test_a_failed_write_keeps_the_old_manifest(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            self.make(folder, 1)
            (folder / "learning-manifest.json").write_text("old")
            with self.assertRaises(pack.ValidationError):
                pack.write_manifest(folder, "none")
            self.assertEqual((folder / "learning-manifest.json").read_text(), "old")

    def test_a_subtitle_file_becomes_a_transcript(self):
        with tempfile.TemporaryDirectory() as name:
            srt = Path(name) / "a.srt"
            srt.write_text("1\n00:01:05,000 --> 00:01:08,000\nreally long trunks\n")
            words, times = check_notes.read_transcript(transcript_file.convert(srt))
            self.assertEqual((len(words), set(times)), (3, {65}))
            srt.write_text("WEBVTT\n\nintro\n00:01.000 --> 00:02.000\nYes\n\n00:04.000 --> 00:05.000\nYes\n")
            self.assertEqual(transcript_file.cues(srt.read_text()), [{"start": 1, "text": "Yes"}, {"start": 4, "text": "Yes"}])

    def test_one_moment_gives_one_picture(self):
        real = look.detect_scene_candidates
        look.detect_scene_candidates = lambda *a: []
        try:
            args = argparse.Namespace(detail="balanced", fps=None, focused=False)
            times = [c.timestamp for c in look.pick(Path("v"), 0.0, 10.0, args, 100)]
        finally:
            look.detect_scene_candidates = real
        self.assertEqual(len(times), len(set(times)))


if __name__ == "__main__":
    unittest.main()

"""Standardbibliothek-Tests, keine Provider, keine Testdaten im Repository."""
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import pilot


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.srt = self.root / "sample.srt"
        self.srt.write_text("1\n00:00:00,000 --> 00:00:01,000\nHallo\n", encoding="utf-8")
        self.video = self.root / "source.mp4"
        self.video.write_bytes(b"fixture")
        self.info = {"duration_seconds": 2.0, "width": 720, "height": 1280, "audio_tracks": 1,
                     "subtitle_tracks": 0, "bytes": 7, "video_codec": "h264",
                     "sha256": hashlib.sha256(b"fixture").hexdigest()}

    def tearDown(self):
        self.temp.cleanup()

    def test_srt_accepts_valid_cues(self):
        self.assertEqual(pilot.validate_srt(self.srt, 2), [{"start_ms": 0, "end_ms": 1000}])

    def test_srt_rejects_out_of_range(self):
        with self.assertRaises(pilot.PilotError):
            pilot.validate_srt(self.srt, 0.5)

    def test_srt_rejects_overlaps(self):
        with self.srt.open("a") as out:
            out.write("\n2\n00:00:00,500 --> 00:00:01,500\nWelt\n")
        with self.assertRaises(pilot.PilotError):
            pilot.validate_srt(self.srt, 2)

    def test_srt_rejects_invalid_timestamp(self):
        self.srt.write_text("1\n00:00:60,000 --> 00:01:01,000\nHallo\n")
        with self.assertRaises(pilot.PilotError):
            pilot.validate_srt(self.srt, 90)

    def test_rejects_symlink_input(self):
        link = self.root / "linked.mp4"
        link.symlink_to(self.video)
        with self.assertRaises(pilot.PilotError):
            pilot.local_file(link, ".mp4", 100)

    def test_rejects_oversize_input(self):
        with self.assertRaises(pilot.PilotError):
            pilot.local_file(self.video, ".mp4", 1)

    def test_rejects_existing_output(self):
        existing = self.root / "existing"
        existing.mkdir()
        with self.assertRaises(pilot.PilotError):
            pilot.execute(self.video, self.srt, existing)

    def test_lock_denies_parallel_job(self):
        import fcntl
        with (self.root / ".realsync-media-pilot.lock").open("w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(pilot.PilotError):
                pilot.execute(self.video, self.srt, self.root / "second")

    def test_mock_export_requires_human_review(self):
        def fake_export(video, srt, output, width, height):
            output.write_bytes(b"fake")
            return {**self.info, "width": width, "height": height, "subtitle_tracks": 1}
        with patch.object(pilot, "probe", return_value=self.info), patch.object(pilot, "export_one", side_effect=fake_export):
            result = pilot.execute(self.video, self.srt, self.root / "success")
        self.assertEqual(result["status"], "review_required")
        self.assertFalse(result["publish_allowed"])
        self.assertEqual(result["provider_calls"], 0)
        self.assertEqual(len(result["exports"]), 3)

    def test_failed_output_is_never_delivered(self):
        def bad_export(video, srt, output, width, height):
            output.write_bytes(b"partial")
            return {**self.info, "duration_seconds": 1.0, "subtitle_tracks": 0}
        with patch.object(pilot, "probe", return_value=self.info), patch.object(pilot, "export_one", side_effect=bad_export):
            with self.assertRaises(pilot.PilotError):
                pilot.execute(self.video, self.srt, self.root / "failed")
        import json
        self.assertEqual(json.loads((self.root / "failed/manifest.json").read_text())["status"], "failed")
        self.assertFalse(list((self.root / "failed").glob("*.mp4")))


if __name__ == "__main__":
    unittest.main()

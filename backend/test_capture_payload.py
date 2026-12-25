#!/usr/bin/env python3
"""Regression tests for measurement capture payload preservation."""

import json
import tempfile
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import backend.app as app


class CapturePayloadTest(unittest.IsolatedAsyncioTestCase):
    async def write_and_read(self, payload):
        with tempfile.TemporaryDirectory() as td:
            project_dir = Path(td)
            original = app._active_project_dir

            async def fake_active_project_dir():
                return project_dir

            app._active_project_dir = fake_active_project_dir
            try:
                result = await app.save_capture(payload)
            finally:
                app._active_project_dir = original

            path = project_dir / "captures" / result["file"]
            return json.loads(path.read_text(encoding="utf-8"))

    async def test_waveform_payload_is_accepted_and_written_complete(self):
        payload = app.CapturePayload(
            plugin="pocketforge",
            name="scope",
            timestamp=1234567890.0,
            xs=[0.0, 1.0],
            ys=[0.1, -0.2],
            unit="V",
            mode="DC Voltage",
            range=1,
            sampleRate=25600,
            numSamples=2,
        )

        record = await self.write_and_read(payload)

        self.assertEqual(record["xs"], [0.0, 1.0])
        self.assertEqual(record["ys"], [0.1, -0.2])
        self.assertEqual(record["unit"], "V")
        self.assertEqual(record["mode"], "DC Voltage")
        self.assertEqual(record["range"], 1)
        self.assertEqual(record["sampleRate"], 25600)
        self.assertEqual(record["numSamples"], 2)

    async def test_logger_csv_payload_is_accepted_and_written_complete(self):
        payload = app.CapturePayload(
            plugin="pocketforge",
            type="logger_csv",
            name="log",
            timestamp=1234567890.0,
            csv="time,value\n1,2\n",
        )

        record = await self.write_and_read(payload)

        self.assertEqual(record["type"], "logger_csv")
        self.assertEqual(record["csv"], "time,value\n1,2\n")

    async def test_capture_filename_sanitizes_plugin_name(self):
        payload = app.CapturePayload(
            plugin="nested/evil",
            name="meter",
            timestamp=1234567890.0,
            value=3.3,
            unit="V",
        )

        record = await self.write_and_read(payload)

        self.assertEqual(record["plugin"], "nested/evil")

    async def test_scalar_capture_preserves_extra_measurement_fields(self):
        payload = app.CapturePayload(
            plugin="pocketforge",
            name="meter",
            timestamp=1234567890.0,
            value=3.3,
            unit="V",
            mode="DC Voltage",
            range="10 V",
            meta={"deviceName": "bench-unit-1"},
        )

        record = await self.write_and_read(payload)

        self.assertEqual(record["value"], 3.3)
        self.assertEqual(record["unit"], "V")
        self.assertEqual(record["mode"], "DC Voltage")
        self.assertEqual(record["range"], "10 V")
        self.assertEqual(record["meta"], {"deviceName": "bench-unit-1"})


if __name__ == "__main__":
    unittest.main()

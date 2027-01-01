#!/usr/bin/env python3
"""Regression tests for LensForge camera command construction."""

import unittest

from fastapi import HTTPException

from backend.lensforge.camera_service import (
    CameraSlot,
    canonical_device,
    canonical_resolution,
)
from backend.lensforge.routes import SlotStartPayload, start_slot


class CameraCommandValidationTest(unittest.TestCase):
    def test_device_is_canonicalized_from_number_only(self):
        self.assertEqual(canonical_device("/dev/video07"), "/dev/video7")
        self.assertEqual(canonical_device("/dev/video2"), "/dev/video2")

    def test_device_rejects_non_v4l2_paths_and_urls(self):
        for value in (
            "/etc/passwd",
            "file:///etc/passwd",
            "http://169.254.169.254/latest",
            "/dev/video0/../../etc/passwd",
            "-i",
            "",
        ):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    canonical_device(value)

    def test_resolution_is_canonicalized_and_bounds_checked(self):
        self.assertEqual(canonical_resolution("0640x0480"), "640x480")
        self.assertEqual(canonical_resolution("1920x1080"), "1920x1080")
        for value in (
            "640x480x1",
            "640x480 -i /etc/passwd",
            "-1x480",
            "0x480",
            "15x15",
            "7681x4320",
            "abc",
            "",
        ):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    canonical_resolution(value)

    def test_slot_command_uses_only_canonical_values(self):
        slot = CameraSlot(0)
        slot._device = canonical_device("/dev/video07")
        slot._resolution = canonical_resolution("0640x0480")
        cmd = slot._build_cmd()
        self.assertIn("/dev/video7", cmd)
        self.assertIn("640x480", cmd)
        self.assertNotIn("/dev/video07", cmd)
        self.assertNotIn("0640x0480", cmd)


class LensRouteValidationTest(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_device_is_a_clean_400(self):
        with self.assertRaises(HTTPException) as raised:
            await start_slot(0, SlotStartPayload(device="/etc/passwd"))
        self.assertEqual(raised.exception.status_code, 400)

    async def test_invalid_resolution_is_a_clean_400(self):
        with self.assertRaises(HTTPException) as raised:
            await start_slot(0, SlotStartPayload(resolution="640x480 -i /etc/passwd"))
        self.assertEqual(raised.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()

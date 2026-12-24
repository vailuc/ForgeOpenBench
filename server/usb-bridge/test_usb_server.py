"""Hardware-free tests for the Hantek settings the USB bridge sends."""
import asyncio
import unittest
from unittest.mock import MagicMock, patch

import usb_server as bridge


class ChannelRangeTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(bridge.state, "config", bridge.CaptureConfig()))

    def configure(self, **req):
        asyncio.run(bridge.handle_usb_configure(None, {"mode": "dso", "sample_rate_hz": 1_000_000, **req}))

    def range_codes(self):
        dev = MagicMock()
        with patch.object(bridge.time, "sleep"), patch.object(bridge.usb.util, "claim_interface"):
            self.assertTrue(bridge._hantek_setup(dev, bridge.state.config))
        sent = {c.args[1]: c.args[4] for c in dev.ctrl_transfer.call_args_list}
        return sent[bridge.HANTEK_SET_CH0_RANGE], sent[bridge.HANTEK_SET_CH1_RANGE]

    def rust_command(self):
        with patch.object(bridge.subprocess, "Popen", side_effect=OSError("not started")) as popen, \
                patch.object(bridge, "broadcast_sync"):
            bridge._capture_loop_rust()
        return popen.call_args.args[0]

    def test_each_channel_gets_its_own_range(self):
        self.configure(voltage_range=10.0, voltage_range_ch2=1.0)
        self.assertEqual(self.range_codes(), (bytes([1]), bytes([10])))
        cmd = self.rust_command()
        self.assertEqual(cmd[cmd.index("--vpp") + 1], "10.0")
        self.assertEqual(cmd[cmd.index("--vpp-ch2") + 1], "1.0")

    def test_ch2_follows_ch1_when_the_client_sends_one_range(self):
        self.configure(voltage_range=10.0, voltage_range_ch2=1.0)
        self.configure(voltage_range=5.0)
        self.assertEqual(self.range_codes(), (bytes([2]), bytes([2])))


if __name__ == "__main__":
    unittest.main()

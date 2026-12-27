"""Hardware-free tests for the Hantek settings the USB bridge sends."""
import asyncio
import unittest
from dataclasses import replace
from unittest.mock import MagicMock, patch

import usb_server as bridge


class ChannelRangeTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(bridge.state, "config", bridge.CaptureConfig()))

    def configure(self, **req):
        return asyncio.run(bridge.handle_usb_configure(None, {"mode": "dso", "sample_rate_hz": 1_000_000, **req}))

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

    def test_every_hardware_range_is_accepted(self):
        for vpp, code in ((10, 1), (5, 2), (2, 5), (1, 10)):
            with self.subTest(vpp=vpp):
                self.assertEqual(self.configure(voltage_range=vpp)["type"], "usb_configured")
                self.assertEqual(self.range_codes(), (bytes([code]), bytes([code])))

    def test_unsupported_range_is_rejected_and_changes_nothing(self):
        self.configure(voltage_range=10.0, voltage_range_ch2=1.0)
        before = replace(bridge.state.config)
        for bad in ({"voltage_range": 2.5}, {"voltage_range": 5.0, "voltage_range_ch2": 2.5}):
            with self.subTest(**bad):
                reply = self.configure(**{"sample_rate_hz": 8_000_000, **bad})
                self.assertEqual(reply["type"], "usb_error")
                self.assertIn("2.5", reply["message"])
                self.assertEqual(bridge.state.config, before)


if __name__ == "__main__":
    unittest.main()


import threading  # test harness
import time  # test harness


class _FakeWs:
    """Minimal websocket double: records payloads, can be made a slow consumer."""

    def __init__(self, gate=None):
        self.received = []
        self.gate = gate

    async def send(self, data):
        if self.gate is not None:
            await self.gate.wait()
        self.received.append(data)

    def __hash__(self):
        return id(self)


class BinaryMailboxTests(unittest.TestCase):
    """Live display must be fresh, never a replay: when the browser cannot drain
    frames at production rate, superseded frames are dropped and counted, the
    newest frame always wins, and what does ship keeps production order."""

    def setUp(self):
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.thread.start()
        self.old_loop = bridge._loop
        self.old_clients = set(bridge.state.clients)
        bridge._loop = self.loop
        bridge.state.clients = set()

    def tearDown(self):
        bridge.state.clients = set()
        bridge._loop = self.old_loop
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(timeout=2)

    def pump(self, frames):
        for f in frames:
            bridge.broadcast_binary_sync(f)

    def drain(self, seconds=0.5):
        time.sleep(seconds)

    def test_backpressured_consumer_gets_latest_not_backlog(self):
        gate = asyncio.Event()
        asyncio.run_coroutine_threadsafe(self._clear_gate(gate), self.loop)
        ws = _FakeWs(gate)
        bridge.state.clients.add(ws)
        frames = [bytes([i]) * 32 for i in range(20)]
        drops0 = bridge.binary_drops()
        self.pump(frames)
        self.drain(0.2)  # first frame is in-flight inside send(); the rest queue
        asyncio.run_coroutine_threadsafe(self._open_gate(gate), self.loop)
        self.drain(0.8)
        self.assertTrue(ws.received, "nothing reached the client at all")
        self.assertEqual(ws.received[-1], frames[-1], "newest frame must always win")
        self.assertLess(len(ws.received), len(frames), "a slow consumer must not receive every frame")
        self.assertEqual(
            bridge.binary_drops() - drops0,
            len(frames) - len(ws.received),
            "every superseded frame must be accounted",
        )
        for a, b in zip(ws.received, ws.received[1:]):
            self.assertLess(frames.index(a), frames.index(b), "shipped frames must keep production order")

    def test_fast_consumer_loses_nothing(self):
        ws = _FakeWs()
        bridge.state.clients.add(ws)
        frames = [bytes([i]) * 32 for i in range(5)]
        drops0 = bridge.binary_drops()
        # production pacing: frames arrive spaced out (~30fps in reality), so the
        # drainer ships each before the next lands. a synchronous burst would be
        # indistinguishable from backpressure — correctly superseded.
        for f in frames:
            bridge.broadcast_binary_sync(f)
            time.sleep(0.02)
        self.drain(0.5)
        self.assertEqual(ws.received, frames)
        self.assertEqual(bridge.binary_drops() - drops0, 0)

    async def _clear_gate(self, gate):
        gate.clear()

    async def _open_gate(self, gate):
        gate.set()



class DecimateFrameTests(unittest.TestCase):
    """Display-lane decimation: the browser cannot sink the full-rate firehose,
    so the bridge ships a decimated stream whose header honestly reports the
    effective rate. Functionally identical to the scope having captured at
    that rate — no hidden transformation."""

    def frame(self, rate, ts, payload):
        n = len(payload)
        msg_len = 24 + n
        return (
            msg_len.to_bytes(4, "little")
            + rate.to_bytes(4, "little")
            + n.to_bytes(4, "little")
            + ts.to_bytes(8, "little")
            + (0).to_bytes(4, "little")
            + payload
        )

    def test_factor_one_is_identity(self):
        payload = bytes(range(20))
        f = self.frame(4_000_000, 12345, payload)
        out = bridge._decimate_frame(f, 1)
        self.assertEqual(out, f)

    def test_pairs_survive_interleaved(self):
        # interleaved ch1,ch2 pairs; decimating by 2 keeps every 2nd pair
        pairs = [(10, 20), (11, 21), (12, 22), (13, 23), (14, 24), (15, 25)]
        payload = bytes(v for pair in pairs for v in pair)
        f = self.frame(4_000_000, 999, payload)
        out = bridge._decimate_frame(f, 2)
        data = out[24:]
        got = [(data[i], data[i + 1]) for i in range(0, len(data), 2)]
        self.assertEqual(got, [(10, 20), (12, 22), (14, 24)])

    def test_header_reports_effective_rate_and_size(self):
        payload = bytes(range(40))
        f = self.frame(4_000_000, 777, payload)
        out = bridge._decimate_frame(f, 4)
        self.assertEqual(int.from_bytes(out[4:8], "little"), 1_000_000)
        self.assertEqual(int.from_bytes(out[8:12], "little"), 10)
        self.assertEqual(int.from_bytes(out[0:4], "little"), 24 + 10)
        self.assertEqual(int.from_bytes(out[12:20], "little"), 777, "timestamps pass through untouched")

    def test_factor_choice_caps_effective_rate(self):
        self.assertEqual(bridge._decimation_factor(4_000_000, 1_000_000), 4)
        self.assertEqual(bridge._decimation_factor(1_000_000, 1_000_000), 1)
        self.assertEqual(bridge._decimation_factor(500_000, 1_000_000), 1)
        self.assertEqual(bridge._decimation_factor(1_500_000, 1_000_000), 2)

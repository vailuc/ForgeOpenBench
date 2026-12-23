#!/usr/bin/env python3
"""Regression tests for Pokit bridge GATT characteristic resolution."""

import unittest

from pokit_server import PokitBridgeServer


PRO_STATUS_SERVICE = "57d3a771-267c-4394-8872-78223e92aec5"
METER_STATUS_SERVICE = "57d3a771-267c-4394-8872-78223e92aec4"
SHARED_STATUS_CHAR = "6974f5e5-0e54-45c3-97dd-29e4b5fb0849"


class FakeCharacteristic:
    def __init__(self, uuid):
        self.uuid = uuid
        self.properties = ["read", "notify"]


class FakeService:
    def __init__(self, uuid, characteristics):
        self.uuid = uuid
        self.characteristics = characteristics


class FakeServiceCollection:
    def __init__(self, services):
        self._services = {service.uuid: service for service in services}

    def __bool__(self):
        return True

    def get_service(self, service_uuid):
        return self._services.get(service_uuid)


class FakeClient:
    is_connected = True

    def __init__(self, services):
        self.services = FakeServiceCollection(services)


def server_with_services(*services):
    server = PokitBridgeServer.__new__(PokitBridgeServer)
    server.client = FakeClient(list(services))
    return server


class CharacteristicResolutionTest(unittest.IsolatedAsyncioTestCase):
    async def test_resolves_characteristic_inside_requested_service(self):
        pro_char = FakeCharacteristic(SHARED_STATUS_CHAR)
        pro_service = FakeService(PRO_STATUS_SERVICE, [pro_char])
        server = server_with_services(pro_service)

        resolved = await server._get_characteristic(PRO_STATUS_SERVICE, SHARED_STATUS_CHAR)

        self.assertIs(resolved, pro_char)

    async def test_missing_service_is_an_error_even_if_char_uuid_exists_elsewhere(self):
        # Pokit Pro and Meter use the same status characteristic UUID in mutually
        # exclusive services. Falling back to the bare UUID makes every bridge
        # probe look like a Pokit Pro.
        pro_char = FakeCharacteristic(SHARED_STATUS_CHAR)
        pro_service = FakeService(PRO_STATUS_SERVICE, [pro_char])
        server = server_with_services(pro_service)

        with self.assertRaises(ValueError):
            await server._get_characteristic(METER_STATUS_SERVICE, SHARED_STATUS_CHAR)

    async def test_missing_characteristic_inside_existing_service_is_an_error(self):
        pro_service = FakeService(PRO_STATUS_SERVICE, [FakeCharacteristic("other-char")])
        server = server_with_services(pro_service)

        with self.assertRaises(ValueError):
            await server._get_characteristic(PRO_STATUS_SERVICE, SHARED_STATUS_CHAR)


if __name__ == "__main__":
    unittest.main()

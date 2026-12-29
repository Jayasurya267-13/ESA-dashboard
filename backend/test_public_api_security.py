"""
Automated HTTP API, Security, CORS, Rate Limiting, and Hardware Regression Tests
for the Public ESA Predictive Maintenance Backend.
"""

import sys
import time
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
import main  # noqa: E402
from services.rate_limiter import rate_limiter  # noqa: E402


def _reset_guards():
    rate_limiter._events.clear()
    main.ESP32_DEVICE_KEY = ""
    main.CONTROL_API_KEY = ""
    main.PUBLIC_READ_ONLY = False


def test_public_endpoints_accessible_without_auth():
    _reset_guards()
    client = TestClient(main.app)

    assert client.get("/").status_code == 200
    assert client.get("/api/thresholds").status_code == 200

    machines = client.get("/api/machines")
    assert machines.status_code == 200
    assert len(machines.json()) == 8

    assert client.get("/api/machines/CNC-001").status_code == 200
    assert client.get("/api/sensor-data?machine_id=MTR-001").status_code == 200
    assert client.get("/api/sensor-data/CNC-002").status_code == 200
    assert client.get("/api/ai-prediction?machine_id=MTR-001").status_code == 200
    assert client.get("/api/alerts").status_code == 200
    assert client.get("/api/maintenance").status_code == 200

    chat = client.post("/api/chat", json={"question": "Is the machine safe?", "machine_id": "MTR-001"})
    assert chat.status_code == 200
    assert "Safety Status:" in chat.json()["answer"]


def test_esp32_telemetry_and_optional_device_key():
    _reset_guards()
    client = TestClient(main.app)

    # Open locally when ESP32_DEVICE_KEY is unset
    r_open = client.post(
        "/api/telemetry",
        json={
            "machine_id": "MTR-001",
            "temperature": 33.4,
            "humidity": 61.0,
            "current": 4.2,
            "rpm": 1460,
            "accel_x": 0.05,
            "accel_y": 0.03,
            "accel_z": 9.81,
            "accel_magnitude": 9.81,
            "vibration": 0.04,
            "vibration_digital": 0,
            "machine_status": "Normal",
        },
    )
    assert r_open.status_code == 200
    assert r_open.json()["machine_status"]["source"] == "hardware"

    # Enforced independently when ESP32_DEVICE_KEY is configured
    main.ESP32_DEVICE_KEY = "esp32-rig-secret-2026"
    assert client.post("/api/telemetry", json={"machine_id": "MTR-001", "temperature": 34.0}).status_code == 401
    assert client.post(
        "/api/telemetry",
        json={"machine_id": "MTR-001", "temperature": 34.0},
        headers={"X-Device-Key": "wrong"},
    ).status_code == 401
    assert client.post(
        "/api/telemetry",
        json={"machine_id": "MTR-001", "temperature": 34.0},
        headers={"X-Device-Key": "esp32-rig-secret-2026"},
    ).status_code == 200

    # Reset machine back to normal simulation so other checks stay clean
    _reset_guards()
    client.post("/api/machines/MTR-001/simulate-fault", json={"mode": "normal"})


def test_write_controls_validation_and_alert_ack():
    _reset_guards()
    client = TestClient(main.app)

    # Invalid simulation mode rejected
    bad_sim = client.post("/api/machines/MTR-001/simulate-fault", json={"mode": "invalid_mode"})
    assert bad_sim.status_code == 400

    # Valid fault simulation triggers alert, then acknowledgment persists
    sim = client.post("/api/machines/MTR-001/simulate-fault", json={"mode": "high_temperature"})
    assert sim.status_code == 200

    ack = client.post("/api/alerts/ALT-1000/acknowledge")
    assert ack.status_code == 200
    assert ack.json()["status"] == "Resolved"

    # Read-only / Control Key protection
    main.PUBLIC_READ_ONLY = True
    assert client.post("/api/machines/MTR-001/simulate-fault", json={"mode": "normal"}).status_code == 403
    assert client.post("/api/maintenance", json={"machine_id": "MTR-001", "type": "Check"}).status_code == 403

    main.CONTROL_API_KEY = "ops-control-key"
    assert client.post("/api/machines/MTR-001/simulate-fault", json={"mode": "normal"}).status_code == 403
    assert client.post(
        "/api/machines/MTR-001/simulate-fault",
        json={"mode": "normal"},
        headers={"X-Control-Key": "ops-control-key"},
    ).status_code == 200


def test_rate_limiting_and_cors_headers():
    _reset_guards()
    client = TestClient(main.app)

    # Verify explicit GitHub Pages CORS origin works and arbitrary origins are blocked
    ok_cors = client.options(
        "/api/sensor-data",
        headers={
            "Origin": "https://jayasurya267-13.github.io",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert ok_cors.headers.get("access-control-allow-origin") == "https://jayasurya267-13.github.io"

    bad_cors = client.options(
        "/api/sensor-data",
        headers={
            "Origin": "https://untrusted-origin.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert bad_cors.headers.get("access-control-allow-origin") is None

    # Verify sliding-window rate limiter enforces limit (40 req/60s on /api/chat)
    for _ in range(40):
        res = client.post("/api/chat", json={"question": "status", "machine_id": "MTR-001"})
        assert res.status_code == 200
    limited = client.post("/api/chat", json={"question": "status", "machine_id": "MTR-001"})
    assert limited.status_code == 429

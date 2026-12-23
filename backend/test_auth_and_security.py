"""
Comprehensive Automated Security, Authentication, Session, OTP, RBAC, CORS,
and Hardware Integration Tests for ESA Predictive Maintenance Backend.
"""

import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

# Isolate test database before importing app/database modules
TEST_DB_FILE = Path(tempfile.gettempdir()) / "esa_auth_pytest.db"
if TEST_DB_FILE.exists():
    TEST_DB_FILE.unlink()

os.environ["APP_ENV"] = "development"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_FILE.as_posix()}"
os.environ["SECRET_KEY"] = "pytest-super-secure-random-signing-key-2026-xyz"
os.environ["ENABLE_DEMO_ACCESS"] = "false"

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import delete  # noqa: E402

import main  # noqa: E402
from config.rbac import ROLE_ADMIN, ROLE_ENGINEER, ROLE_OPERATIONS  # noqa: E402
from config.settings import settings  # noqa: E402
from db.database import SessionLocal  # noqa: E402
from db.models import AuditLog, EmailOTP, OAuthAccount, User, UserSession  # noqa: E402
from services.auth_service import hash_otp  # noqa: E402
from services.rate_limiter import rate_limiter  # noqa: E402


@pytest.fixture(autouse=True)
def reset_db_and_limits():
    with SessionLocal() as db:
        db.execute(delete(AuditLog))
        db.execute(delete(OAuthAccount))
        db.execute(delete(EmailOTP))
        db.execute(delete(UserSession))
        db.execute(delete(User))
        db.commit()
    rate_limiter._events.clear()
    settings.OTP_RESEND_COOLDOWN_SECONDS = 0
    settings.ESP32_DEVICE_KEY = ""
    yield


def _bootstrap_admin(client: TestClient, email="admin@esa-plant.example.com", password="AdminPassword123"):
    resp = client.post(
        "/api/auth/bootstrap",
        json={
            "full_name": "Umesh Madhu P",
            "email": email,
            "password": password,
            "department": "Edge AI & IoT Systems",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_bootstrap_lifecycle_and_lockdown():
    client = TestClient(main.app)

    prov = client.get("/api/auth/providers").json()
    assert prov["needs_setup"] is True

    data = _bootstrap_admin(client)
    assert data["user"]["role"] == ROLE_ADMIN
    assert data["user"]["is_admin"] is True
    assert "csrf_token" in data

    # Bootstrap must permanently lock after first user creation
    second = client.post(
        "/api/auth/bootstrap",
        json={
            "full_name": "Attacker",
            "email": "attacker@evil.example.com",
            "password": "Password123",
            "department": "Ops",
        },
    )
    assert second.status_code == 403

    prov_after = client.get("/api/auth/providers").json()
    assert prov_after["needs_setup"] is False


def test_unauthenticated_access_blocked_except_health_and_esp32():
    client = TestClient(main.app)
    _bootstrap_admin(client)
    client.cookies.clear()

    assert client.get("/").status_code == 200
    for protected_get in [
        "/api/machines",
        "/api/sensor-data",
        "/api/ai-prediction",
        "/api/alerts",
        "/api/maintenance",
        "/api/admin/users",
    ]:
        r = client.get(protected_get)
        assert r.status_code == 401, f"Expected 401 on {protected_get}, got {r.status_code}"

    assert client.post("/api/chat", json={"question": "status"}).status_code == 401

    # ESP32 hardware endpoint works independently of human browser session
    telem = client.post(
        "/api/telemetry",
        json={"machine_id": "MTR-001", "temperature": 33.1, "humidity": 60.0, "current": 4.2, "rpm": 1440},
    )
    assert telem.status_code == 200
    assert telem.json()["status"] == "success"


def test_esp32_optional_device_key_enforcement():
    client = TestClient(main.app)
    settings.ESP32_DEVICE_KEY = "esp32-secret-key-2026"

    unauth = client.post("/api/telemetry", json={"machine_id": "MTR-001", "temperature": 35.0})
    assert unauth.status_code == 401

    wrong = client.post(
        "/api/telemetry",
        json={"machine_id": "MTR-001", "temperature": 35.0},
        headers={"X-Device-Key": "wrong"},
    )
    assert wrong.status_code == 401

    valid = client.post(
        "/api/telemetry",
        json={"machine_id": "MTR-001", "temperature": 35.0},
        headers={"X-Device-Key": "esp32-secret-key-2026"},
    )
    assert valid.status_code == 200


def test_argon2id_hashing_login_cookie_and_csrf():
    admin_client = TestClient(main.app)
    boot = _bootstrap_admin(admin_client)
    csrf = boot["csrf_token"]

    # Verify Argon2id hash in SQLite (never plaintext)
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "admin@esa-plant.example.com").first()
        assert u.password_hash.startswith("$argon2id$")
        assert "AdminPassword123" not in u.password_hash

    # Admin creates Senior Maintenance Engineer
    create_resp = admin_client.post(
        "/api/admin/users",
        json={
            "full_name": "Jayasurya R",
            "email": "sit24ec101@sairamtap.edu.in",
            "password": "EngineerPass2026",
            "department": "Mechanical Reliability",
            "role": ROLE_ENGINEER,
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert create_resp.status_code == 201, create_resp.text

    # Duplicate email rejection
    dup = admin_client.post(
        "/api/admin/users",
        json={
            "full_name": "Dup User",
            "email": "SIT24EC101@sairamtap.edu.in",
            "password": "EngineerPass2026",
            "department": "Ops",
            "role": ROLE_OPERATIONS,
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert dup.status_code == 409

    # Test fresh client login with wrong then right password
    eng_client = TestClient(main.app)
    bad = eng_client.post(
        "/api/auth/login",
        json={"email": "sit24ec101@sairamtap.edu.in", "password": "wrong"},
    )
    assert bad.status_code == 401

    ok = eng_client.post(
        "/api/auth/login",
        json={"email": "sit24ec101@sairamtap.edu.in", "password": "EngineerPass2026", "remember_me": True},
    )
    assert ok.status_code == 200
    eng_csrf = ok.json()["csrf_token"]

    # Confirm HttpOnly session cookie exists
    set_cookie_header = ok.headers.get("set-cookie", "").lower()
    assert "esa_session=" in set_cookie_header
    assert "httponly" in set_cookie_header

    # Mutating route WITHOUT CSRF must fail 403
    no_csrf = eng_client.post("/api/chat", json={"question": "Is it safe?", "machine_id": "MTR-001"})
    assert no_csrf.status_code == 403

    # Mutating route WITH CSRF succeeds
    with_csrf = eng_client.post(
        "/api/chat",
        json={"question": "Is it safe?", "machine_id": "MTR-001"},
        headers={"X-CSRF-Token": eng_csrf},
    )
    assert with_csrf.status_code == 200

    # Logout revokes session
    out = eng_client.post("/api/auth/logout", headers={"X-CSRF-Token": eng_csrf})
    assert out.status_code == 200
    assert eng_client.get("/api/auth/me").status_code == 401


def test_rbac_role_permissions_and_inactive_rejection():
    admin_client = TestClient(main.app)
    boot = _bootstrap_admin(admin_client)
    admin_csrf = boot["csrf_token"]

    # Create Operations Lead
    op_res = admin_client.post(
        "/api/admin/users",
        json={
            "full_name": "Harish kumar A",
            "email": "sit24ec105@sairamtap.edu.in",
            "password": "OpsPassword2026",
            "department": "Production Floor A",
            "role": ROLE_OPERATIONS,
        },
        headers={"X-CSRF-Token": admin_csrf},
    )
    assert op_res.status_code == 201
    op_id = op_res.json()["id"]

    # Operations Lead logs in
    op_client = TestClient(main.app)
    login = op_client.post(
        "/api/auth/login",
        json={"email": "sit24ec105@sairamtap.edu.in", "password": "OpsPassword2026"},
    ).json()
    op_csrf = login["csrf_token"]

    # Permitted actions
    assert op_client.get("/api/machines").status_code == 200
    assert op_client.get("/api/sensor-data").status_code == 200
    assert op_client.get("/api/alerts").status_code == 200
    assert op_client.get("/api/maintenance").status_code == 200
    assert op_client.post(
        "/api/chat",
        json={"question": "status", "machine_id": "MTR-001"},
        headers={"X-CSRF-Token": op_csrf},
    ).status_code == 200

    # Forbidden actions for Plant Operations Lead
    assert op_client.get("/api/ai-prediction").status_code == 403
    assert op_client.get("/api/admin/users").status_code == 403
    assert op_client.post(
        "/api/maintenance",
        json={"machine_id": "MTR-001", "type": "Inspection"},
        headers={"X-CSRF-Token": op_csrf},
    ).status_code == 403
    assert op_client.post(
        "/api/machines/MTR-001/simulate-fault",
        json={"mode": "high_temperature"},
        headers={"X-CSRF-Token": op_csrf},
    ).status_code == 403

    # Self-service profile update cannot escalate role
    prof = op_client.put(
        "/api/auth/profile",
        json={"full_name": "Harish K", "department": "Floor A", "shift": "Shift B", "role": ROLE_ADMIN},
        headers={"X-CSRF-Token": op_csrf},
    )
    assert prof.status_code == 200
    assert prof.json()["user"]["role"] == ROLE_OPERATIONS

    # Deactivate Operations Lead -> active session immediately invalidated
    deact = admin_client.put(
        f"/api/admin/users/{op_id}",
        json={"is_active": False},
        headers={"X-CSRF-Token": admin_csrf},
    )
    assert deact.status_code == 200
    assert op_client.get("/api/auth/me").status_code == 401

    relogin = op_client.post(
        "/api/auth/login",
        json={"email": "sit24ec105@sairamtap.edu.in", "password": "OpsPassword2026"},
    )
    assert relogin.status_code == 403


def test_otp_single_use_expiry_attempt_limit_and_password_reset():
    admin_client = TestClient(main.app)
    boot = _bootstrap_admin(admin_client)
    admin_csrf = boot["csrf_token"]

    admin_client.post(
        "/api/admin/users",
        json={
            "full_name": "Jayasurya R",
            "email": "sit24ec101@sairamtap.edu.in",
            "password": "OldPassword123",
            "department": "Mechanical",
            "role": ROLE_ENGINEER,
        },
        headers={"X-CSRF-Token": admin_csrf},
    )

    eng_client = TestClient(main.app)
    eng_login = eng_client.post(
        "/api/auth/login",
        json={"email": "sit24ec101@sairamtap.edu.in", "password": "OldPassword123"},
    )
    assert eng_login.status_code == 200
    assert eng_client.get("/api/auth/me").status_code == 200

    # Inject controlled OTP hash directly in DB via helper to verify exact code handling & hashing
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "sit24ec101@sairamtap.edu.in").first()
        otp_row = EmailOTP(
            user_id=u.id,
            email=u.email,
            otp_hash=hash_otp(u.email, "password_reset", "654321"),
            purpose="password_reset",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
            attempts=0,
            max_attempts=3,
        )
        db.add(otp_row)
        db.commit()
        assert otp_row.otp_hash != "654321"

    # Wrong OTP fails and decrements attempts
    bad_otp = eng_client.post(
        "/api/auth/forgot-password/verify",
        json={"email": "sit24ec101@sairamtap.edu.in", "otp_code": "000000"},
    )
    assert bad_otp.status_code == 400

    # Valid OTP verifies and returns short-lived reset_token
    good_otp = eng_client.post(
        "/api/auth/forgot-password/verify",
        json={"email": "sit24ec101@sairamtap.edu.in", "otp_code": "654321"},
    )
    assert good_otp.status_code == 200
    reset_token = good_otp.json()["reset_token"]

    # Replay of same OTP must fail!
    replay_otp = eng_client.post(
        "/api/auth/forgot-password/verify",
        json={"email": "sit24ec101@sairamtap.edu.in", "otp_code": "654321"},
    )
    assert replay_otp.status_code == 400

    # Reset password using reset_token -> revokes active session!
    reset_resp = eng_client.post(
        "/api/auth/forgot-password/reset",
        json={
            "email": "sit24ec101@sairamtap.edu.in",
            "reset_token": reset_token,
            "new_password": "BrandNewPassword999",
        },
    )
    assert reset_resp.status_code == 200
    assert eng_client.get("/api/auth/me").status_code == 401

    # Old password fails, new password succeeds
    assert eng_client.post(
        "/api/auth/login",
        json={"email": "sit24ec101@sairamtap.edu.in", "password": "OldPassword123"},
    ).status_code == 401
    assert eng_client.post(
        "/api/auth/login",
        json={"email": "sit24ec101@sairamtap.edu.in", "password": "BrandNewPassword999"},
    ).status_code == 200

    # Verify expired OTP fails
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "sit24ec101@sairamtap.edu.in").first()
        exp_row = EmailOTP(
            user_id=u.id,
            email=u.email,
            otp_hash=hash_otp(u.email, "login", "112233"),
            purpose="login",
            expires_at=datetime.now(timezone.utc) - timedelta(minutes=1),
        )
        db.add(exp_row)
        db.commit()

    exp_res = eng_client.post(
        "/api/auth/otp/verify",
        json={"email": "sit24ec101@sairamtap.edu.in", "otp_code": "112233"},
    )
    assert exp_res.status_code == 401
    assert "expired" in exp_res.json()["detail"].lower()


def test_session_expiration_and_cors_policy():
    client = TestClient(main.app)
    _bootstrap_admin(client)
    assert client.get("/api/auth/me").status_code == 200

    # Force session expiration in DB
    with SessionLocal() as db:
        for s in db.query(UserSession).all():
            s.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.commit()

    assert client.get("/api/auth/me").status_code == 401

    # CORS check: explicit GitHub Pages origin allowed, arbitrary origin rejected
    ok_cors = client.options(
        "/api/auth/providers",
        headers={
            "Origin": "https://jayasurya267-13.github.io",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert ok_cors.headers.get("access-control-allow-origin") == "https://jayasurya267-13.github.io"
    assert ok_cors.headers.get("access-control-allow-credentials") == "true"

    bad_cors = client.options(
        "/api/auth/providers",
        headers={
            "Origin": "https://evil-attacker.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert bad_cors.headers.get("access-control-allow-origin") is None


def test_google_oauth_unconfigured_handling():
    client = TestClient(main.app)
    settings.GOOGLE_CLIENT_ID = ""
    settings.GOOGLE_CLIENT_SECRET = ""
    r = client.get("/api/auth/google/login?format=json")
    assert r.status_code == 503
    assert "not configured" in r.json()["detail"].lower()

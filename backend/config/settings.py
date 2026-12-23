"""
Centralized environment and security configuration for ESA Predictive Maintenance API.
Loads values from environment variables / backend/.env without hardcoding secrets.
"""

import os
import secrets
from pathlib import Path
from typing import List
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent

# Load .env from backend/.env first, then project root if present
load_dotenv(BACKEND_DIR / ".env")
load_dotenv(PROJECT_ROOT / ".env")


def _parse_bool(val: str, default: bool = False) -> bool:
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


def _get_or_create_dev_secret() -> str:
    """
    Provide a persistent local-only development secret key if SECRET_KEY is unset.
    In production, SECRET_KEY must be explicitly provided via environment variables.
    """
    env_secret = os.getenv("SECRET_KEY", "").strip()
    if env_secret and env_secret != "replace-with-strong-random-secret-key":
        return env_secret

    app_env = os.getenv("APP_ENV", "development").strip().lower()
    if app_env == "production":
        raise RuntimeError(
            "SECRET_KEY environment variable is required in production and cannot use a placeholder."
        )

    dev_secret_file = BACKEND_DIR / ".dev_secret"
    if dev_secret_file.exists():
        stored = dev_secret_file.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored

    generated = secrets.token_urlsafe(48)
    try:
        dev_secret_file.write_text(generated, encoding="utf-8")
    except OSError:
        pass
    return generated


class Settings:
    APP_ENV: str = os.getenv("APP_ENV", "development").strip().lower()
    IS_PRODUCTION: bool = APP_ENV == "production"

    # Database: SQLite in local dev (kept outside frontend public dir), configurable for Postgres in prod
    DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite:///{(BACKEND_DIR / 'esa_auth.db').as_posix()}")

    SECRET_KEY: str = _get_or_create_dev_secret()

    # CORS Configuration (strict explicit origins; never '*' when credentials=True)
    _default_origins = (
        "https://jayasurya267-13.github.io,"
        "http://localhost:5173,"
        "http://127.0.0.1:5173,"
        "http://localhost:3000,"
        "http://127.0.0.1:3000"
    )
    ALLOWED_ORIGINS: List[str] = [
        origin.strip().rstrip("/")
        for origin in os.getenv("ALLOWED_ORIGINS", _default_origins).split(",")
        if origin.strip() and origin.strip() != "*"
    ]

    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173").strip().rstrip("/")

    # Session & Cookie settings
    SESSION_COOKIE_NAME: str = "esa_session"
    OAUTH_STATE_COOKIE_NAME: str = "esa_oauth_state"
    COOKIE_SECURE: bool = _parse_bool(os.getenv("COOKIE_SECURE"), default=IS_PRODUCTION)
    COOKIE_SAMESITE: str = os.getenv(
        "COOKIE_SAMESITE",
        "none" if (IS_PRODUCTION and COOKIE_SECURE) else "lax"
    ).strip().lower()

    SESSION_TTL_HOURS: int = int(os.getenv("SESSION_TTL_HOURS", "12"))
    REMEMBER_ME_DAYS: int = int(os.getenv("REMEMBER_ME_DAYS", "14"))

    # OTP settings
    OTP_EXPIRY_MINUTES: int = int(os.getenv("OTP_EXPIRY_MINUTES", "10"))
    OTP_RESEND_COOLDOWN_SECONDS: int = int(os.getenv("OTP_RESEND_COOLDOWN_SECONDS", "60"))
    OTP_MAX_ATTEMPTS: int = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))

    # Optional Hardware Device Key for ESP32 POST /api/telemetry
    ESP32_DEVICE_KEY: str = os.getenv("ESP32_DEVICE_KEY", "").strip()

    # Controlled Demo Flag (disabled in production by default)
    ENABLE_DEMO_ACCESS: bool = _parse_bool(os.getenv("ENABLE_DEMO_ACCESS"), default=False)

    # First-Install Admin Bootstrap (optional env-based setup)
    BOOTSTRAP_ADMIN_NAME: str = os.getenv("BOOTSTRAP_ADMIN_NAME", "Industrial Systems Architect").strip()
    BOOTSTRAP_ADMIN_EMAIL: str = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    BOOTSTRAP_ADMIN_PASSWORD: str = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "")

    # SMTP Email Config
    SMTP_HOST: str = os.getenv("SMTP_HOST", "").strip()
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USERNAME: str = os.getenv("SMTP_USERNAME", "").strip()
    SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM_EMAIL: str = os.getenv("SMTP_FROM_EMAIL", "").strip() or SMTP_USERNAME
    SMTP_USE_TLS: bool = _parse_bool(os.getenv("SMTP_USE_TLS"), default=True)

    # Google OAuth 2.0 Config
    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    GOOGLE_CLIENT_SECRET: str = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
    GOOGLE_REDIRECT_URI: str = os.getenv(
        "GOOGLE_REDIRECT_URI",
        "http://localhost:8000/api/auth/google/callback"
    ).strip()

    @property
    def smtp_configured(self) -> bool:
        return bool(self.SMTP_HOST and self.SMTP_FROM_EMAIL)

    @property
    def google_oauth_configured(self) -> bool:
        return bool(self.GOOGLE_CLIENT_ID and self.GOOGLE_CLIENT_SECRET)


settings = Settings()

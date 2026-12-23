"""
Core Authentication, Session, OTP, RBAC, and Audit Logging Service for ESA Dashboard.
Uses Argon2id password hashing, HMAC-SHA256 OTPs, CSPRNG SHA-256 session tokens,
and SQLAlchemy persistence.
"""

import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

from argon2 import PasswordHasher, Type as Argon2Type
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Cookie, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import delete
from sqlalchemy.orm import Session

from config.rbac import ROLE_ADMIN, get_permissions_for_role, has_permission, normalize_role
from config.settings import settings
from db.database import get_db
from db.models import AuditLog, EmailOTP, User, UserSession
from services.email_service import send_otp_email

logger = logging.getLogger("esa_backend.auth")

# Explicitly configure Argon2id
password_hasher = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
    type=Argon2Type.ID,
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def compute_initials(full_name: str) -> str:
    parts = [p for p in (full_name or "").strip().split() if p]
    if not parts:
        return "OP"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[-1][0]).upper()


def validate_password_strength(password: str) -> None:
    if not password or len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(password) > 128:
        raise ValueError("Password must not exceed 128 characters.")
    has_letter = any(c.isalpha() for c in password)
    has_digit = any(c.isdigit() for c in password)
    if not (has_letter and has_digit):
        raise ValueError("Password must include both letters and numbers.")


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or not password:
        return False
    try:
        return password_hasher.verify(stored_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def hash_otp(email: str, purpose: str, otp_code: str) -> str:
    msg = f"{normalize_email(email)}:{purpose}:{otp_code.strip()}".encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def serialize_user(user: User) -> Dict[str, Any]:
    return {
        "id": user.id,
        "name": user.full_name,
        "full_name": user.full_name,
        "email": user.email,
        "department": user.department,
        "role": user.role,
        "avatar": user.avatar,
        "shift": user.shift,
        "is_active": user.is_active,
        "is_verified": user.is_verified,
        "is_demo": user.is_demo,
        "is_admin": user.role == ROLE_ADMIN,
        "permissions": get_permissions_for_role(user.role),
        "last_login_at": _ensure_utc(user.last_login_at).isoformat() if user.last_login_at else None,
        "created_at": _ensure_utc(user.created_at).isoformat() if user.created_at else None,
    }


def record_audit(
    db: Session,
    action: str,
    status_text: str = "success",
    user_id: Optional[int] = None,
    actor_email: Optional[str] = None,
    target: Optional[str] = None,
    ip_address: Optional[str] = None,
    detail: Optional[str] = None,
) -> None:
    try:
        entry = AuditLog(
            user_id=user_id,
            actor_email=actor_email,
            action=action,
            target=target,
            status=status_text,
            ip_address=ip_address,
            detail=detail,
        )
        db.add(entry)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("Failed to record audit log for %s: %s", action, exc)


def get_client_ip(request: Optional[Request]) -> str:
    if not request:
        return "unknown"
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# =========================================================
# SESSION LIFECYCLE & COOKIES
# =========================================================

def cleanup_expired_records(db: Session) -> None:
    """Purge expired/stale sessions and OTPs to keep SQLite clean."""
    now = utcnow()
    try:
        db.execute(delete(UserSession).where(UserSession.expires_at < now - timedelta(days=1)))
        db.execute(delete(EmailOTP).where(EmailOTP.expires_at < now - timedelta(days=1)))
        db.commit()
    except Exception:
        db.rollback()


def create_user_session(
    db: Session,
    user: User,
    response: Response,
    remember_me: bool = False,
    request: Optional[Request] = None,
) -> Tuple[UserSession, str]:
    raw_token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    token_hash = hash_session_token(raw_token)

    ttl = (
        timedelta(days=settings.REMEMBER_ME_DAYS)
        if remember_me
        else timedelta(hours=settings.SESSION_TTL_HOURS)
    )
    now = utcnow()
    expires_at = now + ttl

    session_row = UserSession(
        user_id=user.id,
        session_token_hash=token_hash,
        csrf_token=csrf_token,
        remember_me=remember_me,
        ip_address=get_client_ip(request),
        user_agent=(request.headers.get("user-agent", "")[:250] if request else None),
        expires_at=expires_at,
    )
    user.last_login_at = now
    db.add(session_row)
    db.commit()
    db.refresh(session_row)

    max_age = int(ttl.total_seconds()) if remember_me else None
    cookie_kwargs: Dict[str, Any] = {
        "key": settings.SESSION_COOKIE_NAME,
        "value": raw_token,
        "httponly": True,
        "secure": settings.COOKIE_SECURE,
        "samesite": settings.COOKIE_SAMESITE,
        "path": "/",
    }
    if max_age is not None:
        cookie_kwargs["max_age"] = max_age

    response.set_cookie(**cookie_kwargs)
    return session_row, csrf_token


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.SESSION_COOKIE_NAME,
        path="/",
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        httponly=True,
    )


def revoke_all_user_sessions(db: Session, user_id: int) -> int:
    now = utcnow()
    active_sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .all()
    )
    for s in active_sessions:
        s.revoked_at = now
    db.commit()
    return len(active_sessions)


# =========================================================
# OTP GENERATION & VERIFICATION
# =========================================================

def issue_email_otp(
    db: Session,
    email: str,
    purpose: str,
    user: Optional[User] = None,
) -> Tuple[bool, str]:
    """
    Create a single-use hashed OTP for login / password_reset / verify_email.
    Enforces resend cooldown and invalidates prior unconsumed OTPs for same email+purpose.
    Returns (success, status_code).
    """
    norm_email = normalize_email(email)
    now = utcnow()

    # Check resend cooldown
    latest = (
        db.query(EmailOTP)
        .filter(EmailOTP.email == norm_email, EmailOTP.purpose == purpose)
        .order_by(EmailOTP.created_at.desc())
        .first()
    )
    if latest:
        created_utc = _ensure_utc(latest.created_at)
        elapsed = (now - created_utc).total_seconds()
        if elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS:
            return False, f"cooldown:{int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed)}"

    # Invalidate previous active OTPs for same email and purpose
    prev_otps = (
        db.query(EmailOTP)
        .filter(
            EmailOTP.email == norm_email,
            EmailOTP.purpose == purpose,
            EmailOTP.consumed_at.is_(None),
        )
        .all()
    )
    for old_otp in prev_otps:
        old_otp.consumed_at = now

    otp_code = f"{secrets.randbelow(1000000):06d}"
    otp_row = EmailOTP(
        user_id=user.id if user else None,
        email=norm_email,
        otp_hash=hash_otp(norm_email, purpose, otp_code),
        purpose=purpose,
        expires_at=now + timedelta(minutes=settings.OTP_EXPIRY_MINUTES),
        attempts=0,
        max_attempts=settings.OTP_MAX_ATTEMPTS,
    )
    db.add(otp_row)
    db.commit()

    sent, channel = send_otp_email(
        recipient_email=norm_email,
        otp_code=otp_code,
        purpose=purpose,
        full_name=user.full_name if user else "Engineer",
    )
    if not sent:
        otp_row.consumed_at = utcnow()
        db.commit()
        return False, channel

    return True, channel


def verify_email_otp(
    db: Session,
    email: str,
    purpose: str,
    otp_code: str,
) -> Tuple[bool, str, Optional[EmailOTP]]:
    """
    Validate OTP hash, expiry, attempt limit, and single-use flag.
    """
    norm_email = normalize_email(email)
    now = utcnow()

    otp_row = (
        db.query(EmailOTP)
        .filter(
            EmailOTP.email == norm_email,
            EmailOTP.purpose == purpose,
            EmailOTP.consumed_at.is_(None),
        )
        .order_by(EmailOTP.created_at.desc())
        .first()
    )

    if not otp_row:
        return False, "No active verification code found. Please request a new code.", None

    if _ensure_utc(otp_row.expires_at) < now:
        otp_row.consumed_at = now
        db.commit()
        return False, "Verification code has expired. Please request a new code.", None

    if otp_row.attempts >= otp_row.max_attempts:
        otp_row.consumed_at = now
        db.commit()
        return False, "Maximum verification attempts exceeded. Please request a new code.", None

    expected_hash = hash_otp(norm_email, purpose, otp_code)
    if not hmac.compare_digest(expected_hash, otp_row.otp_hash):
        otp_row.attempts += 1
        if otp_row.attempts >= otp_row.max_attempts:
            otp_row.consumed_at = now
        db.commit()
        remaining = max(0, otp_row.max_attempts - otp_row.attempts)
        if remaining == 0:
            return False, "Too many invalid attempts. Code invalidated; request a new one.", None
        return False, f"Invalid verification code. {remaining} attempts remaining.", None

    # Consume immediately so OTP cannot be replayed
    otp_row.consumed_at = now
    db.commit()
    return True, "verified", otp_row


# =========================================================
# BOOTSTRAP ADMIN INITIALIZATION
# =========================================================

def ensure_bootstrap_admin(db: Session) -> None:
    """
    If environment variables BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are provided
    and no users exist in the database, create the initial administrator account securely.
    Never creates an insecure default password.
    """
    if not settings.BOOTSTRAP_ADMIN_EMAIL or not settings.BOOTSTRAP_ADMIN_PASSWORD:
        return

    existing_count = db.query(User).count()
    if existing_count > 0:
        return

    try:
        validate_password_strength(settings.BOOTSTRAP_ADMIN_PASSWORD)
    except ValueError as exc:
        logger.warning("BOOTSTRAP_ADMIN_PASSWORD skipped: %s", exc)
        return

    admin_user = User(
        full_name=settings.BOOTSTRAP_ADMIN_NAME or "Industrial Systems Architect",
        email=normalize_email(settings.BOOTSTRAP_ADMIN_EMAIL),
        password_hash=hash_password(settings.BOOTSTRAP_ADMIN_PASSWORD),
        department="Edge AI & IoT Systems",
        role=ROLE_ADMIN,
        avatar=compute_initials(settings.BOOTSTRAP_ADMIN_NAME or "Administrator"),
        is_active=True,
        is_verified=True,
        is_demo=False,
    )
    db.add(admin_user)
    db.commit()
    logger.info("Bootstrapped initial administrator account: %s", admin_user.email)


# =========================================================
# FASTAPI AUTHENTICATION & RBAC DEPENDENCIES
# =========================================================

def resolve_session_from_cookie(db: Session, raw_token: Optional[str]) -> Optional[UserSession]:
    if not raw_token:
        return None
    token_hash = hash_session_token(raw_token)
    session_row = (
        db.query(UserSession)
        .filter(UserSession.session_token_hash == token_hash)
        .first()
    )
    if not session_row:
        return None
    if session_row.revoked_at is not None:
        return None
    if _ensure_utc(session_row.expires_at) <= utcnow():
        return None
    if not session_row.user or not session_row.user.is_active:
        return None
    return session_row


def get_current_session(
    request: Request,
    db: Session = Depends(get_db),
    session_cookie: Optional[str] = Cookie(default=None, alias=settings.SESSION_COOKIE_NAME),
    x_csrf_token: Optional[str] = Header(default=None, alias="X-CSRF-Token"),
) -> UserSession:
    session_row = resolve_session_from_cookie(db, session_cookie)
    if not session_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required or session expired.",
        )

    # Enforce CSRF verification on all cookie-authenticated mutating HTTP methods
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if not x_csrf_token or not hmac.compare_digest(x_csrf_token, session_row.csrf_token):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid or missing CSRF token.",
            )

    return session_row


def require_user(session_row: UserSession = Depends(get_current_session)) -> User:
    return session_row.user


def require_permission(permission: str):
    def _checker(user: User = Depends(require_user)) -> User:
        if not has_permission(user.role, permission):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions: '{permission}' required.",
            )
        return user

    return _checker


def require_admin(user: User = Depends(require_user)) -> User:
    if user.role != ROLE_ADMIN or user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator authorization required.",
        )
    return user


def verify_esp32_device(
    x_device_key: Optional[str] = Header(default=None, alias="X-Device-Key"),
    authorization: Optional[str] = Header(default=None),
) -> None:
    """
    Separate device-authentication guard for ESP32 / edge gateways posting telemetry.
    Does not use browser session cookies.
    If ESP32_DEVICE_KEY is configured in environment, enforces exact key match.
    """
    configured_key = settings.ESP32_DEVICE_KEY
    if not configured_key:
        if settings.IS_PRODUCTION:
            logger.warning("ESP32_DEVICE_KEY not set in production; telemetry accepted without device key.")
        return

    token = x_device_key
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()

    if not token or not hmac.compare_digest(token, configured_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing ESP32 device credential.",
        )

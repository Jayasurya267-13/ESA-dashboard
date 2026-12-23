"""
Authentication, Session, OTP, Password Recovery, Google OAuth, and Admin User Management Routes.
"""

import hmac
import hashlib
import logging
import secrets
import time
import json
import base64
from typing import List, Optional

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from config.rbac import ROLE_ADMIN, ROLE_ENGINEER, ROLE_OPERATIONS, VALID_ROLES, normalize_role
from config.settings import settings
from db.database import get_db
from db.models import AuditLog, OAuthAccount, User, UserSession
from services.auth_service import (
    clear_session_cookie,
    compute_initials,
    create_user_session,
    get_client_ip,
    get_current_session,
    hash_password,
    issue_email_otp,
    normalize_email,
    record_audit,
    require_admin,
    require_user,
    resolve_session_from_cookie,
    revoke_all_user_sessions,
    serialize_user,
    utcnow,
    validate_password_strength,
    verify_email_otp,
    verify_password,
)
from services.oauth_service import (
    build_google_authorization_url,
    exchange_code_and_verify_user,
    validate_state_cookie,
)
from services.rate_limiter import rate_limiter

logger = logging.getLogger("esa_backend.auth_routes")

router = APIRouter(prefix="/api", tags=["Authentication & User Management"])


# =========================================================
# REQUEST SCHEMAS
# =========================================================

class BootstrapAdminRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    department: str = Field(default="Edge AI & IoT Systems", min_length=2, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = False


class OtpRequestSchema(BaseModel):
    email: EmailStr


class OtpVerifyLoginSchema(BaseModel):
    email: EmailStr
    otp_code: str = Field(..., min_length=4, max_length=12)
    remember_me: bool = False


class ForgotPasswordVerifySchema(BaseModel):
    email: EmailStr
    otp_code: str = Field(..., min_length=4, max_length=12)


class ForgotPasswordResetSchema(BaseModel):
    email: EmailStr
    new_password: str = Field(..., min_length=8, max_length=128)
    otp_code: Optional[str] = None
    reset_token: Optional[str] = None


class ProfileUpdateSchema(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    department: str = Field(..., min_length=2, max_length=120)
    shift: str = Field(default="Shift A (07:00 - 15:30)", min_length=2, max_length=64)


class ChangePasswordSchema(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class DemoLoginSchema(BaseModel):
    role: str = Field(default="engineer")


class AdminCreateUserSchema(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    department: str = Field(..., min_length=2, max_length=120)
    role: str
    is_active: bool = True
    shift: str = Field(default="Shift A (07:00 - 15:30)", max_length=64)


class AdminUpdateUserSchema(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    department: Optional[str] = Field(None, min_length=2, max_length=120)
    role: Optional[str] = None
    is_active: Optional[bool] = None
    is_verified: Optional[bool] = None
    shift: Optional[str] = Field(None, max_length=64)


class AdminResetPasswordSchema(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)


# =========================================================
# RESET TOKEN HELPERS (For 2-step OTP Verify -> Password Reset UI)
# =========================================================

def _create_reset_token(email: str) -> str:
    payload = {
        "email": normalize_email(email),
        "purpose": "password_reset_verified",
        "nonce": secrets.token_hex(8),
        "exp": int(time.time()) + 300,  # 5 minutes
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(settings.SECRET_KEY.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_reset_token(token: str, expected_email: str) -> bool:
    if not token or "." not in token:
        return False
    try:
        b64, sig = token.split(".", 1)
        expected_sig = hmac.new(
            settings.SECRET_KEY.encode("utf-8"), b64.encode("ascii"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return False
        padded = b64 + "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if payload.get("purpose") != "password_reset_verified":
            return False
        if payload.get("email") != normalize_email(expected_email):
            return False
        if payload.get("exp", 0) < time.time():
            return False
        return True
    except Exception:
        return False


# =========================================================
# 1. PROVIDERS & INITIAL ADMIN BOOTSTRAP
# =========================================================

@router.get("/auth/providers")
def get_auth_providers(db: Session = Depends(get_db)):
    """Public capability metadata for login UI (never exposes secrets)."""
    total_users = db.query(User).count()
    return {
        "needs_setup": total_users == 0,
        "google_enabled": settings.google_oauth_configured,
        "smtp_enabled": settings.smtp_configured,
        "dev_console_otp": (not settings.IS_PRODUCTION) and (not settings.smtp_configured),
        "demo_enabled": settings.ENABLE_DEMO_ACCESS and (not settings.IS_PRODUCTION),
        "roles": VALID_ROLES,
    }


@router.post("/auth/bootstrap", status_code=status.HTTP_201_CREATED)
def bootstrap_first_admin(
    payload: BootstrapAdminRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    One-time initial installation administrator setup.
    Automatically locked once any user account exists in the database.
    """
    if db.query(User).count() > 0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="System bootstrap is already complete. Contact an administrator.",
        )

    try:
        validate_password_strength(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    norm_email = normalize_email(payload.email)
    admin_user = User(
        full_name=payload.full_name.strip(),
        email=norm_email,
        password_hash=hash_password(payload.password),
        department=payload.department.strip(),
        role=ROLE_ADMIN,
        avatar=compute_initials(payload.full_name),
        is_active=True,
        is_verified=True,
        is_demo=False,
    )
    db.add(admin_user)
    db.commit()
    db.refresh(admin_user)

    _, csrf_token = create_user_session(db, admin_user, response, remember_me=True, request=request)
    record_audit(
        db,
        action="bootstrap_admin",
        user_id=admin_user.id,
        actor_email=admin_user.email,
        target=admin_user.email,
        ip_address=get_client_ip(request),
    )

    return {
        "message": "Initial administrator account created and signed in.",
        "user": serialize_user(admin_user),
        "csrf_token": csrf_token,
    }


# =========================================================
# 2. EMAIL + PASSWORD LOGIN & SESSION MANAGEMENT
# =========================================================

@router.post("/auth/login")
def login_with_password(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    norm_email = normalize_email(payload.email)

    allowed_ip, wait_ip = rate_limiter.check_and_record("login_ip", ip, max_requests=20, window_seconds=300)
    if not allowed_ip:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many login attempts from this address. Try again in {wait_ip}s.",
        )

    allowed_email, wait_email = rate_limiter.check_and_record("login_email", norm_email, max_requests=8, window_seconds=300)
    if not allowed_email:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Account temporarily throttled due to repeated login attempts. Try again in {wait_email}s.",
        )

    user = db.query(User).filter(User.email == norm_email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit(
            db,
            action="login_password",
            status_text="failed",
            actor_email=norm_email,
            ip_address=ip,
            detail="Invalid credentials",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email address or password.",
        )

    if not user.is_active:
        record_audit(
            db,
            action="login_password",
            status_text="blocked_inactive",
            user_id=user.id,
            actor_email=user.email,
            ip_address=ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated by an administrator.",
        )

    rate_limiter.reset("login_email", norm_email)
    _, csrf_token = create_user_session(db, user, response, remember_me=payload.remember_me, request=request)
    record_audit(
        db,
        action="login_password",
        status_text="success",
        user_id=user.id,
        actor_email=user.email,
        ip_address=ip,
    )

    return {
        "user": serialize_user(user),
        "csrf_token": csrf_token,
    }


@router.get("/auth/me")
def get_current_authenticated_user(
    db: Session = Depends(get_db),
    session_cookie: Optional[str] = Cookie(default=None, alias=settings.SESSION_COOKIE_NAME),
):
    """Verify server-side session cookie and restore user + CSRF token."""
    session_row = resolve_session_from_cookie(db, session_cookie)
    if not session_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is invalid or expired.",
        )

    return {
        "user": serialize_user(session_row.user),
        "csrf_token": session_row.csrf_token,
    }


@router.post("/auth/logout")
def logout_current_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    session_row: UserSession = Depends(get_current_session),
):
    session_row.revoked_at = utcnow()
    db.commit()
    clear_session_cookie(response)
    record_audit(
        db,
        action="logout",
        user_id=session_row.user_id,
        actor_email=session_row.user.email if session_row.user else None,
        ip_address=get_client_ip(request),
    )
    return {"message": "Signed out cleanly."}


# =========================================================
# 3. EMAIL OTP LOGIN
# =========================================================

@router.post("/auth/otp/request")
def request_login_otp(
    payload: OtpRequestSchema,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    norm_email = normalize_email(payload.email)

    allowed, wait = rate_limiter.check_and_record("otp_req", f"{ip}:{norm_email}", max_requests=5, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many OTP requests. Please wait {wait} seconds.",
        )

    if settings.IS_PRODUCTION and not settings.smtp_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email OTP service is not configured on this server (missing SMTP settings).",
        )

    user = db.query(User).filter(User.email == norm_email).first()
    if user and user.is_active:
        ok, status_msg = issue_email_otp(db, norm_email, purpose="login", user=user)
        if not ok:
            if status_msg.startswith("cooldown:"):
                secs = status_msg.split(":", 1)[1]
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Please wait {secs}s before requesting another code.",
                )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Unable to dispatch OTP email right now. Please contact administrator.",
            )
        record_audit(db, action="otp_login_requested", user_id=user.id, actor_email=norm_email, ip_address=ip)

    return {
        "message": "If an active registered account matches that email, a one-time verification code has been sent."
    }


@router.post("/auth/otp/verify")
def verify_login_otp(
    payload: OtpVerifyLoginSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    norm_email = normalize_email(payload.email)

    allowed, wait = rate_limiter.check_and_record("otp_verify", f"{ip}:{norm_email}", max_requests=15, window_seconds=300)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many OTP verification attempts. Try again in {wait}s.",
        )

    ok, msg, _ = verify_email_otp(db, norm_email, purpose="login", otp_code=payload.otp_code)
    if not ok:
        record_audit(db, action="otp_login_verify", status_text="failed", actor_email=norm_email, ip_address=ip, detail=msg)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=msg)

    user = db.query(User).filter(User.email == norm_email).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is unavailable or deactivated.",
        )

    user.is_verified = True
    _, csrf_token = create_user_session(db, user, response, remember_me=payload.remember_me, request=request)
    record_audit(db, action="otp_login_verify", status_text="success", user_id=user.id, actor_email=user.email, ip_address=ip)

    return {
        "user": serialize_user(user),
        "csrf_token": csrf_token,
    }


# =========================================================
# 4. FORGOT PASSWORD & RECOVERY WORKFLOW
# =========================================================

@router.post("/auth/forgot-password/request")
def request_password_reset(
    payload: OtpRequestSchema,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    norm_email = normalize_email(payload.email)

    allowed, wait = rate_limiter.check_and_record("pwd_reset_req", f"{ip}:{norm_email}", max_requests=5, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many password reset requests. Please wait {wait} seconds.",
        )

    if settings.IS_PRODUCTION and not settings.smtp_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email delivery is not configured on this server (missing SMTP settings).",
        )

    user = db.query(User).filter(User.email == norm_email).first()
    if user and user.is_active:
        ok, status_msg = issue_email_otp(db, norm_email, purpose="password_reset", user=user)
        if not ok and status_msg.startswith("cooldown:"):
            secs = status_msg.split(":", 1)[1]
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {secs}s before requesting another reset code.",
            )
        elif not ok:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Unable to send password reset code.",
            )
        record_audit(db, action="password_reset_requested", user_id=user.id, actor_email=norm_email, ip_address=ip)

    return {
        "message": "If an eligible account exists for this email address, a password reset OTP has been sent."
    }


@router.post("/auth/forgot-password/verify")
def verify_password_reset_otp(
    payload: ForgotPasswordVerifySchema,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    norm_email = normalize_email(payload.email)

    ok, msg, _ = verify_email_otp(db, norm_email, purpose="password_reset", otp_code=payload.otp_code)
    if not ok:
        record_audit(db, action="password_reset_otp_verify", status_text="failed", actor_email=norm_email, ip_address=ip)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)

    reset_token = _create_reset_token(norm_email)
    return {
        "verified": True,
        "reset_token": reset_token,
        "message": "OTP verified. You may now set your new password.",
    }


@router.post("/auth/forgot-password/reset")
def complete_password_reset(
    payload: ForgotPasswordResetSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    norm_email = normalize_email(payload.email)

    try:
        validate_password_strength(payload.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    # Authorize via short-lived verified reset_token OR direct single-use OTP code
    authorized = False
    if payload.reset_token:
        authorized = _verify_reset_token(payload.reset_token, norm_email)
        if not authorized:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Reset session expired or invalid. Please verify a fresh OTP code.",
            )
    elif payload.otp_code:
        ok, msg, _ = verify_email_otp(db, norm_email, purpose="password_reset", otp_code=payload.otp_code)
        if not ok:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)
        authorized = True
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code or reset token is required.",
        )

    if not authorized:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unauthorized password reset.")

    user = db.query(User).filter(User.email == norm_email).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unable to complete password reset.")

    user.password_hash = hash_password(payload.new_password)
    user.is_verified = True
    db.commit()

    # Revoke all existing sessions for security and clear current cookie
    revoked_count = revoke_all_user_sessions(db, user.id)
    clear_session_cookie(response)
    record_audit(
        db,
        action="password_reset_completed",
        user_id=user.id,
        actor_email=user.email,
        ip_address=ip,
        detail=f"Revoked {revoked_count} existing sessions",
    )

    return {
        "message": "Password updated successfully. Existing sessions have been revoked. Please sign in with your new password."
    }


# =========================================================
# 5. GOOGLE OAUTH 2.0 LOGIN
# =========================================================

@router.get("/auth/google/login")
def google_oauth_start(
    format: Optional[str] = Query(default=None),
):
    if not settings.google_oauth_configured:
        msg = "Google Sign-In is not configured on the backend (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)."
        if format == "json":
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=msg)
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/#/login?auth_error=google_not_configured")

    auth_url, state_cookie = build_google_authorization_url()
    if format == "json":
        resp = Response(
            content=json.dumps({"auth_url": auth_url}),
            media_type="application/json",
        )
    else:
        resp = RedirectResponse(url=auth_url, status_code=status.HTTP_302_FOUND)

    resp.set_cookie(
        key=settings.OAUTH_STATE_COOKIE_NAME,
        value=state_cookie,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        max_age=600,
        path="/",
    )
    return resp


@router.get("/auth/google/callback")
async def google_oauth_callback(
    request: Request,
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
    oauth_state_cookie: Optional[str] = Cookie(default=None, alias=settings.OAUTH_STATE_COOKIE_NAME),
    db: Session = Depends(get_db),
):
    if error or not code:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/#/login?auth_error=google_cancelled")

    expected_nonce = validate_state_cookie(oauth_state_cookie, state)
    if not expected_nonce:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/#/login?auth_error=google_state_invalid")

    try:
        google_profile = await exchange_code_and_verify_user(code, expected_nonce)
    except Exception as exc:
        logger.warning("Google OAuth verification failed: %s", exc)
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/#/login?auth_error=google_verify_failed")

    sub = google_profile["sub"]
    email = google_profile["email"]
    ip = get_client_ip(request)

    oauth_link = (
        db.query(OAuthAccount)
        .filter(OAuthAccount.provider == "google", OAuthAccount.provider_user_id == sub)
        .first()
    )
    user = oauth_link.user if oauth_link else db.query(User).filter(User.email == email).first()

    # Admin-controlled registration: reject unknown Google emails instead of opening public self-signup
    if not user:
        record_audit(db, action="google_oauth_login", status_text="rejected_unregistered", actor_email=email, ip_address=ip)
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/#/login?auth_error=account_not_registered")

    if not user.is_active:
        record_audit(db, action="google_oauth_login", status_text="rejected_inactive", user_id=user.id, actor_email=user.email, ip_address=ip)
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/#/login?auth_error=account_inactive")

    if not oauth_link:
        db.add(OAuthAccount(user_id=user.id, provider="google", provider_user_id=sub))
    user.is_verified = True
    db.commit()

    redirect_resp = RedirectResponse(url=f"{settings.FRONTEND_URL}/#/dashboard", status_code=status.HTTP_302_FOUND)
    create_user_session(db, user, redirect_resp, remember_me=True, request=request)
    redirect_resp.delete_cookie(key=settings.OAUTH_STATE_COOKIE_NAME, path="/")
    record_audit(db, action="google_oauth_login", status_text="success", user_id=user.id, actor_email=user.email, ip_address=ip)
    return redirect_resp


# =========================================================
# 6. CONTROLLED DEMO ACCESS (STRICTLY NON-PROD / NON-ADMIN)
# =========================================================

@router.post("/auth/demo-login")
def controlled_demo_login(
    payload: DemoLoginSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    if settings.IS_PRODUCTION or not settings.ENABLE_DEMO_ACCESS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo login is disabled in this environment.",
        )

    role_req = payload.role.strip().lower()
    if role_req == "operator":
        demo_email = "demo-operator@esa.local"
        demo_name = "Demo Operations Viewer"
        demo_role = ROLE_OPERATIONS
        demo_dept = "Simulation Floor B"
    else:
        demo_email = "demo-engineer@esa.local"
        demo_name = "Demo Reliability Engineer"
        demo_role = ROLE_ENGINEER
        demo_dept = "Demo Diagnostics"

    demo_user = db.query(User).filter(User.email == demo_email).first()
    if not demo_user:
        demo_user = User(
            full_name=demo_name,
            email=demo_email,
            password_hash=None,
            department=demo_dept,
            role=demo_role,
            avatar=compute_initials(demo_name),
            is_active=True,
            is_verified=True,
            is_demo=True,
        )
        db.add(demo_user)
        db.commit()
        db.refresh(demo_user)

    _, csrf_token = create_user_session(db, demo_user, response, remember_me=False, request=request)
    record_audit(
        db,
        action="demo_login",
        user_id=demo_user.id,
        actor_email=demo_user.email,
        ip_address=get_client_ip(request),
    )
    return {
        "user": serialize_user(demo_user),
        "csrf_token": csrf_token,
    }


# =========================================================
# 7. SELF-SERVICE PROFILE & PASSWORD UPDATE (NO ROLE CHANGE)
# =========================================================

@router.put("/auth/profile")
def update_own_profile(
    payload: ProfileUpdateSchema,
    request: Request,
    db: Session = Depends(get_db),
    session_row: UserSession = Depends(get_current_session),
):
    user = session_row.user
    if user.is_demo:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Demo account profiles are read-only.")

    # Users cannot update role, email, is_active, or is_verified here
    user.full_name = payload.full_name.strip()
    user.department = payload.department.strip()
    user.shift = payload.shift.strip()
    user.avatar = compute_initials(user.full_name)
    db.commit()
    db.refresh(user)

    record_audit(db, action="profile_update", user_id=user.id, actor_email=user.email, ip_address=get_client_ip(request))
    return {"user": serialize_user(user)}


@router.post("/auth/change-password")
def change_own_password(
    payload: ChangePasswordSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    session_row: UserSession = Depends(get_current_session),
):
    user = session_row.user
    if user.is_demo:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Demo account cannot change password.")

    if user.password_hash and not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect.")

    try:
        validate_password_strength(payload.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    user.password_hash = hash_password(payload.new_password)
    db.commit()

    revoke_all_user_sessions(db, user.id)
    _, csrf_token = create_user_session(db, user, response, remember_me=session_row.remember_me, request=request)
    record_audit(db, action="change_password", user_id=user.id, actor_email=user.email, ip_address=get_client_ip(request))

    return {
        "message": "Password changed successfully. Other sessions have been revoked.",
        "csrf_token": csrf_token,
    }


# =========================================================
# 8. ADMIN-CONTROLLED USER MANAGEMENT (/api/admin/users)
# =========================================================

@router.get("/admin/users")
def admin_list_users(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    users = db.query(User).order_by(User.created_at.desc()).all()
    return [serialize_user(u) for u in users]


@router.post("/admin/users", status_code=status.HTTP_201_CREATED)
def admin_create_user(
    payload: AdminCreateUserSchema,
    request: Request,
    db: Session = Depends(get_db),
    session_row: UserSession = Depends(get_current_session),
    admin: User = Depends(require_admin),
):
    norm_email = normalize_email(payload.email)
    if db.query(User).filter(User.email == norm_email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email address already exists.",
        )

    try:
        canonical_role = normalize_role(payload.role)
        validate_password_strength(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    new_user = User(
        full_name=payload.full_name.strip(),
        email=norm_email,
        password_hash=hash_password(payload.password),
        department=payload.department.strip(),
        role=canonical_role,
        avatar=compute_initials(payload.full_name),
        shift=payload.shift.strip(),
        is_active=payload.is_active,
        is_verified=True,
        is_demo=False,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    record_audit(
        db,
        action="admin_create_user",
        user_id=admin.id,
        actor_email=admin.email,
        target=f"{new_user.email} ({canonical_role})",
        ip_address=get_client_ip(request),
    )
    return serialize_user(new_user)


@router.put("/admin/users/{user_id}")
def admin_update_user(
    user_id: int,
    payload: AdminUpdateUserSchema,
    request: Request,
    db: Session = Depends(get_db),
    _session_row: UserSession = Depends(get_current_session),
    admin: User = Depends(require_admin),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
        target.avatar = compute_initials(target.full_name)
    if payload.department is not None:
        target.department = payload.department.strip()
    if payload.shift is not None:
        target.shift = payload.shift.strip()
    if payload.is_verified is not None:
        target.is_verified = payload.is_verified

    if payload.role is not None:
        try:
            new_role = normalize_role(payload.role)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        if target.id == admin.id and new_role != ROLE_ADMIN:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Administrators cannot demote their own active account.",
            )
        target.role = new_role

    if payload.is_active is not None:
        if target.id == admin.id and not payload.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Administrators cannot deactivate their own account.",
            )
        target.is_active = payload.is_active
        if not payload.is_active:
            revoke_all_user_sessions(db, target.id)

    db.commit()
    db.refresh(target)
    record_audit(
        db,
        action="admin_update_user",
        user_id=admin.id,
        actor_email=admin.email,
        target=target.email,
        ip_address=get_client_ip(request),
    )
    return serialize_user(target)


@router.post("/admin/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: int,
    payload: AdminResetPasswordSchema,
    request: Request,
    db: Session = Depends(get_db),
    _session_row: UserSession = Depends(get_current_session),
    admin: User = Depends(require_admin),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    try:
        validate_password_strength(payload.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    target.password_hash = hash_password(payload.new_password)
    db.commit()
    revoked = revoke_all_user_sessions(db, target.id)

    record_audit(
        db,
        action="admin_reset_password",
        user_id=admin.id,
        actor_email=admin.email,
        target=target.email,
        ip_address=get_client_ip(request),
        detail=f"Revoked {revoked} sessions",
    )
    return {"message": f"Password updated for {target.email} and {revoked} active session(s) revoked."}


@router.post("/admin/users/{user_id}/revoke-sessions")
def admin_revoke_sessions(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _session_row: UserSession = Depends(get_current_session),
    admin: User = Depends(require_admin),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    revoked = revoke_all_user_sessions(db, target.id)
    record_audit(
        db,
        action="admin_revoke_sessions",
        user_id=admin.id,
        actor_email=admin.email,
        target=target.email,
        ip_address=get_client_ip(request),
        detail=f"Revoked {revoked} sessions",
    )
    return {"message": f"Revoked {revoked} active session(s) for {target.email}."}


@router.delete("/admin/users/{user_id}")
def admin_delete_user(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _session_row: UserSession = Depends(get_current_session),
    admin: User = Depends(require_admin),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if target.id == admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete your own active account.")

    if target.role == ROLE_ADMIN:
        other_active_admins = (
            db.query(User)
            .filter(User.role == ROLE_ADMIN, User.is_active.is_(True), User.id != target.id)
            .count()
        )
        if other_active_admins == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete the last active Administrator account.",
            )

    target_email = target.email
    db.delete(target)
    db.commit()

    record_audit(
        db,
        action="admin_delete_user",
        user_id=admin.id,
        actor_email=admin.email,
        target=target_email,
        ip_address=get_client_ip(request),
    )
    return {"message": f"Deleted user account {target_email}."}


@router.get("/admin/audit-logs")
def admin_get_audit_logs(
    limit: int = Query(default=40, ge=1, le=200),
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "actor_email": r.actor_email,
            "action": r.action,
            "target": r.target,
            "status": r.status,
            "ip_address": r.ip_address,
            "detail": r.detail,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]

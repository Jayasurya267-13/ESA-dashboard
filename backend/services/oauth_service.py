"""
Google OAuth 2.0 Authorization Code Flow Service for ESA Dashboard.
Implements cryptographic state and nonce validation, code exchange, and ID token verification.
Never simulates OAuth login if credentials are absent.
"""

import hashlib
import hmac
import json
import base64
import secrets
import time
from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlencode

import httpx

from config.settings import settings

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


def _sign_blob(data: Dict[str, Any]) -> str:
    raw = json.dumps(data, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(settings.SECRET_KEY.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_blob(token: str) -> Optional[Dict[str, Any]]:
    if not token or "." not in token:
        return None
    try:
        b64, sig = token.split(".", 1)
        expected_sig = hmac.new(
            settings.SECRET_KEY.encode("utf-8"), b64.encode("ascii"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = b64 + "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if payload.get("exp", 0) < time.time():
            return None
        return payload
    except Exception:
        return None


def build_google_authorization_url() -> Tuple[str, str]:
    """
    Create Google OAuth authorization redirect URL and signed state/nonce cookie token.
    """
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)

    cookie_payload = {
        "state": state,
        "nonce": nonce,
        "exp": int(time.time()) + 600,
    }
    signed_cookie = _sign_blob(cookie_payload)

    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "access_type": "online",
        "prompt": "select_account",
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}", signed_cookie


def validate_state_cookie(cookie_value: Optional[str], returned_state: Optional[str]) -> Optional[str]:
    """
    Verify signed state cookie matches OAuth callback state parameter.
    Returns expected nonce if valid, else None.
    """
    if not cookie_value or not returned_state:
        return None
    payload = _verify_blob(cookie_value)
    if not payload:
        return None
    if not hmac.compare_digest(payload.get("state", ""), returned_state):
        return None
    return payload.get("nonce")


async def exchange_code_and_verify_user(code: str, expected_nonce: str) -> Dict[str, Any]:
    """
    Exchange authorization code for Google tokens and verify ID token claims including nonce & audience.
    """
    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": settings.GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise ValueError("Google token exchange failed.")

        token_data = token_resp.json()
        id_token = token_data.get("id_token")
        if not id_token:
            raise ValueError("Missing id_token in Google OAuth response.")

        info_resp = await client.get(GOOGLE_TOKENINFO_URL, params={"id_token": id_token})
        if info_resp.status_code != 200:
            raise ValueError("Failed to verify Google ID token.")

        claims = info_resp.json()

    if claims.get("aud") != settings.GOOGLE_CLIENT_ID:
        raise ValueError("Google token audience mismatch.")
    if claims.get("iss") not in ("https://accounts.google.com", "accounts.google.com"):
        raise ValueError("Invalid Google token issuer.")
    if str(claims.get("email_verified", "")).lower() != "true":
        raise ValueError("Google account email is not verified.")

    token_nonce = claims.get("nonce", "")
    if not token_nonce or not hmac.compare_digest(token_nonce, expected_nonce):
        raise ValueError("Google OAuth nonce validation failed.")

    return {
        "sub": claims["sub"],
        "email": claims["email"].strip().lower(),
        "name": claims.get("name") or claims["email"].split("@")[0],
    }

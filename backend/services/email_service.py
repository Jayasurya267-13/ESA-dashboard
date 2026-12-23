"""
SMTP Email Delivery Service for ESA Predictive Maintenance System.
Sends cryptographically generated OTP codes for passwordless sign-in and password reset.
Uses environment-based configuration exclusively. Never hardcodes credentials.
"""

import logging
import smtplib
from email.message import EmailMessage
from typing import Tuple

from config.settings import settings

logger = logging.getLogger("esa_backend.email")


def send_otp_email(recipient_email: str, otp_code: str, purpose: str, full_name: str = "User") -> Tuple[bool, str]:
    """
    Deliver a single-use OTP code via configured SMTP server.
    Returns (success, delivery_channel_message).
    """
    purpose_label = {
        "login": "Sign-In Verification",
        "password_reset": "Password Reset Verification",
        "verify_email": "Account Email Verification",
    }.get(purpose, "Security Verification")

    if not settings.smtp_configured:
        if not settings.IS_PRODUCTION:
            # Local development convenience ONLY — OTP is logged to server terminal, never returned in API JSON
            logger.warning(
                "[DEV-ONLY SMTP NOT CONFIGURED] OTP for %s (%s): %s (expires in %d min)",
                recipient_email,
                purpose,
                otp_code,
                settings.OTP_EXPIRY_MINUTES,
            )
            return True, "dev_console"
        logger.error("SMTP is not configured in production environment; cannot send OTP email to %s", recipient_email)
        return False, "smtp_not_configured"

    subject = f"ESA Dashboard — {purpose_label} Code"
    body = (
        f"Hello {full_name},\n\n"
        f"Your one-time verification code for {purpose_label} is:\n\n"
        f"    {otp_code}\n\n"
        f"This code expires in {settings.OTP_EXPIRY_MINUTES} minutes and can only be used once.\n"
        f"If you did not request this code, please ignore this email and contact your plant administrator.\n\n"
        f"— ESA Edge AI Predictive Maintenance Platform"
    )

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.SMTP_FROM_EMAIL
    msg["To"] = recipient_email
    msg.set_content(body)

    try:
        if settings.SMTP_USE_TLS:
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                server.send_message(msg)
        else:
            with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
                if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                server.send_message(msg)

        logger.info("Sent %s OTP email via SMTP to %s", purpose, recipient_email)
        return True, "smtp"
    except Exception as exc:
        logger.error("Failed to send OTP email via SMTP to %s: %s", recipient_email, exc)
        return False, "smtp_error"

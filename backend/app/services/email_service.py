import requests
from app.core.config import settings


def verification_mail_configured() -> bool:
    """False means a verification email could never reach anyone."""
    return bool(settings.EMAILJS_SERVICE_ID and settings.EMAILJS_TEMPLATE_ID and settings.EMAILJS_PUBLIC_KEY)


def _verification_link(token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={token}"


def _print_fallback(to_email: str, token: str) -> None:
    print("\n" + "=" * 50)
    print(f"VERIFICATION LINK FOR {to_email}:")
    print(_verification_link(token))
    print("=" * 50 + "\n")


def send_verification_email(to_email: str, token: str):
    link = _verification_link(token)

    # EmailJS is optional; without credentials the link just goes to the console.
    if not settings.EMAILJS_SERVICE_ID or not settings.EMAILJS_TEMPLATE_ID or not settings.EMAILJS_PUBLIC_KEY:
        print("\n" + "=" * 50)
        print("EmailJS Credentials not configured.")
        print(f"VERIFICATION LINK FOR {to_email}:")
        print(link)
        print("=" * 50 + "\n")
        return

    url = "https://api.emailjs.com/api/v1.0/email/send"
    payload = {
        "service_id": settings.EMAILJS_SERVICE_ID,
        "template_id": settings.EMAILJS_TEMPLATE_ID,
        "user_id": settings.EMAILJS_PUBLIC_KEY,
        "accessToken": settings.EMAILJS_PRIVATE_KEY,
        "template_params": {
            "to_email": to_email,
            "verification_link": link
        }
    }

    try:
        response = requests.post(url, json=payload, timeout=20)
        response.raise_for_status()
        print(f"Successfully sent verification email to {to_email} via EmailJS")
    except Exception as e:
        print(f"Failed to send email via EmailJS to {to_email}: {e}")
        if hasattr(e, 'response') and e.response is not None:
            print(f"EmailJS Error Response: {e.response.text}")
        _print_fallback(to_email, token)

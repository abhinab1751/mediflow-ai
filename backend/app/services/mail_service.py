"""Sends emails with the SMTP settings in .env, or to the test inbox."""

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

from backend.app.core.config import get_settings


def connect() -> smtplib.SMTP:
    settings = get_settings()
    # "mail" is the test inbox's name inside Docker. From this computer it is 127.0.0.1.
    host = "127.0.0.1" if settings.smtp_host == "mail" else settings.smtp_host
    if settings.smtp_port == 465:
        server = smtplib.SMTP_SSL(host, 465, timeout=15, context=ssl.create_default_context())
    else:
        server = smtplib.SMTP(host, settings.smtp_port, timeout=15)
    try:
        if settings.smtp_user:
            if settings.smtp_port != 465:
                server.starttls(context=ssl.create_default_context())
            server.login(settings.smtp_user, settings.smtp_password.get_secret_value())
    except Exception:
        server.close()
        raise
    return server


def send(server: smtplib.SMTP, to: str, subject: str, body: str) -> None:
    sender = get_settings().smtp_from
    message = EmailMessage()
    message["From"] = formataddr(("MediFlow", sender))
    message["To"] = to
    message["Subject"] = subject
    message["Date"] = formatdate()
    message["Message-ID"] = make_msgid(domain=sender.rsplit("@", 1)[-1])
    message["Auto-Submitted"] = "auto-generated"  # asks other programs not to answer
    message.set_content(body)
    server.send_message(message)

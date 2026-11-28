import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.config import Settings

log = logging.getLogger(__name__)


class SmtpMailer:
    def __init__(self, settings: Settings):
        self.s = settings

    def send_reset(self, email: str, token: str) -> None:
        msg = EmailMessage()
        msg["Subject"] = "Smart Engineer - بازیابی حساب"
        msg["From"] = self.s.mail_from
        msg["To"] = email
        # the token is placed after "#" so that web servers do not log it
        msg.set_content(f"برای تعیین رمز جدید (تا ۳۰ دقیقه):\n{self.s.reset_url}#token={token}\n")
        try:
            with smtplib.SMTP(self.s.smtp_host, self.s.smtp_port, timeout=20) as smtp:
                smtp.starttls(context=ssl.create_default_context())
                if self.s.smtp_user:
                    smtp.login(self.s.smtp_user, self.s.smtp_password or "")
                smtp.send_message(msg)
        except (OSError, smtplib.SMTPException):
            log.exception("password reset email could not be sent")


def build_mailer(settings: Settings) -> SmtpMailer | None:
    if settings.smtp_host and settings.mail_from and settings.reset_url:
        return SmtpMailer(settings)
    return None

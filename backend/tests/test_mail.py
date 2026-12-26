"""Kiểm tra nội dung và vận chuyển thư; không gọi mạng hay database."""
import json
from unittest.mock import MagicMock, Mock

import httpx
import pytest

from app.errors import ApiError
from app.services import mail


@pytest.fixture(autouse=True)
def mail_settings(monkeypatch, tmp_path):
    monkeypatch.setattr(mail.settings, "gmail_user", "")
    monkeypatch.setattr(mail.settings, "gmail_app_password", "")
    monkeypatch.setattr(mail.settings, "resend_api_key", "test-key")
    monkeypatch.setattr(mail.settings, "mail_from", "Nola2Hand <no-reply@example.com>")
    monkeypatch.setattr(mail.settings, "client_url", "https://shop.example.com/")
    monkeypatch.setattr(mail.settings, "app_url", "https://api.example.com")
    monkeypatch.setattr(mail.settings, "node_env", "development")
    monkeypatch.setattr(mail, "LOCAL_OUTBOX", tmp_path / "mail")


@pytest.mark.parametrize("purpose,path", [("verify", "verify"), ("reset", "reset")])
@pytest.mark.parametrize("recipient", ["tthhaannhh06032005@gmail.com", "buyer@example.com"])
def test_gui_dung_nguoi_va_link_frontend(monkeypatch, purpose, path, recipient):
    post = Mock(return_value=httpx.Response(200, json={"id": "test-email"}))
    monkeypatch.setattr(mail.httpx, "post", post)
    assert mail.send_account_email(recipient, purpose, "a" * 64, "123456") == "EMAIL"
    assert mail.email_mode() == "EMAIL"
    post.assert_called_once()
    assert post.call_args.args == ("https://api.resend.com/emails",)
    payload = post.call_args.kwargs["json"]
    assert payload["to"] == [recipient]
    assert payload["from"] == mail.settings.mail_from
    assert f"https://shop.example.com/#/{path}/{'a' * 64}" in payload["text"]
    assert "https://api.example.com" not in payload["text"]
    assert "123456" in payload["text"]


@pytest.mark.parametrize("status", [403, 429, 500])
def test_loi_resend_khong_bao_da_gui(monkeypatch, status):
    monkeypatch.setattr(mail.httpx, "post", Mock(return_value=httpx.Response(status)))
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503
    assert not mail.LOCAL_OUTBOX.exists()


def test_resend_gioi_han_gui_thu_bao_can_xac_minh_ten_mien(monkeypatch):
    response = httpx.Response(403, json={
        "name": "validation_error",
        "message": "You can only send testing emails to your own email address (owner@example.com).",
    })
    monkeypatch.setattr(mail.httpx, "post", Mock(return_value=response))
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503
    assert "xác minh tên miền" in error.value.message
    assert "owner@example.com" not in error.value.message


@pytest.mark.parametrize("body", [{"message": "private-provider-details"}, ["private-provider-details"]])
def test_loi_khac_khong_lo_phan_hoi_resend(monkeypatch, body):
    monkeypatch.setattr(mail.httpx, "post", Mock(return_value=httpx.Response(403, json=body)))
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.message == "Dịch vụ email chưa gửi được thư"


def test_timeout_khong_bao_da_gui(monkeypatch):
    monkeypatch.setattr(mail.httpx, "post", Mock(side_effect=httpx.ReadTimeout("timeout")))
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503


def test_thieu_cau_hinh_chi_luu_local_trong_development(monkeypatch):
    monkeypatch.setattr(mail.settings, "resend_api_key", "")
    post = Mock()
    monkeypatch.setattr(mail.httpx, "post", post)
    assert mail.email_mode() == "LOCAL_OUTBOX"
    assert mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456") == "LOCAL_OUTBOX"
    file, = mail.LOCAL_OUTBOX.glob("*.json")
    assert json.loads(file.read_text())["to"] == "buyer@example.com"
    assert file.stat().st_mode & 0o777 == 0o600
    monkeypatch.setattr(mail.settings, "node_env", "production")
    assert mail.email_mode() == "UNAVAILABLE"
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503
    post.assert_not_called()


@pytest.mark.parametrize("purpose,path", [("verify", "verify"), ("reset", "reset")])
def test_gmail_smtp_gui_dung_nguoi_va_noi_dung(monkeypatch, purpose, path):
    monkeypatch.setattr(mail.settings, "gmail_user", "sender@gmail.com")
    monkeypatch.setattr(mail.settings, "gmail_app_password", "abcd efgh ijkl mnop")
    connection = MagicMock()
    factory = Mock(return_value=connection)
    post = Mock()
    monkeypatch.setattr(mail.smtplib, "SMTP_SSL", factory)
    monkeypatch.setattr(mail.httpx, "post", post)
    assert mail.email_mode() == "EMAIL"
    assert mail.send_account_email("buyer@example.com", purpose, "a" * 64, "123456") == "EMAIL"
    assert factory.call_args.args == ("smtp.gmail.com", 465)
    context = factory.call_args.kwargs["context"]
    assert context.check_hostname and context.verify_mode == mail.ssl.CERT_REQUIRED
    smtp = connection.__enter__.return_value
    smtp.login.assert_called_once_with("sender@gmail.com", "abcdefghijklmnop")
    smtp.send_message.assert_called_once()
    message = smtp.send_message.call_args.args[0]
    assert message["To"] == "buyer@example.com"
    assert message["From"] == "Nola2Hand <sender@gmail.com>"
    assert "123456" in message.get_content()
    assert f"https://shop.example.com/#/{path}/{'a' * 64}" in message.get_content()
    post.assert_not_called()


def test_gmail_sai_mat_khau_bao_loi_ro_rang(monkeypatch):
    monkeypatch.setattr(mail.settings, "gmail_user", "sender@gmail.com")
    monkeypatch.setattr(mail.settings, "gmail_app_password", "wrong-password")
    connection = MagicMock()
    connection.__enter__.return_value.login.side_effect = mail.smtplib.SMTPAuthenticationError(535, b"private-details")
    monkeypatch.setattr(mail.smtplib, "SMTP_SSL", Mock(return_value=connection))
    post = Mock()
    monkeypatch.setattr(mail.httpx, "post", post)
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503
    assert "mật khẩu ứng dụng" in error.value.message
    assert "private-details" not in error.value.message
    connection.__enter__.return_value.send_message.assert_not_called()
    post.assert_not_called()


@pytest.mark.parametrize("failure", [TimeoutError("timeout"), mail.smtplib.SMTPRecipientsRefused({"buyer@example.com": (550, b"refused")})])
def test_gmail_gui_loi_khong_chuyen_sang_resend(monkeypatch, failure):
    monkeypatch.setattr(mail.settings, "gmail_user", "sender@gmail.com")
    monkeypatch.setattr(mail.settings, "gmail_app_password", "abcdefghijklmnop")
    connection = MagicMock()
    connection.__enter__.return_value.send_message.side_effect = failure
    monkeypatch.setattr(mail.smtplib, "SMTP_SSL", Mock(return_value=connection))
    post = Mock()
    monkeypatch.setattr(mail.httpx, "post", post)
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503
    assert "Gmail chưa gửi được thư" in error.value.message
    post.assert_not_called()


def test_gmail_thieu_mat_khau_khong_gui_bang_resend(monkeypatch):
    monkeypatch.setattr(mail.settings, "gmail_user", "sender@gmail.com")
    post = Mock()
    monkeypatch.setattr(mail.httpx, "post", post)
    assert mail.email_mode() == "UNAVAILABLE"
    with pytest.raises(ApiError) as error:
        mail.send_account_email("buyer@example.com", "verify", "a" * 64, "123456")
    assert error.value.status == 503
    assert "mật khẩu ứng dụng Gmail" in error.value.message
    post.assert_not_called()

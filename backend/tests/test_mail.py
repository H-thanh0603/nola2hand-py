"""Kiểm tra nội dung và vận chuyển thư; không gọi mạng hay database."""
import json
from unittest.mock import Mock

import httpx
import pytest

from app.errors import ApiError
from app.services import mail


@pytest.fixture(autouse=True)
def mail_settings(monkeypatch, tmp_path):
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

"""Test tích hợp nhóm auth — chạy trên database thật, tự tạo và tự dọn tài khoản thử.

Tài khoản thử có email riêng nên không đụng dữ liệu seed. Mọi thứ nó tạo ra
(User, UserRole, Wallet, ActionQuota, thư trong .local/mail) đều bị xoá ở teardown.
"""
import hashlib
import json
import re
import time
import uuid
from pathlib import Path
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from datetime import timedelta

from sqlalchemy import delete, select, update

from app.config import settings
from app.db import SessionLocal
from app.errors import ApiError
from app.main import create_app
from app.models import ActionQuota, User, UserRole, Wallet
from app.utils import now

MAIL_DIR = Path(__file__).resolve().parents[1] / ".local" / "mail"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "gmail_user", "")
    monkeypatch.setattr(settings, "gmail_app_password", "")
    monkeypatch.setattr(settings, "resend_api_key", "")
    monkeypatch.setattr(settings, "mail_from", "")
    monkeypatch.setattr(settings, "node_env", "development")
    return TestClient(
        create_app(), raise_server_exceptions=False,
        client=(f"auth-test-{uuid.uuid4().hex}", 50000),
    )


@pytest.fixture
def account():
    email = f"qa-python-{uuid.uuid4().hex[:10]}@nola2hand.vn"
    mail_before = set(MAIL_DIR.glob("*.json")) if MAIL_DIR.exists() else set()
    yield {"email": email, "password": "matkhau123", "fullName": "Tài khoản QA"}
    mail_after = set(MAIL_DIR.glob("*.json")) if MAIL_DIR.exists() else set()
    for file in mail_after - mail_before:
        file.unlink()

    with SessionLocal() as db:
        user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
        if user is not None:
            db.execute(delete(ActionQuota).where(ActionQuota.userId == user.id))
            db.execute(delete(UserRole).where(UserRole.userId == user.id))
            db.execute(delete(Wallet).where(Wallet.userId == user.id))
            db.execute(delete(User).where(User.id == user.id))
            db.commit()


def _register(client, account):
    return client.post(
        "/api/v1/auth/register",
        json={"fullName": account["fullName"], "email": account["email"], "password": account["password"]},
    )


def _login(client, account, password=None):
    return client.post(
        "/api/v1/auth/login",
        json={"email": account["email"], "password": password or account["password"]},
    )


def _latest_otp(mail_before: set[Path]) -> str:
    """OTP nằm trong thư ghi ra .local/mail khi chưa cấu hình Resend."""
    files = sorted(MAIL_DIR.glob("*.json"), key=lambda f: f.stat().st_mtime)
    text = json.loads(files[-1].read_text())["text"]
    return re.search(r"Mã OTP của bạn: (\d{6})", text).group(1)


def test_dang_ky_tra_201_va_khong_lo_ma_otp(client, account):
    response = _register(client, account)
    assert response.status_code == 201
    body = response.json()
    assert body["message"] == "Đăng ký thành công. Thư xác nhận được lưu trong hộp thư development trên máy chủ."
    assert body["emailDelivery"] == "LOCAL_OUTBOX"
    assert body["user"] == {"id": body["user"]["id"], "fullName": account["fullName"], "email": account["email"]}
    assert body["token"]
    assert "otp" not in json.dumps(body).lower()
    assert "hash" not in json.dumps(body).lower()


def test_dang_ky_trung_email_tra_409(client, account):
    _register(client, account)
    response = _register(client, account)
    assert response.status_code == 409
    assert response.json() == {"message": "Email đã được đăng ký"}


def test_dang_ky_gui_thu_dung_nguoi_va_link_chi_dung_mot_lan(client, account, monkeypatch):
    sent = []

    def send_email(to, purpose, token, otp):
        sent.append((to, purpose, token, otp))
        return "EMAIL"

    monkeypatch.setattr("app.routers.auth.send_account_email", send_email)
    response = _register(client, account)
    assert response.status_code == 201
    assert response.json()["emailDelivery"] == "EMAIL"
    assert len(sent) == 1
    to, purpose, token, otp = sent[0]
    assert (to, purpose) == (account["email"], "verify")
    assert len(otp) == 6 and otp.isdigit()
    assert token not in response.text
    confirmed = client.post("/api/v1/auth/verify-email", json={"token": token})
    assert confirmed.status_code == 200
    with SessionLocal() as db:
        user = db.execute(select(User).where(User.email == account["email"])).scalar_one()
        assert user.emailVerifiedAt is not None
    assert client.post("/api/v1/auth/verify-email", json={"token": token}).status_code == 400


@pytest.mark.parametrize("delivery_error", [
    "Dịch vụ email chưa gửi được thư",
    "Resend chỉ gửi thử đến email của tài khoản Resend. Cần xác minh tên miền gửi thư.",
])
def test_dang_ky_bao_chua_gui_duoc_thu_va_cho_gui_lai(client, account, monkeypatch, delivery_error):
    def fail_send(*args):
        raise ApiError(503, delivery_error)

    with monkeypatch.context() as delivery_patch:
        delivery_patch.setattr("app.routers.auth.send_account_email", fail_send)
        response = _register(client, account)
    assert response.status_code == 201
    assert response.json()["emailDelivery"] == "FAILED"
    assert delivery_error in response.json()["message"]

    resent = client.post("/api/v1/auth/resend-verification", json={"email": account["email"]})
    assert resent.status_code == 200
    assert resent.json()["emailDelivery"] == "LOCAL_OUTBOX"
    otp = _latest_otp(set())
    assert client.post("/api/v1/auth/verify-otp", json={"email": account["email"], "otp": otp}).status_code == 200


def test_dang_nhap_sai_mat_khau(client, account):
    _register(client, account)
    response = _login(client, account, "saimatkhau1")
    assert response.status_code == 401
    assert response.json() == {"message": "Email hoặc mật khẩu chưa đúng"}


def test_dang_nhap_tra_du_lieu_giong_ban_node(client, account):
    _register(client, account)
    body = _login(client, account).json()
    assert set(body) == {"token", "user"}
    assert set(body["user"]) == {"id", "fullName", "email", "avatarUrl", "roles", "canManageRoles"}
    assert body["user"]["roles"] == ["BUYER"]
    assert body["user"]["canManageRoles"] is False


def test_me_khong_lo_hash_va_co_vi(client, account):
    _register(client, account)
    token = _login(client, account).json()["token"]
    response = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    body = response.json()
    for secret in (
        "passwordHash",
        "passwordResetTokenHash",
        "emailVerificationTokenHash",
        "emailOtpHash",
        "passwordOtpHash",
        "emailOtpAttempts",
        "passwordOtpAttempts",
        "sessionVersion",
        "googleId",
    ):
        assert secret not in body
    assert body["roles"] == ["BUYER"]
    assert body["wallet"] == {"balance": 0, "pendingBalance": 0}
    assert body["createdAt"].endswith("Z")  # giống Prisma, để JS hiểu là UTC


def test_thieu_token_va_token_sai(client):
    assert client.get("/api/v1/auth/me").json() == {"message": "Thiếu token đăng nhập"}
    response = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer abc.def.ghi"})
    assert response.status_code == 401
    assert response.json() == {"message": "Token không hợp lệ hoặc đã hết hạn"}


def test_xac_nhan_email_bang_otp(client, account):
    mail_before = set(MAIL_DIR.glob("*.json")) if MAIL_DIR.exists() else set()
    _register(client, account)
    otp = _latest_otp(mail_before)

    wrong = client.post("/api/v1/auth/verify-otp", json={"email": account["email"], "otp": "000000"})
    assert wrong.status_code == 400
    assert wrong.json() == {"message": "Mã OTP chưa đúng (còn 4 lượt)"}

    good = client.post("/api/v1/auth/verify-otp", json={"email": account["email"], "otp": otp})
    assert good.status_code == 200
    assert good.json() == {"message": "Đã xác nhận email thành công"}


def test_dang_xuat_thu_hoi_phien_cu(client, account):
    _register(client, account)
    token = _login(client, account).json()["token"]
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 200

    out = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert out.json() == {"message": "Đã đăng xuất và thu hồi các phiên đăng nhập."}

    after = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert after.status_code == 401
    assert after.json() == {"message": "Phiên đã bị thu hồi. Hãy đăng nhập lại."}


def test_quen_mat_khau_khong_tiet_lo_email_ton_tai(client, account):
    response = client.post("/api/v1/auth/forgot-password", json={"email": f"khong-ton-tai-{uuid.uuid4().hex[:8]}@nola2hand.vn"})
    assert response.status_code == 200
    assert response.json() == {"message": "Nếu email tồn tại, thư được lưu trong hộp thư development trên máy chủ."}


def test_quen_mat_khau_hoat_dong_voi_gmail_trong_production(client, account, monkeypatch):
    _register(client, account)
    monkeypatch.setattr(settings, "gmail_user", "sender@gmail.com")
    monkeypatch.setattr(settings, "gmail_app_password", "abcdefghijklmnop")
    monkeypatch.setattr(settings, "node_env", "production")
    send = Mock(return_value="EMAIL")
    monkeypatch.setattr("app.routers.auth.send_account_email", send)
    response = client.post("/api/v1/auth/forgot-password", json={"email": account["email"]})
    assert response.status_code == 200
    assert "kiểm tra hộp thư" in response.json()["message"]
    send.assert_called_once()
    assert send.call_args.args[:2] == (account["email"], "reset")
    absent = client.post("/api/v1/auth/forgot-password", json={"email": "not-found-" + account["email"]})
    assert absent.json() == response.json()


@pytest.mark.parametrize("method", ["otp", "link"])
def test_dat_lai_mat_khau_thu_hoi_phien_va_chi_dung_ma_mot_lan(client, account, monkeypatch, method):
    old_token = _register(client, account).json()["token"]
    send = Mock(return_value="LOCAL_OUTBOX")
    monkeypatch.setattr("app.routers.auth.send_account_email", send)
    requested = client.post("/api/v1/auth/forgot-password", json={"email": account["email"].upper()})
    assert requested.status_code == 200
    to, purpose, token, otp = send.call_args.args
    assert (to, purpose) == (account["email"], "reset")
    assert token not in requested.text and otp not in requested.text
    with SessionLocal() as db:
        user = db.execute(select(User).where(User.email == account["email"])).scalar_one()
        assert user.passwordResetTokenHash != token
        assert user.passwordOtpHash != otp

    new_password = "MatKhauMoi456"
    link_body = {"resetToken": token, "newPassword": new_password}
    otp_body = {"email": account["email"], "otp": otp, "newPassword": new_password}
    path, body = ("reset-password-otp", otp_body) if method == "otp" else ("reset-password", link_body)
    assert client.post(f"/api/v1/auth/{path}", json=body).status_code == 200
    assert _login(client, account).status_code == 401
    new_login = _login(client, account, new_password)
    assert new_login.status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_login.json()['token']}"}).status_code == 200
    assert client.post("/api/v1/auth/reset-password", json=link_body).status_code == 400
    assert client.post("/api/v1/auth/reset-password-otp", json=otp_body).status_code == 400


@pytest.mark.parametrize("method", ["otp", "link"])
def test_ma_dat_lai_het_han_khong_doi_mat_khau(client, account, monkeypatch, method):
    _register(client, account)
    send = Mock(return_value="LOCAL_OUTBOX")
    monkeypatch.setattr("app.routers.auth.send_account_email", send)
    assert client.post("/api/v1/auth/forgot-password", json={"email": account["email"]}).status_code == 200
    _, _, token, otp = send.call_args.args
    with SessionLocal() as db:
        db.execute(update(User).where(User.email == account["email"]).values(
            passwordResetExpiresAt=now() - timedelta(seconds=1),
            passwordOtpExpiresAt=now() - timedelta(seconds=1),
        ))
        db.commit()
    path, body = (
        ("reset-password-otp", {"email": account["email"], "otp": otp})
        if method == "otp" else ("reset-password", {"resetToken": token})
    )
    response = client.post(f"/api/v1/auth/{path}", json={**body, "newPassword": "MatKhauMoi456"})
    assert response.status_code == 400
    assert "hết hạn" in response.json()["message"]
    assert _login(client, account).status_code == 200


def test_otp_khoa_sau_5_lan_sai_va_gui_lai_thay_ma_cu(client, account, monkeypatch):
    _register(client, account)
    send = Mock(return_value="LOCAL_OUTBOX")
    monkeypatch.setattr("app.routers.auth.send_account_email", send)
    monkeypatch.setattr("app.routers.auth._make_otp", lambda: (
        "123456", hashlib.sha256(b"123456").hexdigest(), now() + timedelta(minutes=10),
    ))
    assert client.post("/api/v1/auth/forgot-password", json={"email": account["email"]}).status_code == 200
    _, _, old_token, old_otp = send.call_args.args
    body = {"email": account["email"], "newPassword": "MatKhauMoi456"}
    for _ in range(5):
        assert client.post("/api/v1/auth/reset-password-otp", json={**body, "otp": "000000"}).status_code == 400
    locked = client.post("/api/v1/auth/reset-password-otp", json={**body, "otp": old_otp})
    assert locked.status_code == 400
    assert "quá số lần thử" in locked.json()["message"]

    monkeypatch.setattr("app.routers.auth._make_otp", lambda: (
        "654321", hashlib.sha256(b"654321").hexdigest(), now() + timedelta(minutes=10),
    ))
    assert client.post("/api/v1/auth/forgot-password", json={"email": account["email"]}).status_code == 200
    assert client.post("/api/v1/auth/reset-password", json={"resetToken": old_token, "newPassword": body["newPassword"]}).status_code == 400
    assert client.post("/api/v1/auth/reset-password-otp", json={**body, "otp": old_otp}).status_code == 400
    assert client.post("/api/v1/auth/reset-password-otp", json={**body, "otp": "654321"}).status_code == 200


def test_du_lieu_sai_tra_400_kem_chi_tiet(client):
    response = client.post("/api/v1/auth/login", json={"email": "khong-phai-email", "password": ""})
    assert response.status_code == 400
    body = response.json()
    assert body["message"] == "Dữ liệu không hợp lệ"
    assert {d["field"] for d in body["details"]} == {"email", "password"}


def test_mat_khau_yeu_bi_tu_choi(client):
    response = client.post(
        "/api/v1/auth/register",
        json={"fullName": "Người Thử", "email": f"qa-{uuid.uuid4().hex[:8]}@nola2hand.vn", "password": "khongcoso"},
    )
    assert response.status_code == 400
    assert response.json()["details"][0]["message"] == "Mật khẩu cần có cả chữ và số"


def test_mail_limit_khong_chan_ngay(client, account):
    # mailLimit(10) mỗi giờ: vài lượt đầu phải đi qua, không bị 429.
    for _ in range(3):
        response = client.post("/api/v1/auth/forgot-password", json={"email": account["email"]})
        assert response.status_code == 200


def test_dang_nhap_tai_khoan_bi_khoa(client, account):
    _register(client, account)
    with SessionLocal() as db:
        db.execute(
            User.__table__.update()
            .where(User.email == account["email"])
            .values(status="BANNED", banReason="Vi phạm thử nghiệm")
        )
        db.commit()
    response = _login(client, account)
    assert response.status_code == 403
    assert response.json() == {"message": "Tài khoản đã bị khóa: Vi phạm thử nghiệm"}


def test_dang_nhap_lien_tuc_khong_bi_chan(client, account):
    """Không đặt rate limit cho /login trong bản Node, giữ nguyên như vậy."""
    _register(client, account)
    start = time.time()
    for _ in range(5):
        assert _login(client, account).status_code == 200
    assert time.time() - start < 30


def test_ban_7_ngay_tu_het_han_con_ban_vinh_vien_thi_khong(client, account):
    _register(client, account)
    credentials = {"email": account["email"], "password": account["password"]}
    with SessionLocal() as db:
        db.execute(
            update(User)
            .where(User.email == account["email"])
            .values(
                status="BANNED",
                banReason="Vi phạm (khóa 7 ngày)",
                bannedAt=now() - timedelta(days=8),
            )
        )
        db.commit()

    assert client.post("/api/v1/auth/login", json=credentials).status_code == 200
    with SessionLocal() as db:
        assert db.execute(select(User.status).where(User.email == account["email"])).scalar_one() == "ACTIVE"

    with SessionLocal() as db:
        db.execute(
            update(User)
            .where(User.email == account["email"])
            .values(
                status="BANNED",
                banReason="Vi phạm (khóa vĩnh viễn)",
                bannedAt=now() - timedelta(days=8),
            )
        )
        db.commit()
    assert client.post("/api/v1/auth/login", json=credentials).status_code == 403

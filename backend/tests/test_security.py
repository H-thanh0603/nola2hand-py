"""Băm mật khẩu và JWT — kiểm tra tính tương thích với bản Node."""
from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.config import settings
from app.security import (
    TokenError,
    _expiry_seconds,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)

# Hash do bcryptjs (bản Node) sinh ra: node -e "require('bcryptjs').hashSync('123456',10)"
BCRYPTJS_HASH = "$2a$10$Bei25IxW.Dv32ZxwquC/b.IhdZqIn2/QzNOoIQIlqPePSC1eosRL2"


def test_doc_duoc_hash_sinh_tu_bcryptjs():
    assert verify_password("123456", BCRYPTJS_HASH) is True
    assert verify_password("123457", BCRYPTJS_HASH) is False


def test_hash_moi_dung_dinh_dang_bcryptjs():
    hashed = hash_password("matkhau-that")
    assert hashed.startswith("$2a$10$")
    assert verify_password("matkhau-that", hashed) is True
    assert verify_password("sai", hashed) is False


def test_mat_khau_qua_72_byte_bi_cat_nhu_bcryptjs():
    long_password = "a" * 100
    assert verify_password(long_password, hash_password(long_password)) is True
    # bcryptjs cắt ở 72 byte nên 72 ký tự đầu quyết định kết quả
    assert verify_password("a" * 72 + "KHÁC", hash_password(long_password)) is True


def test_hash_rong_khong_lam_no():
    assert verify_password("abc", "") is False
    assert verify_password("abc", "khong-phai-hash") is False


def test_token_di_ve_dung_du_lieu():
    token = create_access_token(42, 3)
    payload = decode_access_token(token)
    assert payload["sub"] == "42"
    assert payload["purpose"] == "access"
    assert payload["sessionVersion"] == 3


def test_token_het_han_bi_tu_choi():
    expired = jwt.encode(
        {"sub": "1", "purpose": "access", "exp": int((datetime.now(timezone.utc) - timedelta(seconds=5)).timestamp())},
        settings.jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(TokenError):
        decode_access_token(expired)


def test_token_sai_khoa_bi_tu_choi():
    other = jwt.encode({"sub": "1", "purpose": "access"}, "khoa-khac", algorithm="HS256")
    with pytest.raises(TokenError):
        decode_access_token(other)


def test_token_sai_muc_dich_bao_dung_loai_loi():
    refresh = jwt.encode({"sub": "1", "purpose": "refresh"}, settings.jwt_secret, algorithm="HS256")
    with pytest.raises(TokenError) as exc:
        decode_access_token(refresh)
    assert exc.value.args[0] == "wrong_purpose"


@pytest.mark.parametrize(
    ("value", "seconds"),
    [("7d", 604800), ("12h", 43200), ("30m", 1800), ("45s", 45), ("3600", 3600)],
)
def test_doc_thoi_han_token(value, seconds):
    assert _expiry_seconds(value) == seconds


def test_thoi_han_token_sai_thi_bao_loi():
    with pytest.raises(ValueError):
        _expiry_seconds("7 ngày")


def test_nap_tien_gia_mac_dinh_tat():
    from app.config import Settings

    assert Settings.model_fields["enable_fake_topup"].default is False


def test_production_tu_choi_jwt_yeu_va_nap_tien_gia():
    from pydantic import ValidationError

    from app.config import Settings

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            database_url="postgresql://x",
            node_env="production",
            jwt_secret="dev-only-secret",
            enable_fake_topup=False,
        )
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            database_url="postgresql://x",
            node_env="production",
            jwt_secret="x" * 40,
            enable_fake_topup=True,
        )
    ok = Settings(
        _env_file=None,
        database_url="postgresql://x",
        node_env="production",
        jwt_secret="x" * 40,
    )
    assert ok.jwt_secret == "x" * 40


def _request(headers=None, client=("127.0.0.1", 1234)):
    from starlette.requests import Request

    return Request(
        {
            "type": "http",
            "headers": [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()],
            "client": client,
        }
    )


def test_client_ip_tin_proxy_khi_duoc_bat(monkeypatch):
    from app.limits import client_ip

    request = _request({"X-Forwarded-For": "203.0.113.7, 10.0.0.1"})
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    assert client_ip(request) == "203.0.113.7"

    monkeypatch.setattr(settings, "trust_proxy_headers", False)
    assert client_ip(request) == "127.0.0.1"


def test_cors_chi_mo_origin_da_cau_hinh():
    from fastapi.testclient import TestClient

    from app.main import create_app

    client = TestClient(create_app())
    preflight = {"Access-Control-Request-Method": "GET"}
    evil = client.options("/api/v1/listings", headers={"Origin": "https://evil.example", **preflight})
    assert "access-control-allow-origin" not in evil.headers

    good = client.options(
        "/api/v1/listings", headers={"Origin": "http://localhost:5173", **preflight}
    )
    assert good.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_loi_khong_luong_truoc_khong_lo_chi_tiet():
    import asyncio

    from app.errors import unhandled_handler

    response = asyncio.run(unhandled_handler(None, RuntimeError("mat khau db: secret")))
    assert response.status_code == 500
    assert "secret" not in response.body.decode()
    assert "Lỗi hệ thống" in response.body.decode()

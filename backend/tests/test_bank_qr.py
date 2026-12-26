"""QR thủ công: kiểm thử API không kết nối hay ghi database."""
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient

from app.config import settings
from app.db import get_db
from app.deps import CurrentUser, current_user
from app.errors import ApiError, api_error_handler, validation_handler
from app.routers import payments, sepay, wallet


@pytest.fixture
def qr_client(monkeypatch):
    for name, value in {
        'sepay_bank_code': 'VPB', 'sepay_bank_name': 'VPBank',
        'sepay_account_number': '0001234567', 'sepay_account_name': 'TAI KHOAN QA',
        'sepay_webhook_secret': '', 'vnpay_tmn_code': '', 'vnpay_hash_secret': '',
        'enable_fake_topup': True,
    }.items():
        monkeypatch.setattr(settings, name, value)
    app = FastAPI()
    app.add_exception_handler(ApiError, api_error_handler)
    app.add_exception_handler(RequestValidationError, validation_handler)
    app.include_router(payments.router, prefix='/payments')
    app.include_router(sepay.router, prefix='/payments')
    app.include_router(wallet.router, prefix='/wallet')
    app.dependency_overrides[current_user] = lambda: CurrentUser(id=42)

    class NoDatabase:
        def __getattr__(self, name):
            raise AssertionError(f'QR thủ công không được truy cập database: {name}')

    app.dependency_overrides[get_db] = lambda: NoDatabase()
    with TestClient(app) as client:
        yield client


def test_qr_uses_server_recipient_and_never_writes_wallet(qr_client):
    for amount in (10_000, 100_000, 500_000_000):
        response = qr_client.post('/payments/bank-transfer/qr', json={'amount': amount})
        assert response.status_code == 200, response.text
        data = response.json()
        assert data['manual'] is True
        assert 'intent' not in data
        assert data['amount'] == amount
        assert data['accountNumber'] == '0001234567'
        assert data['accountName'] == 'TAI KHOAN QA'
        assert data['bankName'] == 'VPBank'
        assert data['content'] == 'NOLA NAP VI 42'
        url = urlsplit(data['qrUrl'])
        assert (url.scheme, url.netloc, url.path) == ('https', 'vietqr.app', '/img')
        assert parse_qs(url.query) == {
            'acc': ['0001234567'], 'bank': ['VPB'], 'amount': [str(amount)],
            'des': ['NOLA NAP VI 42'], 'holder': ['TAI KHOAN QA'], 'template': ['compact'],
        }


@pytest.mark.parametrize('amount', [9999, 500_000_001, -1, 0, 10_000.5, '100000', True, None])
def test_qr_rejects_invalid_amount(qr_client, amount):
    assert qr_client.post('/payments/bank-transfer/qr', json={'amount': amount}).status_code == 400


def test_qr_requires_recipient_and_authentication(qr_client, monkeypatch):
    monkeypatch.setattr(settings, 'sepay_account_number', ' ')
    assert qr_client.post('/payments/bank-transfer/qr', json={'amount': 100_000}).status_code == 503
    assert qr_client.get('/payments/config').json()['bankQr'] is False
    qr_client.app.dependency_overrides.pop(current_user)
    assert qr_client.post('/payments/bank-transfer/qr', json={'amount': 100_000}).status_code == 401


def test_bank_qr_does_not_enable_webhook_or_demo_credits(qr_client):
    config = qr_client.get('/payments/config').json()
    assert config['bankQr'] is True
    assert config['sepay'] is False
    assert config['vnpay'] is False
    assert config['demoTopup'] is False
    assert qr_client.post('/wallet/topup', json={'amount': 100_000, 'method': 'DEMO'}).status_code == 503
    assert qr_client.post('/payments/sepay/webhook', json={}).status_code == 503

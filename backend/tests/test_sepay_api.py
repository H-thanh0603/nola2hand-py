"""SePay: xác thực, đối chiếu, chống cộng trùng và xử lý giao dịch ngoài lề."""
import hashlib
import hmac
import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select, update
from app.config import settings
from app.db import SessionLocal
from app.models import AuditLog, BankTransfer, PaymentIntent, User, Wallet, WalletTransaction
from app.services.payments.sepay import VN_TZ
from app.utils import now

SECRET = 'isolated-sepay-webhook-test-secret-at-least-32'


@pytest.fixture(autouse=True)
def sepay_config(monkeypatch):
    for key, value in dict(sepay_bank_code='VCB', sepay_bank_name='Vietcombank',
                           sepay_account_number='0123456789', sepay_account_name='NOLA TEST',
                           sepay_webhook_secret=SECRET).items():
        monkeypatch.setattr(settings, key, value)


@pytest.fixture
def events():
    ids = []
    def make(intent=None, **changes):
        event_id = secrets.randbelow(10**12) + 10**12
        data = dict(id=event_id, gateway='Vietcombank', accountNumber='0123456789',
                    transactionDate=now().replace(tzinfo=timezone.utc).astimezone(VN_TZ).strftime('%Y-%m-%d %H:%M:%S'),
                    transferType='in', transferAmount=100000, code=intent['txnRef'] if intent else None,
                    content=intent['txnRef'] if intent else 'khach chuyen sai noi dung', referenceCode=f'QA{event_id}')
        data.update(changes)
        ids.append(data['id'])
        return data
    yield make
    with SessionLocal() as db:
        db.execute(delete(BankTransfer).where(BankTransfer.providerTransactionId.in_(ids)))
        db.commit()


def post_hook(client, data, *, timestamp=None, secret=SECRET):
    raw = json.dumps(data, ensure_ascii=False).encode()
    timestamp = str(int(time.time()) if timestamp is None else timestamp)
    signature = 'sha256=' + hmac.new(secret.encode(), timestamp.encode() + b'.' + raw, hashlib.sha256).hexdigest()
    return client.post('/api/v1/payments/sepay/webhook', content=raw, headers={
        'Content-Type': 'application/json', 'X-SePay-Timestamp': timestamp, 'X-SePay-Signature': signature,
    })


def create(client, user):
    response = client.post('/api/v1/payments/sepay', headers=user['headers'], json={'amount': 100000})
    assert response.status_code == 201, response.text
    return response.json()


def balance(client, user):
    return client.get('/api/v1/wallet', headers=user['headers']).json()['balance']


def stored(event):
    with SessionLocal() as db:
        return db.execute(select(BankTransfer).where(BankTransfer.providerTransactionId == event['id'])).scalar_one()


def test_tao_qr_khong_cong_tien_va_chi_chu_vi_xem_duoc(client, make_user):
    user, other = make_user(), make_user()
    result = create(client, user)
    assert result['content'].startswith('NOLA') and len(result['content']) == 24
    assert result['accountNumber'] == settings.sepay_account_number
    assert result['content'] in result['qrUrl'] and SECRET not in result['qrUrl']
    assert result['intent']['provider'] == 'SEPAY'
    expires = datetime.fromisoformat(result['expiresAt'])
    assert expires.tzinfo is not None
    assert (expires - datetime.now(timezone.utc)).total_seconds() > 1700
    assert balance(client, user) == 0
    assert client.get('/api/v1/payments/' + str(result['intent']['id']), headers=other['headers']).status_code == 404


def test_webhook_chu_ky_timestamp_ngan_hang_va_dau_vao(client, make_user, events):
    user = make_user()
    data = events(create(client, user)['intent'])
    assert post_hook(client, data, secret='wrong').status_code == 401
    assert post_hook(client, data, timestamp=int(time.time()) - 301).status_code == 401
    assert client.post('/api/v1/payments/sepay/webhook', content=json.dumps(data),
                       headers={b'Content-Type': b'application/json', b'X-SePay-Timestamp': b'\xb2'}).status_code == 401
    assert post_hook(client, {**data, 'accountNumber': 'wrong-account'}).status_code == 403
    assert post_hook(client, {**data, 'gateway': 'OtherBank'}).status_code == 403
    for amount in (-1, 0, 1.5, True):
        assert post_hook(client, {**data, 'transferAmount': amount}).status_code == 400
    assert balance(client, user) == 0


def test_nap_dung_va_webhook_lap_chi_cong_mot_lan(client, make_user, events):
    user = make_user()
    intent = create(client, user)['intent']
    data = events(intent)
    assert post_hook(client, data).json() == {'success': True}
    assert post_hook(client, data).json() == {'success': True}
    # SePay gửi mã event khác nhưng cùng tham chiếu ngân hàng cũng không được cộng lại.
    duplicate = events(intent, referenceCode=data['referenceCode'])
    assert post_hook(client, duplicate).json() == {'success': True}
    assert balance(client, user) == 100000
    assert stored(data).status == 'CREDITED'
    assert client.get('/api/v1/payments/' + str(intent['id']), headers=user['headers']).json()['status'] == 'SUCCEEDED'
    assert post_hook(client, {**data, 'transferAmount': 200000}).status_code == 409


@pytest.mark.parametrize('changes,reason', [
    ({'code': None, 'content': 'quen noi dung'}, 'CONTENT_MISMATCH'),
    ({'code': None, 'content': 'NOLA' + 'A' * 20}, 'UNKNOWN_CODE'),
    ({'transferAmount': 50000}, 'AMOUNT_MISMATCH'),
    ({'code': 'WRONG'}, 'CODE_CONFLICT'),
    ({'transferAmount': 3_000_000_000}, 'AMOUNT_MISMATCH'),
])
def test_giao_dich_lech_luu_ngoai_le_khong_mat_tien(client, make_user, events, changes, reason):
    user = make_user()
    data = events(create(client, user)['intent'], **changes)
    assert post_hook(client, data).json() == {'success': True}
    transfer = stored(data)
    assert transfer.status == 'UNMATCHED' and transfer.reason == reason
    assert transfer.amount == data['transferAmount'] and transfer.payload == data
    assert balance(client, user) == 0


def test_thoi_diem_ngan_hang_khong_phai_thoi_diem_webhook(client, make_user, events):
    user = make_user()
    intent = create(client, user)['intent']
    created = now() - timedelta(hours=2)
    with SessionLocal() as db:
        db.execute(update(PaymentIntent).where(PaymentIntent.id == intent['id']).values(createdAt=created))
        db.commit()
    bank_date = (created + timedelta(minutes=5)).replace(tzinfo=timezone.utc).astimezone(VN_TZ).strftime('%Y-%m-%d %H:%M:%S')
    data = events(intent, transactionDate=bank_date)
    assert post_hook(client, data).status_code == 200
    assert balance(client, user) == 100000
    later = events(intent)
    assert post_hook(client, later).status_code == 200
    assert stored(later).reason == 'ALREADY_PAID'


def test_hai_webhook_song_song_khong_cong_trung(client, make_user, events):
    user = make_user()
    intent = create(client, user)['intent']
    data = events(intent)
    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = list(pool.map(lambda _: post_hook(client, data), range(2)))
    assert all(response.status_code == 200 for response in replies)
    assert balance(client, user) == 100000
    second = events(intent)
    assert post_hook(client, second).status_code == 200
    assert stored(second).status == 'UNMATCHED' and stored(second).reason == 'ALREADY_PAID'


def test_admin_doi_soat_quyen_han_audit_va_khoa_cong_trung(client, make_user, events):
    user = make_user()
    admin, content = make_user(['ADMIN_FINANCE']), make_user(['ADMIN_CONTENT'])
    data = events()
    assert post_hook(client, data).status_code == 200
    url = '/api/v1/admin/finance/unmatched-transfers'
    assert client.get(url, headers=user['headers']).status_code == 403
    assert client.get(url, headers=content['headers']).status_code == 403
    listing = client.get(url, headers=admin['headers']).json()
    row = next(item for item in listing['data'] if item['providerTransactionId'] == data['id'])
    assert 'payload' not in row
    body = {'action': 'CREDIT', 'userId': user['id'], 'resolution': 'Khách cung cấp chứng từ đúng và được đối chiếu'}
    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = list(pool.map(lambda _: client.patch(url + '/' + str(row['id']), headers=admin['headers'], json=body), range(2)))
    assert sorted(response.status_code for response in replies) == [200, 409]
    assert balance(client, user) == 100000
    with SessionLocal() as db:
        logs = db.execute(select(AuditLog).where(AuditLog.target == f"bank-transfer:{row['id']}")).scalars().all()
        assert len(logs) == 1 and logs[0].adminId == admin['id']


def test_hoan_thu_cong_can_chung_tu_va_khong_cong_vi(client, make_user, events):
    admin, user = make_user(['ADMIN_FINANCE']), make_user()
    data = events()
    post_hook(client, data)
    transfer = stored(data)
    url = '/api/v1/admin/finance/unmatched-transfers/' + str(transfer.id)
    body = {'action': 'REFUND', 'resolution': 'Đã chuyển hoàn tiền theo chứng từ ngân hàng'}
    assert client.patch(url, headers=admin['headers'], json=body).status_code == 400
    body['refundReference'] = 'BANK-REFUND-TEST-001'
    result = client.patch(url, headers=admin['headers'], json=body)
    assert result.status_code == 200 and result.json()['status'] == 'REFUNDED'
    assert client.patch(url, headers=admin['headers'], json=body).status_code == 409
    assert balance(client, user) == 0


def test_loi_giua_chung_rollback_va_retry_an_toan(client, make_user, events, monkeypatch):
    import app.services.payments.sepay as service
    user = make_user()
    data = events(create(client, user)['intent'])
    original = service.apply_wallet
    def fail(*args, **kwargs):
        raise RuntimeError('isolated simulated database failure')
    monkeypatch.setattr(service, 'apply_wallet', fail)
    assert post_hook(client, data).status_code == 500
    monkeypatch.setattr(service, 'apply_wallet', original)
    assert post_hook(client, data).status_code == 200
    assert balance(client, user) == 100000


def test_vnpay_khong_duoc_ghi_nhan_intent_sepay(client, make_user, monkeypatch):
    from app.services.payments import vnpay
    monkeypatch.setattr(settings, 'vnpay_tmn_code', 'TESTONLY')
    monkeypatch.setattr(settings, 'vnpay_hash_secret', 'test-only-signing-key')
    user = make_user()
    intent = create(client, user)['intent']
    params = dict(vnp_TxnRef=intent['txnRef'], vnp_Amount='10000000', vnp_TmnCode='TESTONLY',
                  vnp_ResponseCode='00', vnp_TransactionStatus='00')
    params['vnp_SecureHash'] = vnpay.sign(params)
    assert client.get('/api/v1/payments/vnpay/ipn', params=params).json()['RspCode'] == '01'
    assert balance(client, user) == 0


def test_bat_sepay_chan_api_nap_tien_gia(client, make_user, monkeypatch):
    monkeypatch.setattr(settings, 'enable_fake_topup', True)
    user = make_user()
    assert client.get('/api/v1/payments/config').json()['demoTopup'] is False
    assert client.post('/api/v1/wallet/topup', headers=user['headers'], json={'amount': 100000}).status_code == 503
    assert balance(client, user) == 0


def test_giu_giao_dich_ngoai_le_khi_vi_da_co_nhieu_tien_giu(client, make_user, events):
    user = make_user()
    assert balance(client, user) == 0
    with SessionLocal() as db:
        db.execute(update(Wallet).where(Wallet.userId == user['id']).values(pendingBalance=2_000_000_000))
        db.commit()
    response = client.post('/api/v1/payments/sepay', headers=user['headers'], json={'amount': 200_000_000})
    data = events(response.json()['intent'], transferAmount=200_000_000)
    assert post_hook(client, data).status_code == 200
    assert stored(data).status == 'UNMATCHED'
    assert balance(client, user) == 0

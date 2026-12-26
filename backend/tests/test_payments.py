"""Test tích hợp VNPay: tạo URL, IPN/ReturnURL, chữ ký, idempotent, cọc và trả phần còn lại."""
from datetime import timedelta
from urllib.parse import parse_qsl, urlsplit

import pytest
from sqlalchemy import select, update

from app.config import settings
from app.db import SessionLocal
from app.models import Order, PaymentIntent
from app.services.payments import vnpay
from app.utils import now
from tests.test_orders_api import _listing, _order, _topup, _wallet

TMN = "QATEST01"


@pytest.fixture(autouse=True)
def vnpay_config(monkeypatch):
    monkeypatch.setattr(settings, "vnpay_tmn_code", TMN)
    monkeypatch.setattr(settings, "vnpay_hash_secret", "QA_SECRET_KEY_FOR_TESTS")


def _create(client, user, **body):
    response = client.post("/api/v1/payments/vnpay", headers=user["headers"], json=body)
    assert response.status_code == 201, response.text
    data = response.json()
    query = dict(parse_qsl(urlsplit(data["paymentUrl"]).query))
    return data["intent"], query


def _callback(query, response_code="00", **overrides):
    params = {
        "vnp_Amount": query["vnp_Amount"],
        "vnp_BankCode": "NCB",
        "vnp_OrderInfo": query["vnp_OrderInfo"],
        "vnp_PayDate": "20261128120000",
        "vnp_ResponseCode": response_code,
        "vnp_TmnCode": TMN,
        "vnp_TransactionNo": "14226112",
        "vnp_TransactionStatus": response_code,
        "vnp_TxnRef": query["vnp_TxnRef"],
        **overrides,
    }
    params["vnp_SecureHashType"] = "HmacSHA512"
    params["vnp_SecureHash"] = vnpay.sign({k: v for k, v in params.items() if k != "vnp_SecureHashType"})
    return params


def _ipn(client, params):
    response = client.get("/api/v1/payments/vnpay/ipn", params=params)
    assert response.status_code == 200, response.text
    return response.json()["RspCode"]


def test_url_thanh_toan_ky_dung(client, make_user):
    user = make_user()
    intent, query = _create(client, user, purpose="TOPUP", amount=150_000, bankCode="VNBANK")
    assert intent["status"] == "PENDING" and intent["amount"] == 150_000
    assert query["vnp_Amount"] == "15000000"
    assert query["vnp_TmnCode"] == TMN and query["vnp_BankCode"] == "VNBANK"
    assert query["vnp_ReturnUrl"].endswith("/payment/vnpay-return")
    assert query["vnp_OrderInfo"] == "Nap vi Nola2Hand 150000 VND"
    assert 7 <= len(query["vnp_IpAddr"]) <= 45
    assert vnpay.verify(query)


def test_order_info_va_ip_dung_quy_dinh_vnpay(client, make_user, monkeypatch):
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    seller, buyer = make_user(["SELLER"], verified=True), make_user(verified=True)
    order = _order(client, buyer, _listing(client, seller)["id"])
    response = client.post(
        "/api/v1/payments/vnpay",
        headers={**buyer["headers"], "X-Forwarded-For": "::1"},
        json={"purpose": "DEPOSIT", "orderId": order["id"]},
    )
    query = dict(parse_qsl(urlsplit(response.json()["paymentUrl"]).query))
    assert query["vnp_IpAddr"] == "127.0.0.1"
    assert query["vnp_OrderInfo"] == "Dat coc don " + order["code"].replace("-", "")


def test_ipn_loi_bat_ngo_tra_rspcode_99(client, make_user, monkeypatch):
    import app.routers.payments as payments

    def boom(*_args, **_kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(payments, "settle_vnpay", boom)
    response = client.get("/api/v1/payments/vnpay/ipn", params={"vnp_SecureHash": "x"})
    assert response.status_code == 200 and response.json()["RspCode"] == "99"


def test_nap_vi_ipn_cong_tien_dung_mot_lan(client, make_user):
    user = make_user()
    intent, query = _create(client, user, purpose="TOPUP", amount=200_000)
    params = _callback(query)

    assert _ipn(client, params) == "00"
    assert _ipn(client, params) == "02"  # VNPay gửi lại IPN
    returned = client.get("/api/v1/payments/vnpay/return", params=params).json()
    assert returned["ok"] is True and returned["intent"]["status"] == "SUCCEEDED"
    assert _wallet(client, user)["balance"] == 200_000

    status = client.get(f"/api/v1/payments/{intent['id']}", headers=user["headers"]).json()
    assert status["providerTxnNo"] == "14226112"


def test_return_url_cung_ghi_nhan_khi_khong_co_ipn(client, make_user):
    user = make_user()
    _, query = _create(client, user, purpose="TOPUP", amount=50_000)
    response = client.get("/api/v1/payments/vnpay/return", params=_callback(query))
    assert response.status_code == 200 and response.json()["ok"] is True
    assert _ipn(client, _callback(query)) == "02"
    assert _wallet(client, user)["balance"] == 50_000


def test_chu_ky_sai_so_tien_sai_va_giao_dich_la(client, make_user):
    user = make_user()
    _, query = _create(client, user, purpose="TOPUP", amount=100_000)

    tampered = _callback(query)
    tampered["vnp_Amount"] = "99900000"
    assert _ipn(client, tampered) == "97"
    assert _ipn(client, _callback(query, vnp_Amount="5000000")) == "04"
    assert _ipn(client, _callback(query, vnp_TxnRef="khong-ton-tai")) == "01"
    assert _ipn(client, {}) == "99"
    assert client.get("/api/v1/payments/vnpay/return", params=tampered).status_code == 400
    assert _wallet(client, user)["balance"] == 0


def test_khach_huy_thanh_toan_khong_cong_tien(client, make_user):
    user = make_user()
    intent, query = _create(client, user, purpose="TOPUP", amount=100_000)
    assert _ipn(client, _callback(query, response_code="24")) == "00"
    assert _ipn(client, _callback(query)) == "02"  # không thể "lật" sang thành công
    status = client.get(f"/api/v1/payments/{intent['id']}", headers=user["headers"]).json()
    assert status["status"] == "FAILED"
    assert _wallet(client, user)["balance"] == 0


def test_dat_coc_qua_vnpay(client, make_user):
    seller, buyer = make_user(["SELLER"], verified=True), make_user(verified=True)
    order = _order(client, buyer, _listing(client, seller)["id"])
    intent, query = _create(client, buyer, purpose="DEPOSIT", orderId=order["id"], amount=100_000)
    assert intent["orderId"] == order["id"]

    assert _ipn(client, _callback(query)) == "00"
    detail = client.get(f"/api/v1/orders/{order['id']}", headers=buyer["headers"]).json()
    assert detail["status"] == "DEPOSITED"
    assert detail["depositAmount"] == 100_000 and detail["paymentMethod"] == "VNPAY"
    assert _wallet(client, buyer)["balance"] == 0  # nạp rồi chuyển hết vào ký quỹ


def test_dat_coc_kiem_tra_dau_vao(client, make_user):
    seller, buyer, other = make_user(["SELLER"], verified=True), make_user(verified=True), make_user(verified=True)
    order = _order(client, buyer, _listing(client, seller)["id"])
    url = "/api/v1/payments/vnpay"
    low = client.post(url, headers=buyer["headers"], json={"purpose": "DEPOSIT", "orderId": order["id"], "amount": 10_000})
    assert low.status_code == 400 and "tối thiểu" in low.json()["message"]
    stranger = client.post(url, headers=other["headers"], json={"purpose": "DEPOSIT", "orderId": order["id"]})
    assert stranger.status_code == 403
    assert client.post(url, headers=buyer["headers"], json={"purpose": "TOPUP"}).status_code == 400
    assert client.post(url, headers=buyer["headers"], json={"purpose": "REMAINDER", "orderId": order["id"]}).status_code == 400


def test_don_het_han_khi_tien_ve_thi_tien_nam_trong_vi(client, make_user):
    seller, buyer = make_user(["SELLER"], verified=True), make_user(verified=True)
    order = _order(client, buyer, _listing(client, seller)["id"])
    intent, query = _create(client, buyer, purpose="DEPOSIT", orderId=order["id"], amount=100_000)
    with SessionLocal() as db:
        db.execute(update(Order).where(Order.id == order["id"]).values(reservationExpiresAt=now() - timedelta(minutes=1)))
        db.commit()

    assert _ipn(client, _callback(query)) == "00"
    assert _wallet(client, buyer)["balance"] == 100_000
    with SessionLocal() as db:
        saved = db.execute(select(PaymentIntent).where(PaymentIntent.id == intent["id"])).scalar_one()
        assert saved.status == "SUCCEEDED" and "không áp dụng được" in saved.note
        assert db.execute(select(Order.status).where(Order.id == order["id"])).scalar_one() == "PENDING_DEPOSIT"


def test_thanh_toan_phan_con_lai_qua_vnpay(client, make_user):
    seller, buyer = make_user(["SELLER"], verified=True), make_user(verified=True)
    order = _order(client, buyer, _listing(client, seller)["id"])
    _topup(client, buyer, 100_000)
    deposit = client.post(f"/api/v1/escrow/orders/{order['id']}/deposit", headers=buyer["headers"], json={"amount": 100_000})
    assert deposit.status_code == 201, deposit.text
    remaining = deposit.json()["order"]["remainingAmount"]

    intent, query = _create(client, buyer, purpose="REMAINDER", orderId=order["id"])
    assert intent["amount"] == remaining
    assert _ipn(client, _callback(query)) == "00"
    detail = client.get(f"/api/v1/orders/{order['id']}", headers=buyer["headers"]).json()
    assert detail["remainingAmount"] == 0 and detail["settlementMethod"] == "WALLET"
    assert _wallet(client, buyer)["balance"] == 0


def test_tat_vnpay_khi_thieu_cau_hinh(client, make_user, monkeypatch):
    monkeypatch.setattr(settings, "vnpay_hash_secret", "")
    user = make_user()
    assert client.get("/api/v1/payments/config").json()["vnpay"] is False
    response = client.post("/api/v1/payments/vnpay", headers=user["headers"], json={"purpose": "TOPUP", "amount": 50_000})
    assert response.status_code == 503


def test_khong_xac_nhan_callback_bang_khoa_rong(client, make_user, monkeypatch):
    user = make_user()
    _, query = _create(client, user, purpose='TOPUP', amount=100000)
    monkeypatch.setattr(settings, 'vnpay_hash_secret', '')
    assert _ipn(client, _callback(query)) == '99'
    assert _wallet(client, user)['balance'] == 0


def test_vnpay_live_chan_nap_tien_demo(client, make_user, monkeypatch):
    monkeypatch.setattr(settings, 'vnpay_url', 'https://live-payment.example.test/pay')
    monkeypatch.setattr(settings, 'enable_fake_topup', True)
    user = make_user()
    assert client.get('/api/v1/payments/config').json()['demoTopup'] is False
    assert client.post('/api/v1/wallet/topup', headers=user['headers'], json={'amount': 100000}).status_code == 503
    assert _wallet(client, user)['balance'] == 0

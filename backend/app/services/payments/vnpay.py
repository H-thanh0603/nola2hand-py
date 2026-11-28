"""Ký và xác minh URL cổng VNPay (API pay v2.1.0, HMAC-SHA512).

Chuỗi ký giống code mẫu PHP của VNPay: sắp xếp khoá, `urlencode` từng cặp
(dấu cách thành `+`), nối bằng `&`.
"""
import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from urllib.parse import quote_plus

from ...config import settings

VN_TZ = timezone(timedelta(hours=7))
SIGNATURE_KEYS = ("vnp_SecureHash", "vnp_SecureHashType")


def _hash_data(params: dict[str, str]) -> str:
    return "&".join(
        f"{quote_plus(key)}={quote_plus(str(value))}"
        for key, value in sorted(params.items())
        if value not in (None, "")
    )


def sign(params: dict[str, str]) -> str:
    return hmac.new(
        settings.vnpay_hash_secret.encode(), _hash_data(params).encode(), hashlib.sha512
    ).hexdigest()


def verify(params: dict[str, str]) -> bool:
    received = params.get("vnp_SecureHash", "")
    data = {k: v for k, v in params.items() if k.startswith("vnp_") and k not in SIGNATURE_KEYS}
    return bool(received) and hmac.compare_digest(sign(data).lower(), received.lower())


def vn_time(moment: datetime) -> str:
    """`moment` là UTC naive (như now()); VNPay cần yyyyMMddHHmmss giờ GMT+7."""
    return moment.replace(tzinfo=timezone.utc).astimezone(VN_TZ).strftime("%Y%m%d%H%M%S")


def payment_url(
    *,
    txn_ref: str,
    amount: int,
    order_info: str,
    ip_addr: str,
    created_at: datetime,
    expires_at: datetime,
    bank_code: str | None = None,
) -> str:
    params = {
        "vnp_Version": "2.1.0",
        "vnp_Command": "pay",
        "vnp_TmnCode": settings.vnpay_tmn_code,
        "vnp_Amount": str(amount * 100),
        "vnp_CurrCode": "VND",
        "vnp_TxnRef": txn_ref,
        "vnp_OrderInfo": order_info,
        "vnp_OrderType": "other",
        "vnp_Locale": "vn",
        "vnp_ReturnUrl": settings.vnpay_return_url or f"{settings.client_url}/payment/vnpay-return",
        "vnp_IpAddr": ip_addr,
        "vnp_CreateDate": vn_time(created_at),
        "vnp_ExpireDate": vn_time(expires_at),
    }
    if bank_code:
        params["vnp_BankCode"] = bank_code
    return f"{settings.vnpay_url}?{_hash_data(params)}&vnp_SecureHash={sign(params)}"


def is_success(params: dict[str, str]) -> bool:
    return params.get("vnp_ResponseCode") == "00" and params.get("vnp_TransactionStatus") == "00"

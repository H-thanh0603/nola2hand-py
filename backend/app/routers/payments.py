"""Thanh toán qua VNPay: nạp ví, đặt cọc, trả phần còn lại.

Tiền VNPay luôn vào ví trước (TOPUP) rồi mới chuyển vào ký quỹ trong cùng
transaction. Nếu đơn đã hết hạn/đổi trạng thái khi tiền về, phần ký quỹ bị
huỷ nhưng tiền vẫn nằm trong ví — không bao giờ mất tiền của khách.
"""
import ipaddress
import logging
import re
import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import CurrentUser, current_user
from ..errors import ApiError
from ..limits import client_ip
from ..models import Order, PaymentIntent
from ..serialize import to_dict
from ..services.escrow import (
    deposit_amount,
    deposit_from_wallet,
    load_buyer_order,
    pay_remainder_from_wallet,
    remainder_amount,
)
from ..services.payments import vnpay
from ..utils import apply_wallet, notify, now, vnd

router = APIRouter()
logger = logging.getLogger("uvicorn.error")

PAYMENT_TTL = timedelta(minutes=15)


class VnpayIn(BaseModel):
    purpose: Literal["TOPUP", "DEPOSIT", "REMAINDER"]
    amount: int | None = Field(None, ge=10_000, le=500_000_000)
    orderId: int | None = Field(None, gt=0)
    bankCode: Literal["VNPAYQR", "VNBANK", "INTCARD"] | None = None


def _client_ip(request: Request) -> str:
    """vnp_IpAddr dài 7-45 ký tự: `::1` (localhost IPv6) bị VNPay từ chối."""
    try:
        ip = ipaddress.ip_address(client_ip(request))
    except ValueError:
        return "127.0.0.1"
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return "127.0.0.1" if ip.is_loopback else str(ip)


def _order_info(text: str) -> str:
    """VNPay chỉ nhận tiếng Việt không dấu, không ký tự đặc biệt."""
    return re.sub(r"[^A-Za-z0-9 ]", "", text)[:255]


@router.get("/config")
def payment_config():
    return {
        "vnpay": settings.vnpay_enabled,
        "vnpayMode": ("sandbox" if "sandbox" in settings.vnpay_url else "live") if settings.vnpay_enabled else None,
        "sepay": settings.sepay_enabled,
        "bankQr": settings.bank_qr_enabled,
        "demoTopup": settings.enable_fake_topup and not settings.live_payments_enabled,
    }


@router.post("/vnpay", status_code=201)
def create_vnpay_payment(
    payload: VnpayIn,
    request: Request,
    user: CurrentUser = Depends(current_user),
    db: Session = Depends(get_db),
):
    if not settings.vnpay_enabled:
        raise ApiError(503, "Cổng VNPay chưa được cấu hình")

    created_at = now()
    expires_at = created_at + PAYMENT_TTL
    order = None
    if payload.purpose == "TOPUP":
        if payload.amount is None:
            raise ApiError(400, "Cần nhập số tiền nạp")
        amount = payload.amount
        info = f"Nap vi Nola2Hand {amount} VND"
    else:
        if payload.orderId is None:
            raise ApiError(400, "Thiếu mã đơn hàng")
        order = load_buyer_order(db, payload.orderId, user.id)
        if payload.purpose == "DEPOSIT":
            amount = deposit_amount(order, payload.amount)
            if order.reservationExpiresAt is not None:
                if order.reservationExpiresAt <= created_at:
                    raise ApiError(409, "Đơn đã hết hạn giữ món")
                expires_at = min(expires_at, order.reservationExpiresAt)
            info = f"Dat coc don {order.code}"
        else:
            amount = remainder_amount(order)
            info = f"Thanh toan con lai don {order.code}"
        if amount < 5_000:
            raise ApiError(400, "VNPay chỉ nhận giao dịch từ 5.000đ")

    intent = PaymentIntent(
        userId=user.id,
        orderId=order.id if order else None,
        provider="VNPAY",
        purpose=payload.purpose,
        amount=amount,
        txnRef=uuid.uuid4().hex,
        createdAt=created_at,
    )
    db.add(intent)
    db.commit()
    url = vnpay.payment_url(
        txn_ref=intent.txnRef,
        amount=amount,
        order_info=_order_info(info),
        ip_addr=_client_ip(request),
        created_at=created_at,
        expires_at=expires_at,
        bank_code=payload.bankCode,
    )
    return {"paymentUrl": url, "intent": to_dict(intent)}


def _apply_to_order(db: Session, intent: PaymentIntent) -> str | None:
    """Chuyển tiền vừa nạp vào ký quỹ; trả lý do nếu không chuyển được."""
    savepoint = db.begin_nested()
    try:
        order = db.execute(select(Order).where(Order.id == intent.orderId)).scalar_one()
        if intent.purpose == "DEPOSIT":
            deposit_amount(order, intent.amount)
            deposit_from_wallet(db, order, intent.amount, "VNPAY")
        else:
            pay_remainder_from_wallet(db, order, "VNPAY", expected=intent.amount)
        savepoint.commit()
        return None
    except ApiError as error:
        savepoint.rollback()
        return error.message


def settle_vnpay(db: Session, params: dict[str, str]) -> tuple[str, str, PaymentIntent | None]:
    """Xử lý kết quả VNPay (IPN hoặc ReturnURL). Trả (RspCode, Message, intent)."""
    if not settings.vnpay_enabled:
        return "99", "Payment provider unavailable", None
    if not params.get("vnp_SecureHash"):
        return "99", "Input data required", None
    if not vnpay.verify(params):
        return "97", "Invalid signature", None
    intent = db.execute(
        select(PaymentIntent).where(PaymentIntent.txnRef == params.get("vnp_TxnRef", ""), PaymentIntent.provider == "VNPAY")
    ).scalar_one_or_none()
    if intent is None or params.get("vnp_TmnCode") != settings.vnpay_tmn_code:
        return "01", "Order not found", None
    if params.get("vnp_Amount") != str(intent.amount * 100):
        return "04", "invalid amount", intent
    if intent.status != "PENDING":
        return "02", "Order already confirmed", intent

    succeeded = vnpay.is_success(params)
    # Điều kiện status = PENDING khoá hàng: IPN và ReturnURL đến cùng lúc chỉ một bên ghi tiền.
    moved = db.execute(
        update(PaymentIntent)
        .where(PaymentIntent.id == intent.id, PaymentIntent.status == "PENDING")
        .values(
            status="SUCCEEDED" if succeeded else "FAILED",
            providerTxnNo=params.get("vnp_TransactionNo"),
            responseCode=params.get("vnp_ResponseCode"),
            bankCode=params.get("vnp_BankCode"),
            paidAt=now() if succeeded else None,
        )
    )
    if moved.rowcount == 0:
        db.rollback()
        return "02", "Order already confirmed", intent

    if succeeded:
        apply_wallet(db, intent.userId, "TOPUP", intent.amount, intent.txnRef, f"Nạp tiền qua VNPay ({vnd(intent.amount)}đ)")
        if intent.purpose != "TOPUP":
            reason = _apply_to_order(db, intent)
            if reason:
                note = f"Tiền đã vào ví SafePay vì không áp dụng được cho đơn: {reason}"
                db.execute(update(PaymentIntent).where(PaymentIntent.id == intent.id).values(note=note))
                notify(db, intent.userId, "ESCROW", "Thanh toán VNPay đã vào ví", note, {"orderId": intent.orderId})
    db.commit()
    db.refresh(intent)
    return "00", "Confirm Success", intent


@router.get("/vnpay/ipn")
def vnpay_ipn(request: Request, db: Session = Depends(get_db)):
    try:
        code, message, _ = settle_vnpay(db, dict(request.query_params))
    except Exception:
        # VNPay luôn cần JSON RspCode; 99 khiến VNPay gửi lại IPN sau.
        logger.exception("VNPay IPN")
        db.rollback()
        return {"RspCode": "99", "Message": "Unknown error"}
    return {"RspCode": code, "Message": message}


@router.get("/vnpay/return")
def vnpay_return(request: Request, db: Session = Depends(get_db)):
    """Trình duyệt quay về từ VNPay. Dữ liệu đã ký nên xử lý luôn (idempotent);
    nhờ vậy chạy local không cần IPN công khai vẫn nhận được tiền."""
    params = dict(request.query_params)
    code, message, intent = settle_vnpay(db, params)
    if code in ("97", "99"):
        raise ApiError(400, "Chữ ký VNPay không hợp lệ")
    if intent is None:
        raise ApiError(404, "Không tìm thấy giao dịch")
    return {
        "ok": intent.status == "SUCCEEDED",
        "responseCode": params.get("vnp_ResponseCode"),
        "intent": to_dict(intent),
    }


@router.get("/{intent_id}")
def get_intent(intent_id: int, user: CurrentUser = Depends(current_user), db: Session = Depends(get_db)):
    intent = db.execute(
        select(PaymentIntent).where(PaymentIntent.id == intent_id, PaymentIntent.userId == user.id)
    ).scalar_one_or_none()
    if intent is None:
        raise ApiError(404, "Không tìm thấy giao dịch")
    return to_dict(intent)

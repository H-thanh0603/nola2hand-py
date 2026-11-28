"""Đặt cọc và trả phần còn lại vào ký quỹ — dùng chung cho route ví và IPN VNPay.

Hàm ở đây không commit; nơi gọi quyết định ranh giới transaction.
"""
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import Escrow, Order
from ..serialize import to_dict
from ..utils import apply_wallet, notify, now, push_timeline, vnd

METHOD_LABELS = {"SAFEPAY_WALLET": "SafePay", "VNPAY": "VNPay"}


def load_buyer_order(db: Session, order_id: int, buyer_id: int) -> Order:
    order = db.execute(select(Order).where(Order.id == order_id)).scalar_one_or_none()
    if order is None:
        raise ApiError(404, "Không tìm thấy đơn hàng")
    if order.buyerId != buyer_id:
        raise ApiError(403, "Chỉ người mua đặt cọc được")
    return order


def deposit_amount(order: Order, requested: int | None) -> int:
    """Kiểm tra đơn còn chờ cọc và trả số tiền cọc hợp lệ (mặc định 20%)."""
    if order.status != "PENDING_DEPOSIT":
        raise ApiError(400, f"Đơn đang ở trạng thái {order.status}")
    minimum = -(-order.totalAmount * 10 // 100)  # Math.ceil(10%)
    amount = requested or -(-order.totalAmount * 20 // 100)
    if amount < minimum:
        raise ApiError(400, f"Tiền cọc tối thiểu {vnd(minimum)}đ (10%)")
    if amount > order.totalAmount:
        raise ApiError(400, "Tiền cọc không vượt quá giá trị đơn")
    return amount


def deposit_from_wallet(db: Session, order: Order, amount: int, method: str) -> tuple[Order, Escrow]:
    moment = now()
    moved = db.execute(
        update(Order)
        .where(
            Order.id == order.id,
            Order.status == "PENDING_DEPOSIT",
            (Order.reservationExpiresAt.is_(None)) | (Order.reservationExpiresAt > moment),
        )
        .values(
            status="DEPOSITED",
            depositAmount=amount,
            remainingAmount=order.totalAmount - amount,
            paymentMethod=method,
            updatedAt=moment,
        )
    )
    if moved.rowcount == 0:
        raise ApiError(409, "Đơn đã hết hạn giữ món hoặc đã được xử lý")

    apply_wallet(db, order.buyerId, "ORDER_PAYMENT", -amount, order.code, f"Đặt cọc đơn {order.code}")
    escrow = Escrow(orderId=order.id, amount=amount, status="HELD")
    db.add(escrow)
    db.flush()
    push_timeline(db, order.id, "DEPOSITED", f"Đã đặt cọc {vnd(amount)}đ qua {METHOD_LABELS.get(method, method)}")
    notify(
        db,
        order.sellerId,
        "ESCROW",
        "Người mua đã đặt cọc",
        f"Đơn {order.code} đã cọc {vnd(amount)}đ — hãy chuẩn bị gửi hàng",
        {"orderId": order.id},
    )
    updated = db.execute(select(Order).where(Order.id == order.id)).scalar_one()
    return updated, escrow


def remainder_amount(order: Order) -> int:
    if order.status not in ("DEPOSITED", "CONFIRMED", "SHIPPING", "DELIVERED") or order.remainingAmount <= 0:
        raise ApiError(400, "Đơn không còn khoản thanh toán khả dụng")
    return order.remainingAmount


def pay_remainder_from_wallet(db: Session, order: Order, method: str, expected: int | None = None) -> int:
    # update() đồng bộ luôn object trong session, nên phải giữ giá trị gốc trước khi ghi.
    remaining = remainder_amount(order)
    if expected is not None and expected != remaining:
        raise ApiError(409, "Số tiền còn lại của đơn đã thay đổi")
    moved = db.execute(
        update(Order)
        .where(Order.id == order.id, Order.status == order.status, Order.remainingAmount == remaining)
        .values(remainingAmount=0, settlementMethod="WALLET", updatedAt=now())
    )
    if moved.rowcount == 0:
        raise ApiError(409, "Đơn vừa được thanh toán hoặc thay đổi")

    escrow = db.execute(
        update(Escrow)
        .where(Escrow.orderId == order.id, Escrow.status == "HELD")
        .values(amount=Escrow.amount + remaining)
    )
    if escrow.rowcount == 0:
        raise ApiError(409, "Khoản ký quỹ không còn khả dụng")

    apply_wallet(db, order.buyerId, "ORDER_PAYMENT", -remaining, order.code, "Thanh toán phần còn lại vào ký quỹ")
    via = "ví" if method == "SAFEPAY_WALLET" else METHOD_LABELS.get(method, method)
    push_timeline(
        db,
        order.id,
        "FULLY_PAID",
        f"Đã thanh toán đủ qua {via}; toàn bộ tiền được giữ trong SafePay",
    )
    return remaining


def order_with_escrow(order: Order, escrow: Escrow) -> dict:
    payload = to_dict(order)
    payload["escrow"] = to_dict(escrow)
    return payload

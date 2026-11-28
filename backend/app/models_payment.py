"""Model thanh toán qua cổng ngoài (VNPay) — thêm tay như `models_video.py`.

Mỗi lần chuyển khách sang cổng là một `PaymentIntent`; IPN/ReturnURL chỉ được
ghi tiền khi intent còn PENDING, nên webhook lặp lại không cộng tiền hai lần.
"""
from typing import Any

from sqlalchemy import Enum, Integer, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .types import JsDateTime

PaymentPurpose = Enum("TOPUP", "DEPOSIT", "REMAINDER", name="PaymentPurpose")
PaymentIntentStatus = Enum("PENDING", "SUCCEEDED", "FAILED", name="PaymentIntentStatus")


class PaymentIntent(Base):
    __tablename__ = "PaymentIntent"

    id: Mapped[Any] = mapped_column(Integer, name="id", primary_key=True, nullable=False, autoincrement=True)
    userId: Mapped[Any] = mapped_column(Integer, name="userId", nullable=False)
    orderId: Mapped[Any] = mapped_column(Integer, name="orderId")
    provider: Mapped[Any] = mapped_column(Text, name="provider", nullable=False)
    purpose: Mapped[Any] = mapped_column(PaymentPurpose, name="purpose", nullable=False)
    amount: Mapped[Any] = mapped_column(Integer, name="amount", nullable=False)
    status: Mapped[Any] = mapped_column(
        PaymentIntentStatus, name="status", nullable=False, server_default=text("'PENDING'::\"PaymentIntentStatus\"")
    )
    txnRef: Mapped[Any] = mapped_column(Text, name="txnRef", nullable=False, unique=True)
    providerTxnNo: Mapped[Any] = mapped_column(Text, name="providerTxnNo")
    responseCode: Mapped[Any] = mapped_column(Text, name="responseCode")
    bankCode: Mapped[Any] = mapped_column(Text, name="bankCode")
    note: Mapped[Any] = mapped_column(Text, name="note")
    createdAt: Mapped[Any] = mapped_column(
        JsDateTime, name="createdAt", nullable=False, server_default=text("CURRENT_TIMESTAMP")
    )
    paidAt: Mapped[Any] = mapped_column(JsDateTime, name="paidAt")

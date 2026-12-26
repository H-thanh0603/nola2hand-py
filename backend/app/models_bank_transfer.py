"""Biên nhận SePay: lưu trước khi đối chiếu, kể cả nội dung chuyển khoản sai."""
from typing import Any
from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, Integer, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base
from .types import JsDateTime


class BankTransfer(Base):
    __tablename__ = "BankTransfer"
    __table_args__ = (
        UniqueConstraint("providerTransactionId", name="BankTransfer_providerTransactionId_key"),
        UniqueConstraint("accountNumber", "referenceCode", name="BankTransfer_bankReference_key"),
        CheckConstraint('amount > 0', name="BankTransfer_positive_amount"),
        CheckConstraint("status IN ('UNMATCHED', 'CREDITED', 'REFUNDED')", name="BankTransfer_status_check"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    providerTransactionId: Mapped[int] = mapped_column(BigInteger, nullable=False)
    bankName: Mapped[str] = mapped_column(Text, nullable=False)
    accountNumber: Mapped[str] = mapped_column(Text, nullable=False)
    referenceCode: Mapped[str | None] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    transactionAt: Mapped[Any] = mapped_column(JsDateTime, nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'UNMATCHED'"), index=True)
    reason: Mapped[str | None] = mapped_column(Text)
    intentId: Mapped[int | None] = mapped_column(ForeignKey("PaymentIntent.id"))
    creditedUserId: Mapped[int | None] = mapped_column(ForeignKey("User.id"))
    handledBy: Mapped[int | None] = mapped_column(ForeignKey("User.id"))
    resolution: Mapped[str | None] = mapped_column(Text)
    refundReference: Mapped[str | None] = mapped_column(Text)
    createdAt: Mapped[Any] = mapped_column(JsDateTime, nullable=False, server_default=text('CURRENT_TIMESTAMP'))
    handledAt: Mapped[Any] = mapped_column(JsDateTime)

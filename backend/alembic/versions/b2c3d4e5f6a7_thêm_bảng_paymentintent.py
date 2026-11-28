"""thêm bảng PaymentIntent cho thanh toán VNPay

Revision ID: b2c3d4e5f6a7
Revises: b7c8d9e0f1a2
Create Date: 2026-11-28

Chỉ THÊM bảng + enum + index; không đổi/xoá cột cũ (DB dùng chung với bản Node).
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, Sequence[str], None] = "b7c8d9e0f1a2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PURPOSE = sa.Enum("TOPUP", "DEPOSIT", "REMAINDER", name="PaymentPurpose")
STATUS = sa.Enum("PENDING", "SUCCEEDED", "FAILED", name="PaymentIntentStatus")


def upgrade() -> None:
    op.create_table(
        "PaymentIntent",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("userId", sa.Integer(), nullable=False),
        sa.Column("orderId", sa.Integer(), nullable=True),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("purpose", PURPOSE, nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("status", STATUS, server_default=sa.text("'PENDING'::\"PaymentIntentStatus\""), nullable=False),
        sa.Column("txnRef", sa.Text(), nullable=False),
        sa.Column("providerTxnNo", sa.Text(), nullable=True),
        sa.Column("responseCode", sa.Text(), nullable=True),
        sa.Column("bankCode", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("createdAt", sa.DateTime(), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("paidAt", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("txnRef", name="PaymentIntent_txnRef_key"),
    )
    op.create_index("PaymentIntent_userId_idx", "PaymentIntent", ["userId"])
    op.create_index("PaymentIntent_orderId_idx", "PaymentIntent", ["orderId"])
    # Bảng mới cũng bật RLS như mọi bảng public khác (docs/DATABASE.md §3).
    op.execute('ALTER TABLE "PaymentIntent" ENABLE ROW LEVEL SECURITY')
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON TABLE "PaymentIntent" FROM anon, authenticated;
                REVOKE ALL ON SEQUENCE "PaymentIntent_id_seq" FROM anon, authenticated;
            END IF;
        END $$
        """
    )


def downgrade() -> None:
    op.drop_index("PaymentIntent_orderId_idx", table_name="PaymentIntent")
    op.drop_index("PaymentIntent_userId_idx", table_name="PaymentIntent")
    op.drop_table("PaymentIntent")
    STATUS.drop(op.get_bind(), checkfirst=True)
    PURPOSE.drop(op.get_bind(), checkfirst=True)

"""Thêm sổ nhận chuyển khoản SePay và hàng chờ đối soát, không sửa dữ liệu cũ."""
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from alembic import op

revision = "d9e0f1a2b3c4"
down_revision = "c8d9e0f1a2b3"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "BankTransfer",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("providerTransactionId", sa.BigInteger(), nullable=False),
        sa.Column("bankName", sa.Text(), nullable=False),
        sa.Column("accountNumber", sa.Text(), nullable=False),
        sa.Column("referenceCode", sa.Text()),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("transactionAt", sa.DateTime(), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="UNMATCHED"),
        sa.Column("reason", sa.Text()),
        sa.Column("intentId", sa.Integer(), sa.ForeignKey("PaymentIntent.id")),
        sa.Column("creditedUserId", sa.Integer(), sa.ForeignKey("User.id")),
        sa.Column("handledBy", sa.Integer(), sa.ForeignKey("User.id")),
        sa.Column("resolution", sa.Text()),
        sa.Column("refundReference", sa.Text()),
        sa.Column("createdAt", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("handledAt", sa.DateTime()),
        sa.UniqueConstraint("providerTransactionId", name="BankTransfer_providerTransactionId_key"),
        sa.UniqueConstraint("accountNumber", "referenceCode", name="BankTransfer_bankReference_key"),
        sa.CheckConstraint('amount > 0', name="BankTransfer_positive_amount"),
        sa.CheckConstraint("status IN ('UNMATCHED', 'CREDITED', 'REFUNDED')", name="BankTransfer_status_check"),
    )
    op.create_index("ix_BankTransfer_status", "BankTransfer", ["status"])
    op.execute('ALTER TABLE "BankTransfer" ENABLE ROW LEVEL SECURITY')
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            REVOKE ALL ON TABLE "BankTransfer" FROM anon, authenticated;
            REVOKE ALL ON SEQUENCE "BankTransfer_id_seq" FROM anon, authenticated;
        END IF;
    END $$;""")


def downgrade():
    op.drop_table("BankTransfer")

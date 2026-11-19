"""Thêm unique index cho mã đơn và mã tranh chấp.

Mã sinh ngẫu nhiên 5 số (đơn) và 4 số (tranh chấp) nên vẫn có thể trùng; index
chặn dữ liệu trùng, code sinh mã đã thử lại trước khi ghi.

Revision ID: b7c8d9e0f1a2
Revises: a1f2c3d4e5b6
"""
from alembic import op

revision: str = "b7c8d9e0f1a2"
down_revision: str = "a1f2c3d4e5b6"


def upgrade() -> None:
    op.execute('CREATE UNIQUE INDEX IF NOT EXISTS "Order_code_key" ON "Order" ("code")')
    op.execute('CREATE UNIQUE INDEX IF NOT EXISTS "Dispute_code_key" ON "Dispute" ("code")')


def downgrade() -> None:
    op.execute('DROP INDEX IF EXISTS "Order_code_key"')
    op.execute('DROP INDEX IF EXISTS "Dispute_code_key"')

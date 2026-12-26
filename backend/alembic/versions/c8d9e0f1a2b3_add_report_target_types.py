"""Bổ sung đối tượng báo cáo gian hàng và người dùng."""

from alembic import op

revision: str = "c8d9e0f1a2b3"
down_revision: str = "b2c3d4e5f6a7"


def upgrade() -> None:
    op.execute("""ALTER TYPE "ReportTargetType" ADD VALUE IF NOT EXISTS 'SHOP'""")
    op.execute("""ALTER TYPE "ReportTargetType" ADD VALUE IF NOT EXISTS 'USER'""")


def downgrade() -> None:
    # Giữ các giá trị đã có thể được dùng trong báo cáo.
    pass

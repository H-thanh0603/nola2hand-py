"""Mở ban 7 ngày khi đã hết hạn.

shortcut: nhận diện ban 7 ngày qua marker trong banReason vì DB dùng chung với
bản Node chưa có cột hạn ban; thay bằng cột bannedUntil khi bản Node ngừng ghi.
"""
from datetime import timedelta

from sqlalchemy import update
from sqlalchemy.orm import Session

from ..models import User
from ..utils import now

BAN_7_DAYS_MARK = "khóa 7 ngày"


def lift_expired_ban(db: Session, user: User) -> bool:
    if user.status != "BANNED" or user.bannedAt is None:
        return False
    if BAN_7_DAYS_MARK not in (user.banReason or ""):
        return False
    if user.bannedAt + timedelta(days=7) > now():
        return False
    changed = db.execute(
        update(User)
        .where(User.id == user.id, User.status == "BANNED")
        .values(status="ACTIVE", banReason=None, bannedAt=None, updatedAt=now())
    )
    db.commit()
    if changed.rowcount == 0:
        return False
    user.status = "ACTIVE"
    user.banReason = None
    user.bannedAt = None
    return True

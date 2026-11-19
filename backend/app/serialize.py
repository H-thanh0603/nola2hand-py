"""Chuyển bản ghi ORM thành dict giống Prisma trả về (đủ mọi cột, trừ cột bị loại)."""
from typing import Any

from sqlalchemy import inspect


def to_dict(obj: Any, exclude: tuple[str, ...] = ()) -> dict:
    row = {column.key: getattr(obj, column.key) for column in inspect(obj).mapper.columns}
    return {key: value for key, value in row.items() if key not in exclude}


# Cột được trả về hồ sơ người dùng. Danh sách trắng để cột bí mật mới thêm
# (OTP, sessionVersion, googleId) không tự động lọt ra API.
USER_PUBLIC_FIELDS = (
    "id",
    "email",
    "fullName",
    "phone",
    "avatarUrl",
    "dateOfBirth",
    "gender",
    "bio",
    "isVerified",
    "idVerified",
    "status",
    "banReason",
    "bannedAt",
    "createdAt",
    "updatedAt",
    "canManageRoles",
    "emailVerifiedAt",
)


def public_user(obj: Any) -> dict:
    return {key: getattr(obj, key) for key in USER_PUBLIC_FIELDS}

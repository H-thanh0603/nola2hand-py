"""Trung tâm thông báo — port src/routes/notifications.js."""
from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import CurrentUser, current_user
from ..errors import ApiError
from ..models import Listing, Notification, PriceOffer
from ..pagination import paged_result, paginate
from ..serialize import to_dict

router = APIRouter()


@router.get("")
def list_notifications(
    request: Request,
    user: CurrentUser = Depends(current_user),
    db: Session = Depends(get_db),
):
    page = paginate(dict(request.query_params))
    conditions = [Notification.userId == user.id]
    if request.query_params.get("unread") == "true":
        conditions.append(Notification.isRead.is_(False))

    items = db.execute(
        select(Notification)
        .where(*conditions)
        .order_by(Notification.createdAt.desc())
        .offset(page["skip"])
        .limit(page["limit"])
    ).scalars().all()
    total = db.execute(
        select(func.count()).select_from(Notification).where(*conditions)
    ).scalar_one()
    unread_count = db.execute(
        select(func.count())
        .select_from(Notification)
        .where(Notification.userId == user.id, Notification.isRead.is_(False))
    ).scalar_one()

    offer_ids = {(item.data or {}).get("offerId") for item in items} - {None}
    offer_sellers = dict(db.execute(
        select(PriceOffer.id, Listing.sellerId)
        .join(Listing, Listing.id == PriceOffer.listingId)
        .where(PriceOffer.id.in_(offer_ids))
    ).all()) if offer_ids else {}
    payloads = []
    for item in items:
        payload = to_dict(item)
        seller_id = offer_sellers.get((item.data or {}).get("offerId"))
        if seller_id is not None:
            payload["data"] = {**payload["data"], "offerTab": "inbox" if seller_id == user.id else "mine"}
        payloads.append(payload)

    return {
        **paged_result(payloads, total, page["page"], page["limit"]),
        "unreadCount": unread_count,
    }


@router.patch("/read-all")
def read_all(user: CurrentUser = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(
        update(Notification)
        .where(Notification.userId == user.id, Notification.isRead.is_(False))
        .values(isRead=True)
    )
    db.commit()
    return {"message": "Đã đánh dấu đọc tất cả"}


@router.patch("/{notification_id}/read")
def read_one(
    notification_id: int,
    user: CurrentUser = Depends(current_user),
    db: Session = Depends(get_db),
):
    notification = db.execute(
        select(Notification).where(
            Notification.id == notification_id, Notification.userId == user.id
        )
    ).scalar_one_or_none()
    if notification is None:
        raise ApiError(404, "Không tìm thấy thông báo")

    notification.isRead = True
    db.commit()
    return to_dict(notification)

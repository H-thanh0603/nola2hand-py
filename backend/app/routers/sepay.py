import hashlib
import hmac
import json
import secrets
import time
from datetime import datetime
from urllib.parse import urlencode
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session
from ..config import settings
from ..db import get_db
from ..errors import ApiError
from ..models import PaymentIntent
from ..quota import account_limit
from ..deps import CurrentUser, current_user
from ..serialize import to_dict
from ..services.payments.sepay import TOPUP_TTL, receive_transfer
from ..utils import now

router = APIRouter()


class SepayTopupIn(BaseModel):
    amount: int = Field(strict=True, ge=10_000, le=500_000_000)


class WebhookIn(BaseModel):
    id: int = Field(strict=True, gt=0, le=9_223_372_036_854_775_807)
    gateway: str = Field(min_length=1, max_length=100)
    transactionDate: str = Field(max_length=50)
    accountNumber: str = Field(min_length=1, max_length=100)
    code: str | None = Field(None, max_length=100)
    content: str = Field(max_length=8000)
    transferType: str = Field(pattern=r'^(in|out)$')
    transferAmount: int = Field(strict=True, gt=0, le=9_000_000_000_000_000)
    referenceCode: str | None = Field(None, max_length=200)

    @field_validator('transactionDate')
    @classmethod
    def valid_time(cls, value):
        datetime.fromisoformat(value)
        return value


async def verify_webhook(request: Request):
    if not settings.sepay_enabled:
        raise ApiError(503, 'SePay chưa được cấu hình')
    raw = await request.body()
    if len(raw) > 65536:
        raise ApiError(413, 'Dữ liệu webhook quá lớn')
    timestamp = request.headers.get('X-SePay-Timestamp', '')
    if not timestamp.isascii() or not timestamp.isdecimal() or len(timestamp) > 12 or abs(time.time() - int(timestamp)) > 300:
        raise ApiError(401, 'Webhook đã hết hạn hoặc thiếu timestamp')
    expected = 'sha256=' + hmac.new(settings.sepay_webhook_secret.encode(), timestamp.encode() + b'.' + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode(), request.headers.get('X-SePay-Signature', '').encode()):
        raise ApiError(401, 'Chữ ký SePay không hợp lệ')
    try:
        request.state.sepay_payload = json.loads(raw)
    except (ValueError, UnicodeDecodeError) as error:
        raise ApiError(400, 'Webhook cần JSON hợp lệ') from error


def transfer_details(amount: int, content: str) -> dict:
    qr = 'https://vietqr.app/img?' + urlencode(dict(acc=settings.sepay_account_number, bank=settings.sepay_bank_code,
                    amount=amount, des=content, holder=settings.sepay_account_name, template='compact'))
    return {'qrUrl': qr, 'bankName': settings.sepay_bank_name, 'accountNumber': settings.sepay_account_number,
            'accountName': settings.sepay_account_name, 'content': content, 'amount': amount}


@router.post('/bank-transfer/qr')
def bank_transfer_qr(payload: SepayTopupIn, user: CurrentUser = Depends(current_user)):
    if not settings.bank_qr_enabled:
        raise ApiError(503, 'Tài khoản nhận chuyển khoản chưa được cấu hình')
    # QR thủ công chỉ hiển thị thông tin, không tạo biên nhận hay cộng ví.
    return {**transfer_details(payload.amount, f'NOLA NAP VI {user.id}'), 'manual': True}


@router.post('/sepay', status_code=201)
def create_topup(payload: SepayTopupIn, user: CurrentUser = Depends(account_limit('SEPAY_TOPUP', 30, 3_600_000)), db: Session = Depends(get_db)):
    if not settings.sepay_enabled:
        raise ApiError(503, 'SePay chưa được cấu hình')
    intent = PaymentIntent(userId=user.id, provider='SEPAY', purpose='TOPUP', amount=payload.amount,
                           txnRef='NOLA' + secrets.token_hex(10).upper(), createdAt=now())
    db.add(intent)
    db.commit()
    return {**transfer_details(payload.amount, intent.txnRef), 'intent': to_dict(intent),
            'expiresAt': intent.createdAt + TOPUP_TTL}


@router.post('/sepay/webhook', dependencies=[Depends(verify_webhook)])
def webhook(payload: WebhookIn, request: Request, db: Session = Depends(get_db)):
    if payload.accountNumber != settings.sepay_account_number or payload.gateway.casefold() != settings.sepay_bank_name.casefold():
        raise ApiError(403, 'Giao dịch không thuộc tài khoản nhận tiền của hệ thống')
    if payload.transferType == 'in':
        receive_transfer(db, payload.model_dump(), request.state.sepay_payload)
        db.commit()
    return {'success': True}

"""Đối chiếu chuyển khoản, giữ giao dịch lệch trong hàng chờ, không suy đoán người nhận."""
import re
from datetime import datetime, timedelta, timezone
from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session
from ...errors import ApiError
from ...models import AuditLog, BankTransfer, PaymentIntent, User, Wallet
from ...utils import apply_wallet, notify, now
from ..locks import lock_user

TOPUP_TTL = timedelta(minutes=30)
CODE = re.compile(r"(?<![A-Z0-9])NOLA[A-F0-9]{20}(?![A-Z0-9])")
VN_TZ = timezone(timedelta(hours=7))


def credit(db: Session, transfer: BankTransfer, user_id: int):
    lock_user(db, user_id)
    user = db.get(User, user_id)
    if user is None or user.status != 'ACTIVE':
        raise ApiError(409, 'Tài khoản nhận tiền không còn hoạt động')
    wallet = db.execute(select(Wallet).where(Wallet.userId == user_id).with_for_update()).scalar_one_or_none()
    if transfer.amount > 500_000_000 or (wallet.balance + wallet.pendingBalance if wallet else 0) + transfer.amount > 2_147_483_647:
        raise ApiError(409, 'Giao dịch vượt hạn mức ví; cần xử lý hoàn tiền thủ công')
    apply_wallet(db, user_id, 'TOPUP', transfer.amount, f'SEPAY:{transfer.providerTransactionId}', 'Nạp ví qua SePay')
    transfer.status = 'CREDITED'
    transfer.creditedUserId = user_id
    transfer.handledAt = now()
    notify(db, user_id, 'WALLET', 'Đã nạp tiền vào ví SafePay',
           f'Ví được cộng {transfer.amount:,} đ qua SePay.', {'bankTransferId': transfer.id})


def receive_transfer(db: Session, data: dict, raw_payload: dict):
    bank_time = datetime.fromisoformat(data['transactionDate'])
    if bank_time.tzinfo is None:
        bank_time = bank_time.replace(tzinfo=VN_TZ)
    bank_time = bank_time.astimezone(timezone.utc).replace(tzinfo=None)
    reference = data.get('referenceCode') or None
    values = dict(providerTransactionId=data['id'], bankName=data['gateway'], accountNumber=data['accountNumber'],
                  referenceCode=reference, content=data['content'], amount=data['transferAmount'],
                  transactionAt=bank_time, payload=raw_payload)
    inserted = db.execute(insert(BankTransfer).values(**values).on_conflict_do_nothing().returning(BankTransfer.id)).scalar_one_or_none()
    if inserted is None:
        conditions = [BankTransfer.providerTransactionId == data['id']]
        if reference:
            conditions.append((BankTransfer.accountNumber == data['accountNumber']) & (BankTransfer.referenceCode == reference))
        existing = db.execute(select(BankTransfer).where(or_(*conditions))).scalars().all()
        if len(existing) != 1 or any(getattr(existing[0], key) != values[key] for key in ('bankName', 'accountNumber', 'amount', 'content')):
            raise ApiError(409, 'Mã giao dịch bị trùng với dữ liệu khác')
        return

    transfer = db.get(BankTransfer, inserted)
    codes = set(CODE.findall(data['content'].upper()))
    declared = (data.get('code') or '').upper()
    if declared and (declared not in codes):
        transfer.reason = 'CODE_CONFLICT'
        return
    if len(codes) != 1:
        transfer.reason = 'CONTENT_MISMATCH'
        return
    intent = db.execute(select(PaymentIntent).where(PaymentIntent.txnRef == next(iter(codes)),
                         PaymentIntent.provider == 'SEPAY', PaymentIntent.purpose == 'TOPUP').with_for_update()).scalar_one_or_none()
    if intent is None:
        transfer.reason = 'UNKNOWN_CODE'
        return
    transfer.intentId = intent.id
    if intent.status != 'PENDING':
        transfer.reason = 'ALREADY_PAID'
    elif transfer.amount != intent.amount:
        transfer.reason = 'AMOUNT_MISMATCH'
    elif not intent.createdAt.replace(microsecond=0) <= bank_time <= intent.createdAt + TOPUP_TTL:
        transfer.reason = 'EXPIRED_OR_EARLY'
    else:
        try:
            credit(db, transfer, intent.userId)
        except ApiError as error:
            transfer.reason = error.message
            return
        intent.status = 'SUCCEEDED'
        intent.providerTxnNo = str(data['id'])
        intent.paidAt = now()


def resolve_transfer(db: Session, transfer_id: int, actor_id: int, payload: dict):
    transfer = db.execute(select(BankTransfer).where(BankTransfer.id == transfer_id).with_for_update()).scalar_one_or_none()
    if transfer is None:
        raise ApiError(404, 'Không tìm thấy giao dịch')
    if transfer.status != 'UNMATCHED':
        raise ApiError(409, 'Giao dịch đã được xử lý, không được cộng hoặc hoàn tiền lần nữa')
    if payload['action'] == 'CREDIT':
        if not payload.get('userId'):
            raise ApiError(400, 'Cần chọn khách hàng nhận tiền')
        # Cùng thứ tự khóa như webhook: intent trước, user/ví sau.
        intent = db.execute(select(PaymentIntent).where(PaymentIntent.id == transfer.intentId).with_for_update()).scalar_one() if transfer.intentId else None
        credit(db, transfer, payload['userId'])
        if transfer.intentId:
            if intent.userId == payload['userId'] and intent.status == 'PENDING':
                intent.note = f'Admin đối soát: yêu cầu {intent.amount} đ, thực nhận {transfer.amount} đ'
                intent.amount = transfer.amount
                intent.status = 'SUCCEEDED'
                intent.providerTxnNo = str(transfer.providerTransactionId)
                intent.paidAt = now()
    else:
        if not payload.get('refundReference'):
            raise ApiError(400, 'Cần mã chứng từ hoàn tiền thực tế')
        transfer.status = 'REFUNDED'
        transfer.refundReference = payload['refundReference']
        transfer.handledAt = now()
    transfer.handledBy = actor_id
    transfer.resolution = payload['resolution']
    db.add(AuditLog(adminId=actor_id, action='SEPAY_' + payload['action'], target=f'bank-transfer:{transfer_id}',
                    detail={**payload, 'amount': transfer.amount, 'providerTransactionId': transfer.providerTransactionId}))
    db.commit()
    db.refresh(transfer)
    return transfer

import { useState } from 'react';
import { api } from '../api';
import { ErrorState, Loading, Pagination, useAsync, useModal, useToast } from '../ui';
import { fmtDate, fmtVND } from '../utils';

const STATUSES = { UNMATCHED: 'Chờ đối soát', CREDITED: 'Đã cộng ví', REFUNDED: 'Đã hoàn tiền thủ công' };
const REASONS = { CONTENT_MISMATCH: 'Sai hoặc thiếu nội dung', UNKNOWN_CODE: 'Không tìm thấy mã nạp', CODE_CONFLICT: 'Mã và nội dung không khớp', ALREADY_PAID: 'Mã nạp đã được thanh toán', AMOUNT_MISMATCH: 'Sai số tiền', EXPIRED_OR_EARLY: 'Chuyển ngoài thời hạn mã nạp' };

function ResolutionForm({ transfer, onSaved }) {
  const { closeModal } = useModal();
  const toast = useToast();
  const [action, setAction] = useState('CREDIT');
  const [email, setEmail] = useState('');
  const [recipient, setRecipient] = useState(null);
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function lookup() {
    setBusy(true);
    setRecipient(null);
    try {
      const normalized = email.trim().toLowerCase();
      const result = await api('/admin/users?' + new URLSearchParams({ q: normalized, status: 'ACTIVE', limit: '50' }));
      const user = result.data?.find((item) => item.email.toLowerCase() === normalized);
      if (!user) throw new Error('Không tìm thấy khách hàng đang hoạt động với email này');
      setRecipient(user);
    } catch (error) { toast(error.message, 'err'); }
    finally { setBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !confirmed || (action === 'CREDIT' && !recipient)) return;
    setBusy(true);
    try {
      await api('/admin/finance/unmatched-transfers/' + transfer.id, { method: 'PATCH', body: {
        action, resolution: note.trim(), ...(action === 'CREDIT' ? { userId: recipient.id } : { refundReference: reference.trim() }),
      } });
      toast(action === 'CREDIT' ? 'Đã cộng đúng số tiền ngân hàng vào ví khách' : 'Đã ghi nhận chứng từ hoàn tiền thủ công', 'ok');
      closeModal();
      onSaved();
    } catch (error) { toast(error.message, 'err'); }
    finally { setBusy(false); }
  }

  return <form onSubmit={submit}>
    <h3>Đối soát giao dịch #{transfer.id}</h3>
    <p><b>{fmtVND(transfer.amount)}</b> · {transfer.referenceCode || transfer.providerTransactionId}</p>
    <p style={{ overflowWrap: 'anywhere' }}>Nội dung: {transfer.content || '(trống)'}</p>
    <div className="form-row"><label className="lbl" htmlFor="transfer-action">Cách xử lý</label>
      <select className="input" id="transfer-action" value={action} disabled={busy} onChange={(event) => { setAction(event.target.value); setConfirmed(false); }}>
        <option value="CREDIT">Cộng vào ví khách hàng</option><option value="REFUND">Xác nhận đã hoàn tiền ngoài hệ thống</option>
      </select></div>
    {action === 'CREDIT' ? <>
      <div className="form-row"><label className="lbl" htmlFor="recipient-email">Email tài khoản khách hàng</label>
        <input id="recipient-email" type="email" className="input" required value={email} disabled={busy} onChange={(event) => { setEmail(event.target.value); setRecipient(null); setConfirmed(false); }} />
        <button type="button" className="btn btn-line" disabled={busy || !email.trim()} onClick={lookup}>Kiểm tra khách hàng</button></div>
      {recipient && <p className="sect"><b>{recipient.fullName}</b><br />{recipient.email} · ID #{recipient.id}</p>}
    </> : <div className="form-row"><p>Chỉ ghi nhận sau khi bạn đã hoàn tiền thực tế tại ngân hàng. Nút này không tự chuyển tiền.</p>
      <label className="lbl" htmlFor="refund-reference">Mã chứng từ hoàn tiền</label><input id="refund-reference" className="input" required minLength={3} maxLength={150} value={reference} onChange={(event) => setReference(event.target.value)} /></div>}
    <div className="form-row"><label className="lbl" htmlFor="transfer-note">Căn cứ đối soát (ít nhất 10 ký tự)</label>
      <textarea id="transfer-note" className="input" required minLength={10} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} /></div>
    <label className="free-filter"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> Đã kiểm tra chứng từ và xác nhận đúng khách hàng, đúng số tiền.</label>
    <button className="btn btn-green" disabled={busy || !confirmed || (action === 'CREDIT' && !recipient)}>{busy ? 'Đang xử lý…' : 'Xác nhận xử lý giao dịch'}</button>
  </form>;
}

export default function UnmatchedTransfers() {
  const [status, setStatus] = useState('UNMATCHED');
  const [page, setPage] = useState(1);
  const { openModal } = useModal();
  const { data, loading, error, reload } = useAsync(() => api('/admin/finance/unmatched-transfers?' + new URLSearchParams({ status, page, limit: 20 })), [status, page]);
  return <>
    <p className="muted">Chuyển khoản sai nội dung, sai số tiền hoặc chưa khớp yêu cầu nạp ví được giữ tại đây để đối soát.</p>
    <div className="toolbar"><label htmlFor="transfer-status">Trạng thái</label><select id="transfer-status" className="input" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
      {Object.entries(STATUSES).map(([value, title]) => <option value={value} key={value}>{title}</option>)}
    </select><button className="btn btn-line" onClick={reload}>Tải lại</button></div>
    {loading ? <Loading /> : error ? <ErrorState error={error} /> : <>
      {(data?.data || []).map((transfer) => <article className="sect" key={transfer.id}>
        <h3>{fmtVND(transfer.amount)} · #{transfer.providerTransactionId}</h3>
        <p>{transfer.bankName} · {transfer.accountNumber} · {fmtDate(transfer.transactionAt)}</p>
        <p style={{ overflowWrap: 'anywhere' }}><b>Nội dung:</b> {transfer.content || '(trống)'}</p>
        <p><b>Tham chiếu ngân hàng:</b> {transfer.referenceCode || 'Không có'}</p>
        <p><b>Lý do đối soát:</b> {REASONS[transfer.reason] || transfer.reason || 'Đã khớp tự động'}</p>
        <p><b>Trạng thái:</b> {STATUSES[transfer.status]}</p>
        {transfer.resolution && <p>Căn cứ: {transfer.resolution}</p>}
        {transfer.creditedUserId && <p>Ví nhận tiền: khách hàng #{transfer.creditedUserId}</p>}
        {transfer.refundReference && <p>Chứng từ hoàn tiền: {transfer.refundReference}</p>}
        {transfer.handledBy && <p>Quản trị viên xử lý: #{transfer.handledBy} · {fmtDate(transfer.handledAt)}</p>}
        {transfer.status === 'UNMATCHED' && <button className="btn btn-green" onClick={() => openModal(<ResolutionForm transfer={transfer} onSaved={reload} />)}>Đối soát</button>}
      </article>)}
      {!data?.data?.length && <p className="empty">Không có giao dịch ở trạng thái này.</p>}
      <Pagination meta={data?.meta} onPage={setPage} />
    </>}
  </>;
}

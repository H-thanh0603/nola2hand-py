import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import Chart from 'chart.js/auto';
import { api, IMAGE_TYPES, MAX_IMAGE_BYTES, uploadFile } from '../api';
import { useSession } from '../session';
import OrderDetail from './OrderDetail';
import UnmatchedTransfers from './UnmatchedTransfers';
import {
  Icon,
  Avatar,
  StatusPill,
  WorkflowBadge,
  Pagination,
  Loading,
  useAsync,
  EvidenceGrid,
  useToast,
  useModal,
} from '../ui';
import { fmtVND, fmtDate, img, onImgError, cleanLabel } from '../utils';
import {
  ORDER_ST,
  USER_STATUS_NAMES,
  LISTING_STATUS_NAMES,
  DISPUTE_STATUS_NAMES,
  DISPUTE_DECISIONS,
  REPORT_STATUS_NAMES,
  AUDIT_ACTIONS,
  FEE_KIND_NAMES,
  PROMO_STATUS_NAMES,
  WORKFLOW_LABELS,
  ROLE_NAMES,
  TXN_TYPE_NAMES,
  lbl,
} from '../constants';

const ADMIN_TABS = {
  content: [
    ['dashboard', '📊 Tổng quan'],
    ['pending', '📝 Tin chờ duyệt'],
    ['reports', '🚩 Báo cáo'],
    ['promos', '🎟️ Khuyến mãi'],
    ['banners', '🖼️ Banner'],
    ['users', '👥 Người dùng'],
    ['reviews', '⭐ Đánh giá'],
    ['audit', '📋 Nhật ký quản trị'],
  ],
  finance: [
    ['overview', '📊 Tổng quan'],
    ['charts', '📈 Thống kê'],
    ['orders', '🧾 Đơn hàng'],
    ['transactions', '💳 Giao dịch'],
    ['unmatched-transfers', 'Giao dịch ngoài lề'],
    ['disputes', '⚖️ Tranh chấp'],
    ['fees', '💰 Phí dịch vụ'],
    ['withdrawals', '💸 Yêu cầu rút tiền'],
    ['permissions', '🔐 Phân quyền'],
    ['returns', '↩️ Trả hàng'],
    ['audit', '📋 Nhật ký quản trị'],
    ['reviews', '⭐ Đánh giá'],
  ],
};

const TAB_ICONS = {
  dashboard: 'grid',
  overview: 'grid',
  charts: 'chart',
  pending: 'box',
  orders: 'orders',
  transactions: 'wallet',
  'unmatched-transfers': 'wallet',
  withdrawals: 'wallet',
  disputes: 'shield',
  fees: 'chart',
  audit: 'orders',
  reviews: 'star',
  reports: 'shield',
  promos: 'gift',
  banners: 'grid',
  users: 'user',
  permissions: 'shield',
  returns: 'return',
};

const STATUS_NAMES = {
  ...REPORT_STATUS_NAMES,
  ...DISPUTE_STATUS_NAMES,
  ...LISTING_STATUS_NAMES,
  ...USER_STATUS_NAMES,
  ...WORKFLOW_LABELS,
};

const today = () => new Date().toISOString().slice(0, 10);
const daysFromNow = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

function queryString(params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value != null) query.set(key, String(value));
  });
  return query.toString();
}

function LoadError({ error }) {
  return (
    <p role="alert" style={{ color: 'var(--red)' }}>
      ⚠️ {error?.message || 'Đã có lỗi xảy ra'}
    </p>
  );
}

/* ---------------- audit detail ---------------- */
function AuditDetail({ detail }) {
  const d = detail || {};
  const rows = [];
  if (d.refundAmount != null) rows.push(['Hoàn vào ví', fmtVND(d.refundAmount)]);
  if (d.codAmount) rows.push(['COD hoàn ngoài ví', fmtVND(d.codAmount)]);
  if (d.amount != null) rows.push(['Số tiền', fmtVND(d.amount)]);
  if (d.fee != null) rows.push(['Phí', fmtVND(d.fee)]);
  if (d.decision) rows.push(['Quyết định', DISPUTE_DECISIONS[d.decision] || d.decision]);
  if (d.action) {
    rows.push([
      'Hành động',
      { APPROVE: 'Đã duyệt', REJECT: 'Từ chối', DELETE: 'Đã xóa' }[d.action] || d.action,
    ]);
  }
  if (Array.isArray(d.roles)) {
    rows.push(['Vai trò', d.roles.map((role) => ROLE_NAMES[role] || role).join(', ')]);
  }
  if (d.reportId != null) rows.push(['Báo cáo', '#' + d.reportId]);
  if (d.resolution) rows.push(['Ghi chú xử lý', d.resolution]);
  if (d.transferReference) rows.push(['Chứng từ', d.transferReference]);
  if (d.reason) rows.push(['Lý do', d.reason]);
  if (d.note) rows.push(['Ghi chú', d.note]);
  return rows.length ? (
    <dl className="audit-list">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  ) : (
    <p className="muted">Không có chi tiết.</p>
  );
}

/* ---------------- shared list ---------------- */
function AdminList({ url, statuses, render }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => api(url + '?' + queryString({ page, limit: 10, q: appliedQ, status })),
    [url, page, appliedQ, status],
  );

  function submit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedQ(q.trim());
  }

  return (
    <>
      <form className="toolbar" onSubmit={submit}>
        <label className="lbl" htmlFor="admin-search">
          Tìm kiếm
        </label>
        <input
          className="input"
          id="admin-search"
          maxLength={150}
          placeholder="Nhập từ khóa"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
        {statuses && (
          <select
            className="input"
            aria-label="Trạng thái"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {statuses.map((item) => (
              <option key={item} value={item}>
                {lbl(STATUS_NAMES, item)}
              </option>
            ))}
          </select>
        )}
        <button className="btn btn-green">Tìm</button>
      </form>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          {(data?.data || []).map((item) => (
            <Fragment key={item.id}>{render(item, reload)}</Fragment>
          ))}
          {!data?.data?.length && <div className="empty">Không có kết quả phù hợp.</div>}
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- moderation cards ---------------- */
function PendingCard({ listing, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');

  async function moderate(action) {
    let reason;
    if (action === 'REJECT') {
      reason = window.prompt('Lý do từ chối:');
      if (reason === null) return;
    }
    setBusy(action);
    try {
      await api(`/listings/admin/${listing.id}/moderate`, {
        method: 'PATCH',
        body: { action, reason: reason || undefined },
      });
      toast('Đã xử lý', 'ok');
      onChanged();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy('');
    }
  }

  return (
    <article className="sect">
      <div style={{ display: 'flex', gap: 14 }}>
        <EvidenceGrid urls={(listing.images || []).map((image) => image.url)} />
        <div style={{ flex: 1 }}>
          <b>{listing.title}</b>
          <div className="muted" style={{ fontSize: 12 }}>
            {listing.seller?.fullName || ''} · {fmtVND(listing.price)} ·{' '}
            {fmtDate(listing.createdAt)}
          </div>
          <p style={{ fontSize: 13, marginTop: 6 }}>
            {(listing.description || '').slice(0, 200)}...
          </p>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => moderate('APPROVE')}>
          ✅ Duyệt
        </button>
        <button
          className="btn btn-line btn-sm"
          style={{ color: 'var(--red)' }}
          disabled={!!busy}
          onClick={() => moderate('REJECT')}
        >
          ❌ Từ chối
        </button>
      </div>
    </article>
  );
}

function ReportCard({ report, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [resolution, setResolution] = useState('');

  async function handle(status, action = 'NONE') {
    if (status === 'RESOLVED' && !resolution.trim()) {
      toast('Vui lòng nhập ghi chú xử lý (VD: Đã cảnh cáo)', 'err');
      return;
    }
    
    setBusy(status + action);
    try {
      await api(`/reports/admin/${report.id}`, {
        method: 'PATCH',
        body: {
          status,
          action,
          resolution: resolution.trim() || 'Không vi phạm',
        },
      });
      toast('Đã cập nhật báo cáo', 'ok');
      onChanged();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy('');
      setShowForm(false);
    }
  }

  const open = ['NEW', 'REVIEWING'].includes(report.status);
  const targetTypeLabel = {
    SHOP: 'Gian hàng', USER: 'Người dùng', LISTING: 'Tin đăng', MESSAGE: 'Tin nhắn', COMMENT: 'Bình luận'
  }[report.targetType] || report.targetType;

  return (
    <article className="sect" style={{ marginBottom: 16 }}>
      {/* HEADER ROW */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <div>
          <span className="badge b-blue" style={{ marginRight: 8 }}>{targetTypeLabel} #{report.targetId}</span>
          <b>{report.reason}</b>
        </div>
        <span className="pill p-bad">{lbl(REPORT_STATUS_NAMES, report.status)}</span>
      </div>
      
      <p style={{ fontSize: 13, margin: '8px 0', color: 'var(--mut)' }}>{report.description || 'Không có mô tả chi tiết'}</p>
      
      <p className="muted" style={{ fontSize: 12 }}>
        Người báo cáo: <b>{report.reporter?.fullName || 'Ẩn danh'}</b> · {fmtDate(report.createdAt)}
        {report.targetUserId && ` · Đối tượng: ID ${report.targetUserId}`}
      </p>

      {/* BODY: action buttons or resolved state */}
      {open ? (
        <>
          {/* Notification for admin to act */}
          {!showForm ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button 
                className="btn btn-green btn-sm" 
                onClick={() => { setShowForm(true); }}
              >
                Xử lý báo cáo
              </button>
              <button 
                className="btn btn-line btn-sm" 
                disabled={!!busy} 
                onClick={() => handle('DISMISSED', 'NONE')}
              >
                Bỏ qua (không vi phạm)
              </button>
            </div>
          ) : (
            <div style={{ marginTop: 12, padding: 12, background: 'var(--green-soft)', borderRadius: 8 }}>
              <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Nhập ghi chú và chọn hành động:</p>
              <textarea 
                className="input" 
                rows={2} 
                placeholder="Ghi chú xử lý (VD: Đã cảnh cáo người bán)" 
                value={resolution} 
                onChange={(e) => setResolution(e.target.value)}
                style={{ marginBottom: 8 }}
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button 
                  className="btn btn-green btn-sm" 
                  disabled={busy !== ''} 
                  onClick={() => handle('RESOLVED', 'WARN_USER')}
                >
                  {busy === 'RESOLVEDWARN_USER' ? 'Đang xử lý...' : 'Cảnh cáo'}
                </button>
                {report.targetUserId && (
                  <button 
                    className="btn btn-red btn-sm" 
                    disabled={busy !== ''} 
                    onClick={() => handle('RESOLVED', 'BAN_PERMANENT')}
                  >
                    {busy === 'RESOLVEDBAN_PERMANENT' ? 'Đang xử lý...' : 'Khóa vĩnh viễn'}
                  </button>
                )}
                {report.targetType === 'LISTING' && (
                  <button 
                    className="btn btn-line btn-sm" 
                    disabled={busy !== ''} 
                    onClick={() => handle('RESOLVED', 'REMOVE_CONTENT')}
                  >
                    {busy === 'RESOLVEDREMOVE_CONTENT' ? 'Đang xử lý...' : 'Gỡ nội dung'}
                  </button>
                )}
                <button 
                  className="btn btn-line btn-sm" 
                  disabled={busy !== ''} 
                  onClick={() => setShowForm(false)}
                >
                  Hủy
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div style={{ padding: 8, background: '#f6f9f7', borderRadius: 6, marginTop: 12 }}>
          <p style={{ fontSize: 13 }}>
            <b>Trạng thái:</b> {lbl(REPORT_STATUS_NAMES, report.status)} 
            {report.resolution && <> · <b>Ghi chú:</b> {report.resolution}</>}
          </p>
        </div>
      )}
    </article>
  );
}

function DisputeCard({ dispute, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');

  async function resolve(decision) {
    const resolution = window.prompt('Ghi lý do và bằng chứng cho quyết định xử lý:');
    if (!resolution?.trim()) return;
    setBusy(decision);
    try {
      await api(`/disputes/admin/${dispute.id}/resolve`, {
        method: 'PATCH',
        body: { decision, resolution: resolution.trim() },
      });
      toast('Đã xử lý tranh chấp', 'ok');
      onChanged();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy('');
    }
  }

  const open = ['OPEN', 'REVIEWING'].includes(dispute.status);
  return (
    <article className="sect">
      <h3>
        {dispute.code} · Đơn {dispute.order?.code}
      </h3>
      <p>
        <b>{dispute.reason}</b> · {lbl(DISPUTE_STATUS_NAMES, dispute.status)}
      </p>
      <p className="preview-description">{dispute.description}</p>
      <p className="muted">
        Người mua: {dispute.buyer?.fullName || ''} · Người bán: {dispute.seller?.fullName || ''}
      </p>
      <EvidenceGrid urls={(dispute.evidences || []).map((evidence) => evidence.url)} />
      {open ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => resolve('BUYER_WINS')}>
            Hoàn tiền người mua
          </button>
          <button className="btn btn-dark btn-sm" disabled={!!busy} onClick={() => resolve('SELLER_WINS')}>
            Giải ngân người bán
          </button>
          <button className="btn btn-line btn-sm" disabled={!!busy} onClick={() => resolve('SPLIT')}>
            Chia đôi
          </button>
          <button className="btn btn-line btn-sm" disabled={!!busy} onClick={() => resolve('REJECT')}>
            Bác khiếu nại
          </button>
        </div>
      ) : (
        <p>{dispute.resolution || ''}</p>
      )}
    </article>
  );
}

function WithdrawalCard({ withdrawal: w, onChanged }) {
  const toast = useToast();
  const { user } = useSession();
  const [busy, setBusy] = useState('');
  const canHandle = w.userId !== user?.id;

  async function act(action) {
    const resolution = window.prompt('Lý do / ghi chú xử lý:');
    if (!resolution?.trim()) return;
    let transferReference;
    if (action === 'PAY') {
      transferReference = window.prompt('Mã chứng từ chuyển khoản thực tế:');
      if (!transferReference?.trim()) return;
    }
    setBusy(action);
    try {
      await api(`/admin/finance/withdrawals/${w.id}`, {
        method: 'PATCH',
        body: { action, resolution: resolution.trim(), transferReference },
      });
      toast('Đã cập nhật yêu cầu', 'ok');
      onChanged();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy('');
    }
  }

  return (
    <article className="workflow-card">
      <h3>{w.user?.fullName || w.reference}</h3>
      <WorkflowBadge status={w.status} />
      <p>
        Rút {fmtVND(w.amount)} · phí {fmtVND(w.fee)}
      </p>
      <p>
        {w.bankName} · {w.accountNumber} · {w.accountName}
      </p>
      <p className="muted">
        {fmtDate(w.createdAt)}
        {w.paidAt ? ' · chuyển ' + fmtDate(w.paidAt) : ''}
      </p>
      {w.resolution && <p>{w.resolution}</p>}
      {w.transferReference && <p>Chứng từ: {w.transferReference}</p>}
      <div className="workflow-actions">
        {canHandle && w.status === 'PENDING' && (
          <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('APPROVE')}>
            Duyệt
          </button>
        )}
        {canHandle && w.status === 'APPROVED' && (
          <>
            <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('PAY')}>
              Ghi nhận đã chuyển
            </button>
            <button className="btn btn-line btn-sm" disabled={!!busy} onClick={() => act('FAIL')}>
              Chuyển thất bại
            </button>
          </>
        )}
        {canHandle && ['PENDING', 'APPROVED'].includes(w.status) && (
          <button className="btn btn-line btn-sm" disabled={!!busy} onClick={() => act('REJECT')}>
            Từ chối và hoàn giữ
          </button>
        )}
      </div>
    </article>
  );
}

function AdminReturnActionModal({ request, action, onDone, close }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const titles = {
    APPROVE: 'Duyệt yêu cầu trả hàng',
    REJECT: 'Từ chối yêu cầu trả hàng',
    RECEIVE: 'Xác nhận đã nhận hàng trả',
    REFUND: 'Hoàn tiền qua ví SafePay',
  };

  async function submit(e) {
    e.preventDefault();
    if (!note.trim()) {
      toast('Vui lòng nhập thông tin', 'err');
      return;
    }
    setBusy(true);
    try {
      await api(`/returns/${request.id}`, { method: 'PATCH', body: { action, note: note.trim() } });
      toast('Đã cập nhật tiến trình trả hàng', 'ok');
      close();
      onDone();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 14 }}>{titles[action] || 'Xử lý trả hàng'}</h3>
      <div className="form-row">
        <label className="lbl">Ghi chú xử lý *</label>
        <textarea className="input" rows={3} value={note} onChange={e => setNote(e.target.value)} required />
      </div>
      <button className="btn btn-green" style={{ width: '100%', marginTop: 10 }} disabled={busy}>
        {busy ? 'Đang xử lý...' : 'Xác nhận'}
      </button>
    </form>
  );
}

function ReturnCard({ request: r, onChanged }) {
  const toast = useToast();
  const { openModal, closeModal } = useModal();
  const [busy, setBusy] = useState('');
  const order = r.order || {};

  function act(action) {
    openModal(<AdminReturnActionModal request={r} action={action} onDone={onChanged} close={closeModal} />);
  }

  return (
    <article className="workflow-card">
      <h3>
        <Link to={`/admin/orders/${order.id}`}>Đơn {order.code}</Link> · {order.listing?.title || ''}
      </h3>
      <WorkflowBadge status={r.status} />
      <ol className="return-progress">
        {['REQUESTED', 'APPROVED', 'SHIPPED', 'RECEIVED', 'REFUNDED'].map((status) => (
          <li key={status} className={status === r.status ? 'on' : ''}>
            {WORKFLOW_LABELS[status]}
          </li>
        ))}
      </ol>
      <p>{r.reason}</p>
      <p>
        Hoàn vào ví: <b>{fmtVND(r.refundAmount)}</b>
        {r.codAmount ? <> · COD hoàn ngoài ví: <b>{fmtVND(r.codAmount)}</b></> : null}
      </p>
      <p className="muted">
        Người mua: {order.buyer?.fullName || ''} · Người bán: {order.seller?.fullName || ''} ·{' '}
        {fmtDate(r.requestedAt)}
      </p>
      {r.trackingCode && <p>Gửi trả: {r.trackingCode}</p>}
      {r.receivedNote && <p>Nhận lại: {r.receivedNote}</p>}
      {r.codReference && (
        <p>
          Chứng từ COD: {r.codReference} ·{' '}
          {r.codConfirmedAt ? 'buyer đã xác nhận' : 'chờ buyer xác nhận'}
        </p>
      )}
      {r.resolution && <p>Ghi chú: {r.resolution}</p>}
      <EvidenceGrid urls={r.evidences || []} />
      <div className="workflow-actions">
        {r.status === 'REQUESTED' && (
          <>
            <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('APPROVE')}>
              Duyệt trả hàng
            </button>
            <button className="btn btn-line btn-sm" disabled={!!busy} onClick={() => act('REJECT')}>
              Từ chối
            </button>
          </>
        )}
        {r.status === 'SHIPPED' && (
          <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('RECEIVE')}>
            Xác nhận đã nhận hàng trả
          </button>
        )}
        {r.status === 'RECEIVED' && (
          <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('REFUND')}>
            Hoàn tiền SafePay
          </button>
        )}
      </div>
    </article>
  );
}

/* ---------------- content views ---------------- */
function ContentOverview() {
  const { data, loading, error } = useAsync(
    () =>
      Promise.all([
        api('/admin/users/stats'),
        api('/reports/admin/stats'),
        api('/listings/admin/pending?limit=1'),
      ]),
    [],
  );
  if (loading) return <Loading />;
  if (error) return <LoadError error={error} />;
  const [users, reports, pending] = data;
  return (
    <>
      <div className="stat-grid">
        <div className="stat">
          <div className="t">Tổng người dùng</div>
          <div className="v">{users.total || 0}</div>
        </div>
        <div className="stat">
          <div className="t">Đang hoạt động</div>
          <div className="v" style={{ color: 'var(--green-dark)' }}>{users.active || 0}</div>
        </div>
        <div className="stat">
          <div className="t">Tin chờ duyệt</div>
          <div className="v" style={{ color: 'var(--amber)' }}>{pending.meta?.total || 0}</div>
        </div>
        <div className="stat">
          <div className="t">Báo cáo mới</div>
          <div className="v" style={{ color: 'var(--red)' }}>{reports.new || 0}</div>
        </div>
      </div>
      <div className="row2" style={{ alignItems: 'start' }}>
        <div className="sect">
          <h2>📝 Cần xử lý</h2>
          <p className="muted">
            {pending.meta?.total || 0} tin chờ duyệt · {reports.new || 0} báo cáo mới ·{' '}
            {reports.reviewing || 0} báo cáo đang xem xét.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link className="btn btn-green btn-sm" to="/admin/pending">Duyệt tin</Link>
            <Link className="btn btn-line btn-sm" to="/admin/reports">Xem báo cáo</Link>
            <Link className="btn btn-line btn-sm" to="/admin/users">Quản lý người dùng</Link>
          </div>
        </div>
        <div className="sect">
          <h2>👥 Tài khoản</h2>
          <p className="muted">
            {users.pendingVerification || 0} chờ xác minh · {users.banned || 0} đã khóa.
          </p>
          <Link className="btn btn-line btn-sm" to="/admin/users">Mở danh sách</Link>
        </div>
      </div>
    </>
  );
}

function PendingView() {
  return (
    <AdminList
      url="/listings/admin/pending"
      render={(listing, reload) => <PendingCard listing={listing} onChanged={reload} />}
    />
  );
}

function ReportsView() {
  return (
    <AdminList
      url="/reports/admin/all"
      statuses={['NEW', 'REVIEWING', 'RESOLVED', 'DISMISSED']}
      render={(report, reload) => <ReportCard report={report} onChanged={reload} />}
    />
  );
}

function AuditView() {
  return (
    <AdminList
      url="/admin/audit"
      render={(entry) => (
        <article className="sect">
          <h3>
            {lbl(AUDIT_ACTIONS, entry.action)} · {entry.target}
          </h3>
          <p>
            {entry.admin?.fullName || ''} · {fmtDate(entry.createdAt)}
          </p>
          <AuditDetail detail={entry.detail} />
        </article>
      )}
    />
  );
}

function ReviewsView() {
  const { data, loading, error } = useAsync(() => api('/reviews/insights'), []);
  if (loading) return <Loading />;
  if (error) return <LoadError error={error} />;
  return (
    <section className="sect">
      <p className="muted">
        Tối đa 500 đánh giá mới nhất; nhãn ước lượng không thay thế nội dung gốc.
      </p>
      <div className="stat-grid">
        {data.sentiments.map((item) => (
          <div className="stat" key={item.sentiment}>
            <div className="t">
              {{ POSITIVE: 'Tích cực', NEUTRAL: 'Trung lập', NEGATIVE: 'Tiêu cực' }[
                item.sentiment
              ] || item.sentiment}
            </div>
            <div className="v">{item.count}</div>
          </div>
        ))}
      </div>
      <p>
        Điểm trung bình {Number(data.averageRating || 0).toFixed(1)}/5 · {data.sampleSize} đánh
        giá · {data.sources.ai} nhãn AI, {data.sources.local} nhãn cục bộ.
      </p>
      <h3>Vấn đề thường gặp</h3>
      {data.issues.map((issue) => (
        <p key={issue.name}>
          {issue.name}: <b>{issue.count}</b>
        </p>
      ))}
    </section>
  );
}

/* ---------------- users ---------------- */
function UsersView() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const stats = useAsync(() => api('/admin/users/stats'), []);
  const list = useAsync(
    () => api('/admin/users?' + queryString({ page, limit: 10, q: appliedQ, status })),
    [page, appliedQ, status],
  );
  const reload = () => {
    list.reload();
    stats.reload();
  };

  async function lockUser(target, action) {
    let reason = 'Mở khoá bởi admin';
    if (action === 'lock') {
      reason = window.prompt('Lý do khoá tài khoản:');
      if (!reason) return;
    }
    setBusy(`${target.id}:${action}`);
    try {
      await api(`/admin/users/${target.id}/${action}`, { method: 'PATCH', body: { reason } });
      toast('Đã cập nhật', 'ok');
      reload();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy('');
    }
  }

  async function verifyUser(target) {
    setBusy(`${target.id}:verify`);
    try {
      await api(`/admin/users/${target.id}/verify`, { method: 'PATCH' });
      toast('Đã duyệt xác minh', 'ok');
      reload();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy('');
    }
  }

  function submit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedQ(q.trim());
  }

  return (
    <>
      <div className="stat-grid">
        <div className="stat">
          <div className="t">Tổng người dùng</div>
          <div className="v">{stats.data?.total ?? '—'}</div>
        </div>
        <div className="stat">
          <div className="t">Đang hoạt động</div>
          <div className="v" style={{ color: 'var(--green-dark)' }}>{stats.data?.active ?? '—'}</div>
        </div>
        <div className="stat">
          <div className="t">Chờ xác minh</div>
          <div className="v" style={{ color: 'var(--amber)' }}>{stats.data?.pendingVerification ?? '—'}</div>
        </div>
        <div className="stat">
          <div className="t">Đã khóa</div>
          <div className="v" style={{ color: 'var(--red)' }}>{stats.data?.banned ?? '—'}</div>
        </div>
      </div>
      <form className="toolbar" onSubmit={submit}>
        <input
          className="input"
          placeholder="Tên, email hoặc số điện thoại"
          value={q}
          maxLength={150}
          onChange={(event) => setQ(event.target.value)}
        />
        <select
          className="input"
          aria-label="Trạng thái"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {Object.keys(USER_STATUS_NAMES).map((item) => (
            <option key={item} value={item}>{USER_STATUS_NAMES[item]}</option>
          ))}
        </select>
        <button className="btn btn-green">Tìm</button>
      </form>
      {list.loading ? (
        <Loading />
      ) : list.error ? (
        <LoadError error={list.error} />
      ) : (
        <>
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Người dùng</th>
                  <th>Email</th>
                  <th>Vai trò</th>
                  <th>Trạng thái</th>
                  <th>Xác minh</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(list.data?.data || []).map((target) => (
                  <tr key={target.id}>
                    <td>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        <Avatar user={target} size={32} />
                        <b>{target.fullName}</b>
                      </div>
                    </td>
                    <td className="muted">{target.email}</td>
                    <td>
                      {(target.roles || []).map((role) => (
                        <span className="pill p-info" style={{ marginRight: 4 }} key={role}>
                          {ROLE_NAMES[role] || role}
                        </span>
                      ))}
                    </td>
                    <td>
                      {target.status === 'BANNED' ? (
                        <span className="pill p-bad">Đã khoá</span>
                      ) : (
                        <span className={`pill ${target.status === 'ACTIVE' ? 'p-ok' : 'p-warn'}`}>
                          {USER_STATUS_NAMES[target.status] || target.status}
                        </span>
                      )}
                    </td>
                    <td>
                      {target.idVerified ? (
                        <span className="pill p-ok">Đã xác minh</span>
                      ) : (
                        <button
                          className="btn btn-line btn-sm"
                          disabled={busy === `${target.id}:verify`}
                          onClick={() => verifyUser(target)}
                        >
                          Duyệt xác minh
                        </button>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {target.status === 'BANNED' ? (
                        <button
                          className="btn btn-green btn-sm"
                          disabled={busy === `${target.id}:unlock`}
                          onClick={() => lockUser(target, 'unlock')}
                        >
                          Mở khoá
                        </button>
                      ) : (
                        <button
                          className="btn btn-line btn-sm"
                          style={{ color: 'var(--red)' }}
                          disabled={busy === `${target.id}:lock`}
                          onClick={() => lockUser(target, 'lock')}
                        >
                          Khoá
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!list.data?.data?.length && <div className="empty">Không có người dùng phù hợp.</div>}
          <Pagination meta={list.data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- promos ---------------- */
function PromoForm({ promo, onSaved, close }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    code: promo?.code || '',
    name: promo?.name || '',
    type: promo?.type || 'VOUCHER',
    discountType: promo?.discountType || 'AMOUNT',
    discountValue: promo?.discountValue ?? 10000,
    minOrder: promo?.minOrder ?? 0,
    from: promo?.startsAt ? new Date(promo.startsAt).toISOString().slice(0, 10) : today(),
    to: promo?.endsAt ? new Date(promo.endsAt).toISOString().slice(0, 10) : daysFromNow(30),
    status: promo?.status || 'ACTIVE',
  });
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const body = {
        code: form.code || undefined,
        name: form.name,
        type: form.type,
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        minOrder: Number(form.minOrder) || 0,
        startsAt: new Date(form.from).toISOString(),
        endsAt: new Date(form.to).toISOString(),
        status: form.status,
      };
      if (promo) {
        await api(`/promos/admin/${promo.id}`, { method: 'PATCH', body });
      } else {
        await api('/promos/admin', { method: 'POST', body });
      }
      toast(promo ? 'Đã cập nhật khuyến mãi' : 'Đã tạo khuyến mãi', 'ok');
      close();
      onSaved();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 14 }}>🎟️ {promo ? 'Sửa khuyến mãi' : 'Tạo khuyến mãi'}</h3>
      <div className="form-row">
        <label className="lbl">Mã *</label>
        <input className="input" value={form.code} onChange={set('code')} placeholder="VD: GIAM10K" />
      </div>
      <div className="form-row">
        <label className="lbl">Tên *</label>
        <input className="input" value={form.name} onChange={set('name')} required />
      </div>
      <div className="row2">
        <div className="form-row">
          <label className="lbl">Loại KM</label>
          <select className="input" value={form.type} onChange={set('type')}>
            <option value="VOUCHER">Voucher giảm giá</option>
            <option value="FREESHIP">Miễn phí ship</option>
            <option value="PLATFORM_FEE_DISCOUNT">Giảm phí sàn</option>
            <option value="BOOST">Đẩy tin</option>
          </select>
        </div>
        <div className="form-row">
          <label className="lbl">Kiểu giảm</label>
          <select className="input" value={form.discountType} onChange={set('discountType')}>
            <option value="AMOUNT">Giảm tiền (đ)</option>
            <option value="PERCENT">Giảm %</option>
          </select>
        </div>
      </div>
      <div className="row2">
        <div className="form-row">
          <label className="lbl">Giá trị *</label>
          <input className="input" type="number" value={form.discountValue} onChange={set('discountValue')} required />
        </div>
        <div className="form-row">
          <label className="lbl">Đơn tối thiểu (đ)</label>
          <input className="input" type="number" value={form.minOrder} onChange={set('minOrder')} />
        </div>
      </div>
      <div className="row2">
        <div className="form-row">
          <label className="lbl">Từ ngày</label>
          <input className="input" type="date" value={form.from} onChange={set('from')} />
        </div>
        <div className="form-row">
          <label className="lbl">Đến ngày</label>
          <input className="input" type="date" value={form.to} onChange={set('to')} />
        </div>
      </div>
      <div className="form-row">
        <label className="lbl">Trạng thái</label>
        <select className="input" value={form.status} onChange={set('status')}>
          {Object.keys(PROMO_STATUS_NAMES).map((status) => (
            <option key={status} value={status}>{PROMO_STATUS_NAMES[status]}</option>
          ))}
        </select>
      </div>
      <button className="btn btn-green" style={{ width: '100%' }} disabled={busy}>
        {promo ? 'Lưu thay đổi' : 'Tạo & kích hoạt'}
      </button>
    </form>
  );
}

function PromosView() {
  const toast = useToast();
  const { openModal, closeModal } = useModal();
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const { data, loading, error, reload } = useAsync(
    () => api(`/promos/admin/all?page=${page}&limit=20`),
    [page],
  );
  const promos = data?.data || [];

  async function remove(promo) {
    if (!window.confirm('Xoá?')) return;
    setDeleting(promo.id);
    try {
      await api('/promos/admin/' + promo.id, { method: 'DELETE' });
      toast('Đã xoá', 'ok');
      reload();
    } catch (caught) {
      toast(caught.message, 'err');
    } finally {
      setDeleting(null);
    }
  }

  function edit(promo) {
    openModal(<PromoForm promo={promo} close={closeModal} onSaved={reload} />);
  }

  return (
    <>
      <div className="admin-page-actions">
        <button className="btn btn-green btn-sm" onClick={() => edit(null)}>+ Tạo mới</button>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Tên</th>
                  <th>Giảm</th>
                  <th>Hiệu lực</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {promos.map((promo) => (
                  <tr key={promo.id}>
                    <td><b style={{ fontFamily: 'monospace' }}>{promo.code}</b></td>
                    <td>{promo.name}</td>
                    <td>
                      <b>
                        {promo.discountType === 'PERCENT'
                          ? promo.discountValue + '%'
                          : fmtVND(promo.discountValue)}
                      </b>
                    </td>
                    <td className="muted" style={{ fontSize: 11.5 }}>
                      {fmtDate(promo.startsAt)} → {fmtDate(promo.endsAt)}
                    </td>
                    <td>
                      {promo.status === 'ACTIVE' ? (
                        <span className="pill p-ok">Đang chạy</span>
                      ) : (
                        <span className="pill p-mut">
                          {PROMO_STATUS_NAMES[promo.status] || promo.status}
                        </span>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn btn-line btn-sm" onClick={() => edit(promo)}>Sửa</button>{' '}
                      <button
                        className="btn btn-line btn-sm"
                        style={{ color: 'var(--red)' }}
                        disabled={deleting === promo.id}
                        onClick={() => remove(promo)}
                      >
                        Xoá
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!promos.length && <div className="empty">Chưa có khuyến mãi.</div>}
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- banners ---------------- */
function BannerForm({ banner, onSaved, close }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    title: banner?.title || '',
    imageUrl: banner?.imageUrl || '',
    position: banner?.position || 'HOME_HERO',
    from: banner?.startsAt ? new Date(banner.startsAt).toISOString().slice(0, 10) : today(),
    to: banner?.endsAt ? new Date(banner.endsAt).toISOString().slice(0, 10) : daysFromNow(30),
    status: banner?.status || 'ACTIVE',
  });
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  async function chooseImage(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      toast('Chỉ nhận JPEG/PNG/WebP, tối đa 5MB mỗi ảnh', 'err');
      return;
    }
    setUploading(true);
    try {
      const result = await uploadFile(file);
      setForm((current) => ({ ...current, imageUrl: result.url }));
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setUploading(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || uploading) return;
    if (!form.imageUrl) {
      toast('Vui lòng chọn ảnh banner từ máy', 'err');
      return;
    }
    setBusy(true);
    try {
      const body = {
        title: form.title,
        imageUrl: form.imageUrl,
        position: form.position,
        startsAt: new Date(form.from).toISOString(),
        endsAt: new Date(form.to).toISOString(),
        status: form.status,
      };
      if (banner) {
        await api(`/banners/admin/${banner.id}`, { method: 'PATCH', body });
      } else {
        await api('/banners/admin', { method: 'POST', body });
      }
      toast(banner ? 'Đã cập nhật banner' : 'Đã tạo banner', 'ok');
      close();
      onSaved();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 14 }}>🖼️ {banner ? 'Sửa banner' : 'Tạo banner'}</h3>
      <div className="form-row">
        <label className="lbl">Tiêu đề *</label>
        <input className="input" value={form.title} onChange={set('title')} required />
      </div>
      <div className="form-row">
        <label className="lbl" htmlFor="banner-image">Ảnh banner *</label>
        <input id="banner-image" className="input" type="file" accept={IMAGE_TYPES.join(',')} onChange={chooseImage} disabled={busy || uploading} aria-describedby="banner-image-help" />
        <p id="banner-image-help" className="muted" role="status">
          {uploading ? 'Đang tải ảnh lên…' : 'Chọn ảnh JPEG/PNG/WebP từ máy, tối đa 5MB.'}
        </p>
        {form.imageUrl && <img src={img(form.imageUrl)} alt="Xem trước ảnh banner" style={{ width: '100%', maxHeight: 200, objectFit: 'contain' }} />}
      </div>
      <div className="form-row">
        <label className="lbl">Vị trí</label>
        <select className="input" value={form.position} onChange={set('position')}>
          <option value="HOME_HERO">Trang chủ (hero)</option>
          <option value="HOME_SECONDARY">Trang chủ (phụ)</option>
          <option value="CATEGORY">Đầu trang danh mục</option>
        </select>
      </div>
      <div className="row2">
        <div className="form-row">
          <label className="lbl">Từ ngày</label>
          <input className="input" type="date" value={form.from} onChange={set('from')} />
        </div>
        <div className="form-row">
          <label className="lbl">Đến ngày</label>
          <input className="input" type="date" value={form.to} onChange={set('to')} />
        </div>
      </div>
      <div className="form-row">
        <label className="lbl">Trạng thái</label>
        <select className="input" value={form.status} onChange={set('status')}>
          {Object.keys(PROMO_STATUS_NAMES).map((status) => (
            <option key={status} value={status}>{PROMO_STATUS_NAMES[status]}</option>
          ))}
        </select>
      </div>
      <button className="btn btn-green" style={{ width: '100%' }} disabled={busy || uploading}>
        {uploading ? 'Đang tải ảnh…' : busy ? 'Đang lưu…' : banner ? 'Lưu thay đổi' : 'Tạo & kích hoạt'}
      </button>
    </form>
  );
}

function BannersView() {
  const toast = useToast();
  const { openModal, closeModal } = useModal();
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const { data, loading, error, reload } = useAsync(
    () => api(`/banners/admin/all?page=${page}&limit=20`),
    [page],
  );
  const banners = data?.data || [];

  async function remove(banner) {
    if (!window.confirm('Xoá?')) return;
    setDeleting(banner.id);
    try {
      await api('/banners/admin/' + banner.id, { method: 'DELETE' });
      toast('Đã xoá', 'ok');
      reload();
    } catch (caught) {
      toast(caught.message, 'err');
    } finally {
      setDeleting(null);
    }
  }

  function edit(banner) {
    openModal(<BannerForm banner={banner} close={closeModal} onSaved={reload} />);
  }

  return (
    <>
      <div className="admin-page-actions">
        <button className="btn btn-green btn-sm" onClick={() => edit(null)}>+ Tạo mới</button>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          {banners.map((banner) => (
            <div
              className="sect"
              style={{ display: 'flex', gap: 14, alignItems: 'center' }}
              key={banner.id}
            >
              <img
                src={img(banner.imageUrl)}
                alt={banner.title}
                onError={onImgError}
                style={{ width: 160, height: 70, objectFit: 'cover', borderRadius: 8 }}
              />
              <div style={{ flex: 1 }}>
                <b>{banner.title}</b>
                <div className="muted" style={{ fontSize: 12 }}>
                  {banner.position} · {banner.status === 'ACTIVE' ? 'Đang hiển thị' : banner.status}
                </div>
              </div>
              <button className="btn btn-line btn-sm" onClick={() => edit(banner)}>Sửa</button>
              <button
                className="btn btn-line btn-sm"
                style={{ color: 'var(--red)' }}
                disabled={deleting === banner.id}
                onClick={() => remove(banner)}
              >
                Xoá
              </button>
            </div>
          ))}
          {!banners.length && <div className="empty">Chưa có banner.</div>}
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- finance overview ---------------- */
function FinanceOverview() {
  const navigate = useNavigate();
  const { data, loading, error } = useAsync(() => api('/admin/finance/overview'), []);
  if (loading) return <Loading />;
  if (error) return <LoadError error={error} />;
  const k = data.kpis || {};
  return (
    <>
      <div className="stat-grid">
        <div className="stat">
          <div className="t">Doanh thu tháng này</div>
          <div className="v" style={{ color: 'var(--green-dark)' }}>{fmtVND(k.monthlyRevenue)}</div>
        </div>
        <div className="stat">
          <div className="t">Tổng giao dịch ví</div>
          <div className="v">{k.totalTransactions || 0}</div>
        </div>
        <div className="stat">
          <div className="t">Hoàn tiền chờ duyệt</div>
          <div className="v" style={{ color: 'var(--amber)' }}>{k.pendingRefunds || 0}</div>
        </div>
        <div className="stat">
          <div className="t">Tranh chấp đang mở</div>
          <div className="v" style={{ color: 'var(--red)' }}>{k.openDisputes || 0}</div>
        </div>
      </div>
      <div className="row2" style={{ alignItems: 'start' }}>
        <div className="sect">
          <h2>💳 Giao dịch gần đây</h2>
          {(data.recentTransactions || []).slice(0, 5).map((txn) => (
            <div
              key={txn.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '8px 0',
                borderBottom: '1px solid #f0f3f1',
                fontSize: 13,
              }}
            >
              <span>
                <b>{TXN_TYPE_NAMES[txn.type] || txn.type}</b>{' '}
                <span className="muted">#{txn.id}</span>
              </span>
              <b style={{ color: txn.amount >= 0 ? 'var(--green-dark)' : 'var(--red)' }}>
                {fmtVND(txn.amount)}
              </b>
            </div>
          ))}
          {!data.recentTransactions?.length && <p className="muted">Chưa có.</p>}
          <Link className="btn btn-line btn-sm" to="/admin/transactions">Xem tất cả</Link>
        </div>
        <div className="sect">
          <h2>⚖️ Tranh chấp gần đây</h2>
          {(data.recentDisputes || []).slice(0, 5).map((dispute) => (
            <button
              type="button"
              key={dispute.id}
              onClick={() => navigate('/admin/disputes')}
              style={{
                display: 'flex',
                width: '100%',
                justifyContent: 'space-between',
                gap: 10,
                padding: '8px 0',
                border: 0,
                borderBottom: '1px solid #f0f3f1',
                background: 'none',
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: 13,
              }}
            >
              <span>
                <b>{dispute.code}</b> {dispute.reason || ''}
              </span>
              <span className="pill p-bad">
                {DISPUTE_STATUS_NAMES[dispute.status] || dispute.status}
              </span>
            </button>
          ))}
          {!data.recentDisputes?.length && <p className="muted">Không có.</p>}
        </div>
      </div>
    </>
  );
}

/* ---------------- charts ---------------- */
const CATEGORY_CHART_COLORS = ['#087f5b', '#2b6cb0', '#c05621', '#805ad5', '#b83280', '#047c91', '#8a6500', '#586b35'];

function ChartsView() {
  const [draft, setDraft] = useState({
    from: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
    to: today(),
  });
  const [range, setRange] = useState(draft);
  const barRef = useRef(null);
  const statusRef = useRef(null);
  const categoryRef = useRef(null);
  const { data, loading, error } = useAsync(
    () =>
      Promise.all([
        api(`/admin/finance/charts/revenue?from=${range.from}&to=${range.to}`),
        api('/admin/finance/charts/order-status'),
        api(`/admin/finance/charts/revenue-by-category?from=${range.from}&to=${range.to}`),
      ]),
    [range.from, range.to],
  );
  const revenue = data?.[0]?.data || [];
  const statuses = data?.[1] || [];
  const categories = data?.[2]?.data || [];
  const categoryTotal = categories.reduce((sum, row) => sum + row.revenue, 0);
  const totalRevenue = revenue.reduce((sum, row) => sum + row.revenue, 0);
  const totalOrders = revenue.reduce((sum, row) => sum + row.orders, 0);

  useEffect(() => {
    if (!data || !barRef.current) return undefined;
    Chart.defaults.font.family = "'Be Vietnam Pro', system-ui, sans-serif";
    Chart.defaults.color = '#718178';
    const bar = new Chart(barRef.current, {
      type: 'bar',
      data: {
        labels: revenue.map((row) => row.date.slice(5)),
        datasets: [
          {
            label: 'Doanh thu (đ)',
            data: revenue.map((row) => row.revenue),
            backgroundColor: '#087f5b',
            borderRadius: 5,
            maxBarThickness: 40,
          },
        ],
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 8, maxRotation: 0, font: { size: 10 } },
          },
          y: {
            beginAtZero: true,
            suggestedMax: revenue.some((row) => row.revenue > 0) ? undefined : 100000,
            grid: { color: '#eaf0ec' },
            border: { display: false },
            ticks: {
              maxTicksLimit: 5,
              callback: (value) =>
                value >= 1e6 ? value / 1e6 + 'tr' : value >= 1000 ? value / 1e3 + 'k' : value,
            },
          },
        },
      },
    });
    const statusChart = statusRef.current && new Chart(statusRef.current, {
      type: 'bar',
      data: {
        labels: statuses.map((row) => (ORDER_ST[row.status] || [row.status])[0]),
        datasets: [
          {
            label: 'Số đơn',
            data: statuses.map((row) => row.count),
            backgroundColor: '#087f5b',
            borderRadius: 5,
            maxBarThickness: 18,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        maintainAspectRatio: false,
        layout: { padding: { left: 4 } },
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0 } },
          y: { grid: { display: false }, ticks: { autoSkip: false } },
        },
      },
    });
    const categoryChart = categoryRef.current && new Chart(categoryRef.current, {
      type: 'pie',
      data: {
        labels: categories.map((row) => row.category),
        datasets: [{
          data: categories.map((row) => row.revenue),
          backgroundColor: categories.map((_, index) => CATEGORY_CHART_COLORS[index % CATEGORY_CHART_COLORS.length]),
          borderColor: '#fff',
          borderWidth: 3,
          hoverOffset: 8,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: 10 },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            label: (context) => `${context.label}: ${fmtVND(context.raw)} (${(context.raw / categoryTotal * 100).toFixed(1)}%)`,
          } },
        },
      },
    });
    return () => {
      bar.destroy();
      statusChart?.destroy();
      categoryChart?.destroy();
    };
  }, [data]);

  return (
    <>
      <form
        className="toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          setRange(draft);
        }}
      >
        <label className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>Từ ngày</label>
        <input
          type="date"
          className="input"
          value={draft.from}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })}
        />
        <label className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>đến</label>
        <input
          type="date"
          className="input"
          value={draft.to}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })}
        />
        <button className="btn btn-green btn-sm">
          <Icon name="chart" /> Xem
        </button>
      </form>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          <div className="row2 admin-charts-row" style={{ gridTemplateColumns: '1.6fr 1fr', alignItems: 'start' }}>
            <div className="sect">
              <h2>📊 Doanh thu theo ngày</h2>
              <canvas ref={barRef} height={120} role="img" aria-label="Biểu đồ cột doanh thu theo ngày" />
            </div>
            <div className="sect">
              <h2>Đơn hàng theo trạng thái</h2>
              {statuses.length ? (
                <div className="admin-status-chart" style={{ height: Math.max(200, statuses.length * 30 + 36) }}>
                  <canvas
                    ref={statusRef}
                    role="img"
                    aria-label={statuses.map(({ status, count }) => `${ORDER_ST[status]?.[0] || status}: ${count} đơn`).join(', ')}
                  />
                </div>
              ) : (
                <p className="muted">Chưa có đơn hàng.</p>
              )}
            </div>
          </div>
          <section className="sect" aria-labelledby="category-revenue-title">
            <h2 id="category-revenue-title">Tỷ lệ doanh thu theo danh mục sản phẩm</h2>
            <p className="muted">Phí sàn thực thu từ đơn hàng, theo ngày thu phí (UTC), từ {range.from} đến {range.to}. Không gồm phí rút tiền.</p>
            {categoryTotal > 0 ? (
              <>
                <p className="admin-category-total">Tổng doanh thu phí sàn từ đơn hàng: <b>{fmtVND(categoryTotal)}</b></p>
                <div className="row2 admin-category-breakdown">
                  <div className="admin-category-pie">
                    <canvas ref={categoryRef} role="img" aria-label={`Biểu đồ tròn tỷ lệ doanh thu theo danh mục: ${categories.map((row) => `${row.category}: ${(row.revenue / categoryTotal * 100).toFixed(1)}%`).join(', ')}`} />
                  </div>
                  <div className="tblwrap">
                    <table className="tbl admin-category-table">
                      <caption className="sr-only">Doanh thu và tỷ lệ theo danh mục sản phẩm</caption>
                      <thead><tr><th scope="col">Danh mục</th><th scope="col">Doanh thu</th><th scope="col">Tỷ lệ</th></tr></thead>
                      <tbody>{categories.map((row, index) => (
                        <tr key={row.categoryId ?? 'uncategorized'}>
                          <th scope="row"><span className="admin-category-dot" aria-hidden="true" style={{ background: CATEGORY_CHART_COLORS[index % CATEGORY_CHART_COLORS.length] }} />{row.category}</th>
                          <td>{fmtVND(row.revenue)}</td>
                          <td>{(row.revenue / categoryTotal * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : <p className="empty">Chưa có doanh thu từ đơn hàng trong khoảng ngày đã chọn.</p>}
          </section>
          <div className="sect">
            <h2>📋 Số liệu chi tiết</h2>
            <div className="stat-grid admin-chart-summary">
              <div className="stat">
                <div className="t">Tổng doanh thu ({range.from} → {range.to})</div>
                <div className="v" style={{ color: 'var(--green-dark)' }}>{fmtVND(totalRevenue)}</div>
              </div>
              <div className="stat">
                <div className="t">Tổng đơn hàng</div>
                <div className="v">{totalOrders}</div>
              </div>
              <div className="stat">
                <div className="t">Phí thu / đơn phát sinh</div>
                <div className="v">
                  {totalOrders ? fmtVND(Math.round(totalRevenue / totalOrders)) : '—'}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------- orders ---------------- */
function OrdersView() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const { data, loading, error } = useAsync(
    () =>
      api('/orders/admin/all?' + queryString({ page, limit: 30, status, q: appliedQ })),
    [page, status, appliedQ],
  );

  return (
    <>
      <form
        className="toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setAppliedQ(q.trim());
        }}
      >
        <select
          className="input"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {Object.keys(ORDER_ST).map((item) => (
            <option key={item} value={item}>{ORDER_ST[item][0]}</option>
          ))}
        </select>
        <input
          className="input"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Tìm mã đơn..."
          style={{ minWidth: 150 }}
        />
        <button className="btn btn-line btn-sm">Tìm</button>
      </form>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Mã đơn</th>
                  <th>Sản phẩm</th>
                  <th>Người mua</th>
                  <th>Người bán</th>
                  <th>Tổng tiền</th>
                  <th>Trạng thái</th>
                  <th>Ngày tạo</th>
                </tr>
              </thead>
              <tbody>
                {(data?.data || []).map((order) => (
                  <tr key={order.id}>
                    <td><Link to={`/admin/orders/${order.id}`}><b>#{order.code}</b></Link></td>
                    <td>{(order.listing?.title || '').slice(0, 35)}</td>
                    <td>{order.buyer?.fullName}</td>
                    <td>{order.seller?.fullName}</td>
                    <td><b>{fmtVND(order.totalAmount)}</b></td>
                    <td><StatusPill map={ORDER_ST} status={order.status} /></td>
                    <td className="muted">{fmtDate(order.createdAt)}</td>
                  </tr>
                ))}
                {!data?.data?.length && (
                  <tr>
                    <td colSpan={7} className="muted">Không có đơn nào.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- transactions ---------------- */
function TransactionsView() {
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ type: '', q: '', from: '', to: '' });
  const [filters, setFilters] = useState(form);
  const { data, loading, error } = useAsync(
    () => api('/admin/finance/transactions?' + queryString({ ...filters, page, limit: 30 })),
    [page, filters.type, filters.q, filters.from, filters.to],
  );
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  return (
    <>
      <form
        className="toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setFilters({ ...form, q: form.q.trim() });
        }}
      >
        <select className="input" value={form.type} onChange={set('type')}>
          <option value="">Tất cả loại</option>
          {Object.keys(TXN_TYPE_NAMES).map((type) => (
            <option key={type} value={type}>{TXN_TYPE_NAMES[type]}</option>
          ))}
        </select>
        <input
          className="input"
          placeholder="Mã tham chiếu, ghi chú, người dùng"
          value={form.q}
          onChange={set('q')}
        />
        <input className="input" type="date" aria-label="Từ ngày" value={form.from} onChange={set('from')} />
        <input className="input" type="date" aria-label="Đến ngày" value={form.to} onChange={set('to')} />
        <button className="btn btn-green btn-sm">Tìm</button>
      </form>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Người dùng</th>
                  <th>Loại</th>
                  <th>Số tiền</th>
                  <th>Tham chiếu</th>
                  <th>Ghi chú</th>
                  <th>Ngày</th>
                </tr>
              </thead>
              <tbody>
                {(data?.data || []).map((txn) => (
                  <tr key={txn.id}>
                    <td className="muted">#{txn.id}</td>
                    <td>{txn.wallet?.user?.fullName || '—'}</td>
                    <td><b>{TXN_TYPE_NAMES[txn.type] || txn.type}</b></td>
                    <td
                      style={{
                        fontWeight: 700,
                        color: txn.amount >= 0 ? 'var(--green-dark)' : 'var(--red)',
                      }}
                    >
                      {fmtVND(txn.amount)}
                    </td>
                    <td className="muted">{txn.reference || ''}</td>
                    <td className="muted">{txn.note || ''}</td>
                    <td className="muted">{fmtDate(txn.createdAt)}</td>
                  </tr>
                ))}
                {!data?.data?.length && (
                  <tr>
                    <td colSpan={7} className="muted">Không có giao dịch phù hợp.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- withdrawals / disputes / returns ---------------- */
function WithdrawalsView() {
  return (
    <AdminList
      url="/admin/finance/withdrawals"
      statuses={['PENDING', 'APPROVED', 'PAID', 'REJECTED', 'FAILED', 'CANCELLED']}
      render={(withdrawal, reload) => (
        <WithdrawalCard withdrawal={withdrawal} onChanged={reload} />
      )}
    />
  );
}

function DisputesView() {
  return (
    <AdminList
      url="/disputes/admin/all"
      statuses={['OPEN', 'REVIEWING', 'CLOSED', 'REFUNDED', 'REJECTED']}
      render={(dispute, reload) => <DisputeCard dispute={dispute} onChanged={reload} />}
    />
  );
}

function ReturnsView() {
  return (
    <AdminList
      url="/returns/admin"
      statuses={['REQUESTED', 'APPROVED', 'SHIPPED', 'RECEIVED', 'REFUNDED', 'REJECTED', 'CANCELLED']}
      render={(request, reload) => <ReturnCard request={request} onChanged={reload} />}
    />
  );
}

/* ---------------- permissions ---------------- */
function RolesForm({ target, onSaved, close }) {
  const toast = useToast();
  const [roles, setRoles] = useState(target.roles || []);
  const [busy, setBusy] = useState(false);

  function toggle(role) {
    setRoles((current) =>
      current.includes(role) ? current.filter((item) => item !== role) : [...current, role],
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (!roles.length) {
      toast('Chọn ít nhất một vai trò', 'err');
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/users/${target.id}/roles`, { method: 'PATCH', body: { roles } });
      toast('Đã đổi quyền và thu hồi phiên cũ', 'ok');
      close();
      onSaved();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h2>Chọn vai trò</h2>
      <p className="muted">Chọn đầy đủ các vai trò cần giữ cho tài khoản.</p>
      {Object.entries(ROLE_NAMES).map(([role, label]) => (
        <label className="role-option" key={role}>
          <input
            type="checkbox"
            value={role}
            checked={roles.includes(role)}
            onChange={() => toggle(role)}
          />{' '}
          {label}
        </label>
      ))}
      <button className="btn btn-green" disabled={busy}>Lưu vai trò</button>
    </form>
  );
}

function PermissionsView() {
  const { user } = useSession();
  const toast = useToast();
  const { openModal, closeModal } = useModal();
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useAsync(
    () => api(`/admin/users?page=${page}&limit=10`),
    [page],
  );

  if (!user?.canManageRoles) {
    return <div className="empty"><div className="e">🔒</div>Cần quyền quản lý phân quyền riêng</div>;
  }

  function edit(target) {
    if (target.id === user.id) {
      toast('Không được thay đổi vai trò của chính mình', 'err');
      return;
    }
    openModal(<RolesForm target={target} close={closeModal} onSaved={reload} />);
  }

  return (
    <>
      <p className="muted">
        Không được đổi quyền của chính mình. Đổi role thu hồi phiên của tài khoản được sửa.
      </p>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          {(data?.data || []).map((target) => (
            <article className="workflow-card" key={target.id}>
              <b>{target.fullName}</b>
              <p>
                {target.email} · {(target.roles || []).join(', ')}
              </p>
              <button
                className="btn btn-line btn-sm"
                disabled={target.id === user.id}
                onClick={() => edit(target)}
              >
                Đổi vai trò
              </button>
            </article>
          ))}
          <Pagination meta={data?.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ---------------- fees ---------------- */
function FeeForm({ fee, onSaved, close }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    kind: fee?.kind || 'PLATFORM_TXN',
    name: fee?.name || '',
    percent: fee?.percent ?? '',
    amount: fee?.amount ?? '',
    minAmount: fee?.minAmount ?? '',
    condition: fee?.condition || '',
    isActive: fee?.isActive ?? true,
  });
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const body = {
        kind: form.kind,
        name: form.name,
        percent: form.percent === '' ? null : Number(form.percent),
        amount: form.amount === '' ? null : Number(form.amount),
        minAmount: form.minAmount === '' ? null : Number(form.minAmount),
        condition: form.condition || null,
        isActive: Boolean(form.isActive),
      };
      if (fee) {
        await api(`/admin/finance/fees/${fee.id}`, { method: 'PATCH', body });
      } else {
        await api('/admin/finance/fees', { method: 'POST', body });
      }
      toast(fee ? 'Đã cập nhật phí' : 'Đã tạo phí', 'ok');
      close();
      onSaved();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 14 }}>💰 {fee ? 'Sửa phí' : 'Tạo phí'}</h3>
      <div className="row2">
        <div className="form-row">
          <label className="lbl">Loại phí</label>
          <select className="input" value={form.kind} onChange={set('kind')}>
            {Object.keys(FEE_KIND_NAMES).map((kind) => (
              <option key={kind} value={kind}>{FEE_KIND_NAMES[kind]}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label className="lbl">Tên phí *</label>
          <input className="input" value={form.name} onChange={set('name')} required />
        </div>
      </div>
      <div className="row2">
        <div className="form-row">
          <label className="lbl">Phần trăm (%)</label>
          <input className="input" type="number" step="0.01" value={form.percent} onChange={set('percent')} />
        </div>
        <div className="form-row">
          <label className="lbl">Số tiền (đ)</label>
          <input className="input" type="number" value={form.amount} onChange={set('amount')} />
        </div>
      </div>
      <div className="form-row">
        <label className="lbl">Tối thiểu (đ)</label>
        <input className="input" type="number" value={form.minAmount} onChange={set('minAmount')} />
      </div>
      <div className="form-row">
        <label className="lbl">Mô tả / điều kiện</label>
        <input className="input" value={form.condition} onChange={set('condition')} />
      </div>
      <label className="role-option">
        <input
          type="checkbox"
          checked={Boolean(form.isActive)}
          onChange={(event) => setForm({ ...form, isActive: event.target.checked })}
        />{' '}
        Đang áp dụng
      </label>
      <button className="btn btn-green" style={{ width: '100%' }} disabled={busy}>
        {fee ? 'Lưu thay đổi' : 'Tạo phí'}
      </button>
    </form>
  );
}

function FeesView() {
  const toast = useToast();
  const { openModal, closeModal } = useModal();
  const [deleting, setDeleting] = useState(null);
  const { data, loading, error, reload } = useAsync(() => api('/admin/finance/fees'), []);
  const fees = Array.isArray(data) ? data : [];

  async function remove(fee) {
    if (!window.confirm('Xoá cấu hình phí?')) return;
    setDeleting(fee.id);
    try {
      await api(`/admin/finance/fees/${fee.id}`, { method: 'DELETE' });
      toast('Đã xoá cấu hình phí', 'ok');
      reload();
    } catch (caught) {
      toast(caught.message, 'err');
    } finally {
      setDeleting(null);
    }
  }

  function edit(fee) {
    openModal(<FeeForm fee={fee} close={closeModal} onSaved={reload} />);
  }

  return (
    <>
      <div className="admin-page-actions">
        <button className="btn btn-green btn-sm" onClick={() => edit(null)}>+ Tạo phí</button>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <>
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Tên phí</th>
                  <th>Giá trị</th>
                  <th>Mô tả</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {fees.map((fee) => (
                  <tr key={fee.id}>
                    <td>
                      <b>{fee.name}</b>
                      <div className="muted" style={{ fontSize: 11 }}>
                        {FEE_KIND_NAMES[fee.kind] || fee.kind}
                      </div>
                    </td>
                    <td>
                      <b>{fee.percent != null ? fee.percent + '%' : fmtVND(fee.amount)}</b>
                      {fee.minAmount != null && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          Tối thiểu {fmtVND(fee.minAmount)}
                        </div>
                      )}
                    </td>
                    <td className="muted">{fee.condition || ''}</td>
                    <td>
                      {fee.isActive ? (
                        <span className="pill p-ok">Đang áp dụng</span>
                      ) : (
                        <span className="pill p-mut">Tắt</span>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn btn-line btn-sm" onClick={() => edit(fee)}>Sửa</button>{' '}
                      <button
                        className="btn btn-line btn-sm"
                        style={{ color: 'var(--red)' }}
                        disabled={deleting === fee.id}
                        onClick={() => remove(fee)}
                      >
                        Xoá
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!fees.length && <div className="empty">Chưa có cấu hình phí.</div>}
        </>
      )}
    </>
  );
}

/* ---------------- shell ---------------- */
function AdminArea() {
  const { id, tab = id ? 'orders' : undefined } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const sidebarRef = useRef(null);
  const { user, hasRole, clearSession } = useSession();
  const isFin = hasRole('ADMIN_FINANCE');
  const isCon = hasRole('ADMIN_CONTENT');
  const contentTab = ADMIN_TABS.content.some(([key]) => key === tab);
  const financeTab = ADMIN_TABS.finance.some(([key]) => key === tab);
  const role = isCon && contentTab && (!isFin || !financeTab || state?.adminRole === 'content')
    ? 'content'
    : isFin
      ? 'finance'
      : 'content';
  const tabs = ADMIN_TABS[role].filter(
    ([key]) => key !== 'permissions' || user?.canManageRoles,
  );
  const current = tabs.some(([key]) => key === tab) ? tab : tabs[0][0];
  const title = cleanLabel(tabs.find(([key]) => key === current)[1]);
  const roleName = role === 'finance' ? 'Tài chính' : 'Nội dung';

  useEffect(() => {
    document.title = `${title} — Quản trị Nola2Hand`;
  }, [title]);

  useLayoutEffect(() => {
    const sidebar = sidebarRef.current;
    const layout = sidebar.parentElement;
    const update = () => layout.style.setProperty('--admin-sidebar-height', `${sidebar.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(sidebar, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);

  function logout() {
    clearSession();
    navigate('/login', { replace: true });
  }

  function view() {
    const key = `${role}:${current}`;
    switch (key) {
      case 'content:dashboard':
        return <ContentOverview />;
      case 'content:pending':
        return <PendingView />;
      case 'content:reports':
        return <ReportsView />;
      case 'content:promos':
        return <PromosView />;
      case 'content:banners':
        return <BannersView />;
      case 'content:users':
        return <UsersView />;
      case 'content:reviews':
      case 'finance:reviews':
        return <ReviewsView />;
      case 'content:audit':
      case 'finance:audit':
        return <AuditView />;
      case 'finance:overview':
        return <FinanceOverview />;
      case 'finance:charts':
        return <ChartsView />;
      case 'finance:orders':
        return id ? <OrderDetail admin /> : <OrdersView />;
      case 'finance:transactions':
        return <TransactionsView />;
      case 'finance:unmatched-transfers':
        return <UnmatchedTransfers />;
      case 'finance:disputes':
        return <DisputesView />;
      case 'finance:fees':
        return <FeesView />;
      case 'finance:withdrawals':
        return <WithdrawalsView />;
      case 'finance:permissions':
        return <PermissionsView />;
      case 'finance:returns':
        return <ReturnsView />;
      default:
        return <ContentOverview />;
    }
  }

  return (
    <div className="alayout">
      <aside className="aside" ref={sidebarRef}>
        <div className="admin-sidebar-top">
          <Link className="logo admin-logo" to="/admin">
            <span className="brand-mark"><Icon name="cycle" /></span>
            <span><span className="g">nola</span>2hand</span>
          </Link>
          <span className={`arole ${role}`}>
            {role === 'finance' ? 'Quản trị tài chính' : 'Quản trị nội dung'}
          </span>
          {isFin && isCon && (
            <div className="admin-role-switch" role="group" aria-label="Chọn vai trò quản trị">
              <Link className={role === 'finance' ? 'on' : ''} to="/admin/overview">
                Tài chính
              </Link>
              <Link className={role === 'content' ? 'on' : ''} to="/admin/pending">
                Nội dung
              </Link>
            </div>
          )}
        </div>
        <nav className="admin-sidebar-nav" aria-label={`Quản trị ${roleName}`}>
          {tabs.map(([key, label]) => (
            <Link
              key={key}
              className={`anav ${current === key ? 'on' : ''}`}
              to={`/admin/${key}`}
              state={{ adminRole: role }}
              aria-current={current === key ? 'page' : undefined}
            >
              <Icon name={TAB_ICONS[key]} />
              <span>{cleanLabel(label)}</span>
            </Link>
          ))}
        </nav>
        <div className="admin-sidebar-account">
          <div className="admin-nav-label">Tài khoản</div>
          <div className="admin-usercard">
            <Avatar user={user} size={36} />
            <div>
              <b>{user?.fullName}</b>
              <span>Quản trị {roleName.toLocaleLowerCase('vi')}</span>
            </div>
            <button type="button" className="btn btn-line btn-sm admin-logout" onClick={logout}>Đăng xuất</button>
          </div>
        </div>
      </aside>
      <div className="abody">
        {!(id && current === 'orders') && <h1 className="sr-only">{title}</h1>}
        {view()}
      </div>
    </div>
  );
}

export default function Admin() {
  const { loggedIn, hasRole, clearSession } = useSession();
  if (!loggedIn) return <Navigate to="/login" replace />;
  if (!hasRole('ADMIN_FINANCE', 'ADMIN_CONTENT')) {
    return (
      <div className="wrap">
        <div className="empty">
          <div className="e">🔒</div>
          <p>Bạn không có quyền truy cập khu vực quản trị.</p>
          <br />
          <Link className="btn btn-green" to="/login" onClick={clearSession} replace>
            Đăng nhập bằng tài khoản khác
          </Link>
        </div>
      </div>
    );
  }
  return <AdminArea />;
}

import { useEffect, useRef, useState } from 'react';
import { api, payWithVnpay } from '../api';
import { ErrorState, useAsync, useModal, useToast } from '../ui';
import { fmtVND } from '../utils';

export default function TopupModal({ onDone }) {
  const { closeModal } = useModal();
  const toast = useToast();
  const [amount, setAmount] = useState(100000);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [transfer, setTransfer] = useState(null);
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const completed = useRef(false);
  const { data: config, loading, error } = useAsync(() => api('/payments/config', { auth: false }));
  const method = selected || (config?.sepay ? 'SEPAY' : config?.bankQr ? 'BANK_QR' : config?.vnpay ? 'VNPAY' : 'DEMO');
  const available = config?.sepay || config?.bankQr || config?.vnpay || config?.demoTopup;

  function finish(intent) {
    if (intent.status !== 'SUCCEEDED' || completed.current) return;
    completed.current = true;
    toast('Tiền đã được cộng vào ví SafePay', 'ok');
    closeModal();
    onDone();
  }

  useEffect(() => {
    if (!transfer || transfer.manual) return;
    let live = true;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      if (Date.now() > Date.parse(transfer.expiresAt)) {
        setMessage('Mã đã hết hạn. Nếu đã chuyển tiền, hãy kiểm tra số dư hoặc liên hệ hỗ trợ để đối soát.');
        clearInterval(timer);
        return;
      }
      inFlight = true;
      try {
        const intent = await api('/payments/' + transfer.intent.id);
        if (live) finish(intent);
      } catch {
        if (live) setMessage('Chưa kiểm tra được thanh toán. Bạn có thể thử lại bên dưới.');
      } finally { inFlight = false; }
    };
    const timer = setInterval(poll, 4000);
    return () => { live = false; clearInterval(timer); };
  }, [transfer]);

  async function submit(event) {
    event.preventDefault();
    if (submitting.current || loading || error || !available) return;
    submitting.current = true;
    setBusy(true);
    try {
      if (method === 'SEPAY') {
        setTransfer(await api('/payments/sepay', { method: 'POST', body: { amount: Number(amount) } }));
      } else if (method === 'BANK_QR') {
        setTransfer(await api('/payments/bank-transfer/qr', { method: 'POST', body: { amount: Number(amount) } }));
      } else if (method === 'VNPAY') {
        await payWithVnpay({ purpose: 'TOPUP', amount: Number(amount) });
      } else {
        await api('/wallet/topup', { method: 'POST', body: { amount: Number(amount), method: 'DEMO' } });
        toast('Đã nạp tiền demo', 'ok');
        closeModal();
        onDone();
      }
    } catch (caught) { toast(caught.message, 'err'); }
    finally { setBusy(false); submitting.current = false; }
  }

  async function copy(value) {
    try { await navigator.clipboard.writeText(value); toast('Đã sao chép', 'ok'); }
    catch { toast('Không sao chép được; hãy chọn và sao chép nội dung bên dưới', 'err'); }
  }

  async function checkPayment() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const intent = await api('/payments/' + transfer.intent.id);
      if (intent.status === 'SUCCEEDED') finish(intent);
      else setMessage('Chưa nhận được xác nhận từ ngân hàng. Không cần chuyển lại nếu bạn đã chuyển thành công.');
    } catch (caught) { setMessage(caught.message); }
    finally { setBusy(false); submitting.current = false; }
  }

  if (transfer) return (
    <section>
      <h3>{transfer.manual ? 'Quét QR chuyển khoản nạp ví' : 'Nạp ví qua SePay'}</h3>
      <p>Chuyển đúng <b>{fmtVND(transfer.amount ?? transfer.intent.amount)}</b> với nội dung bên dưới.{!transfer.manual && ' Mã có hiệu lực 30 phút.'}</p>
      <img src={transfer.qrUrl} alt="Mã QR chuyển khoản nạp ví SafePay" onError={() => setMessage('Không tải được QR. Bạn có thể chuyển khoản bằng thông tin bên dưới.')} style={{ display: 'block', width: '100%', maxWidth: 280, margin: '16px auto' }} />
      <dl className="sect" style={{ overflowWrap: 'anywhere' }}>
        <dt>Ngân hàng</dt><dd><b>{transfer.bankName}</b></dd>
        <dt>Chủ tài khoản</dt><dd>{transfer.accountName}</dd>
        <dt>Số tài khoản</dt><dd>{transfer.accountNumber} <button type="button" className="btn btn-line btn-sm" onClick={() => copy(transfer.accountNumber)}>Sao chép</button></dd>
        <dt>Nội dung chuyển khoản</dt><dd><b>{transfer.content}</b> <button type="button" className="btn btn-line btn-sm" onClick={() => copy(transfer.content)}>Sao chép nội dung</button></dd>
      </dl>
      <p className="muted">{transfer.manual ? 'Chưa có xác nhận ngân hàng tự động. Sau khi chuyển, hãy giữ biên lai và liên hệ quản trị viên để đối soát; số dư ví chưa tự động cập nhật.' : 'Ví chỉ được cộng sau xác nhận của ngân hàng. Nếu chuyển sai nội dung hoặc số tiền, giao dịch sẽ chờ quản trị viên đối soát.'}</p>
      <p role="status">{message || (!transfer.manual && 'Đang chờ xác nhận chuyển khoản…')}</p>
      <div className="hero-actions">
        {transfer.manual ? <button type="button" className="btn btn-green" onClick={() => { setTransfer(null); setMessage(''); }}>Đổi số tiền</button> : <button type="button" className="btn btn-green" disabled={busy} onClick={checkPayment}>Kiểm tra thanh toán</button>}
        <button type="button" className="btn btn-line" onClick={() => { closeModal(); onDone(); }}>Đóng, xem số dư</button>
      </div>
    </section>
  );

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 16 }}>Nạp tiền vào ví SafePay</h3>
      {error && <ErrorState error={error} />}
      <div className="form-row">
        <label className="lbl" htmlFor="tp-amt">Số tiền (10.000–500.000.000 đ)</label>
        <input className="input" id="tp-amt" type="number" required min={10000} max={500000000} step={1} value={amount} onChange={(event) => setAmount(event.target.value)} />
      </div>
      {available && <div className="form-row">
        <label className="lbl" htmlFor="topup-provider">Phương thức nạp tiền</label>
        <select id="topup-provider" className="input" value={method} onChange={(event) => setSelected(event.target.value)} disabled={busy}>
          {config.sepay && <option value="SEPAY">Chuyển khoản ngân hàng qua SePay</option>}
          {config.bankQr && !config.sepay && <option value="BANK_QR">Chuyển khoản ngân hàng bằng QR</option>}
          {config.vnpay && <option value="VNPAY">VNPay{config.vnpayMode === 'sandbox' ? ' (thử nghiệm)' : ''}</option>}
          {!config.sepay && !config.bankQr && !config.vnpay && config.demoTopup && <option value="DEMO">Nạp tiền demo</option>}
        </select>
      </div>}
      <button className="btn btn-green" style={{ width: '100%' }} disabled={busy || loading || !!error || !available}>
        {busy ? 'Đang xử lý…' : method === 'BANK_QR' ? 'Hiện mã QR chuyển khoản' : method === 'SEPAY' ? 'Tạo mã chuyển khoản SePay' : method === 'VNPAY' ? 'Thanh toán qua VNPay' : 'Nạp tiền (demo)'}
      </button>
      <p className="muted" style={{ marginTop: 12 }}>
        {loading ? 'Đang kiểm tra cổng thanh toán…' : !available ? 'Cổng thanh toán chưa được cấu hình.' : method === 'BANK_QR' ? 'Quét bằng ứng dụng ngân hàng. Giao dịch cần quản trị viên đối soát, ví chưa tự động cộng tiền.' : method === 'DEMO' ? 'Tiền demo chỉ là số dư thử nghiệm, không thu tiền ngân hàng.' : method === 'SEPAY' ? 'Quét QR hoặc sao chép thông tin chuyển khoản. Số dư cập nhật khi ngân hàng xác nhận.' : config.vnpayMode === 'sandbox' ? 'VNPay đang ở môi trường thử nghiệm.' : 'Bạn sẽ chuyển sang VNPay để thanh toán.'}
      </p>
    </form>
  );
}

import { Link, useLocation } from 'react-router-dom';
import { api } from '../api';
import { ErrorState, Loading, useAsync } from '../ui';
import { fmtVND } from '../utils';

const PURPOSE_TEXT = {
  TOPUP: 'Nạp tiền vào ví',
  DEPOSIT: 'Đặt cọc đơn hàng',
  REMAINDER: 'Thanh toán phần còn lại',
};

// Mã lỗi hay gặp từ VNPay (vnp_ResponseCode)
const RESPONSE_TEXT = {
  '24': 'Bạn đã huỷ giao dịch.',
  '11': 'Đã hết thời gian chờ thanh toán.',
  '51': 'Tài khoản không đủ số dư.',
  '65': 'Tài khoản đã vượt hạn mức giao dịch trong ngày.',
  '75': 'Ngân hàng thanh toán đang bảo trì.',
  '79': 'Nhập sai mật khẩu thanh toán quá số lần quy định.',
};

export default function PaymentReturn() {
  const { search } = useLocation();
  const { data, loading, error } = useAsync(
    () => api('/payments/vnpay/return' + search, { auth: false }),
    [search],
  );

  if (loading) return <div className="wrap"><Loading label="Đang xác nhận thanh toán VNPay..." /></div>;
  if (error) return <div className="wrap"><ErrorState error={error} /></div>;

  const { intent, ok, responseCode } = data;
  const back = intent.orderId ? `/orders/${intent.orderId}` : '/wallet';
  return (
    <div className="wrap">
      <div className="card" style={{ maxWidth: 480, margin: '40px auto', padding: 28, textAlign: 'center' }}>
        <div style={{ fontSize: 48 }}>{ok ? '✅' : '❌'}</div>
        <h2 style={{ margin: '10px 0' }}>{ok ? 'Thanh toán thành công' : 'Thanh toán không thành công'}</h2>
        <p>
          {PURPOSE_TEXT[intent.purpose]} · <b>{fmtVND(intent.amount)}</b>
        </p>
        {!ok && <p className="muted">{RESPONSE_TEXT[responseCode] || `Mã lỗi VNPay: ${responseCode}`}</p>}
        {intent.note && <p className="muted" style={{ marginTop: 8 }}>{intent.note}</p>}
        <Link className="btn btn-green" style={{ marginTop: 18 }} to={back}>
          {intent.orderId ? 'Xem đơn hàng' : 'Về ví SafePay'}
        </Link>
      </div>
    </div>
  );
}

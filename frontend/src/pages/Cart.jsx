import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, notifyCartCount } from '../api';
import { useSession } from '../session';
import PromoCodeInput, { usePromoCode } from '../components/PromoCodeInput';
import {
  ErrorState,
  Loading,
  useAsync,
  useModal,
  useToast,
} from '../ui';
import { fmtVND, img, onImgError } from '../utils';

const PHONE = /^(\+84|0)(3|5|7|8|9)\d{8}$/;
const SHIP_FEE = 15000;

function CheckoutForm({ items, promo, onDone }) {
  const { user } = useSession();
  const toast = useToast();
  const { closeModal } = useModal();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: user?.fullName || '',
    phone: user?.phone || '',
    address: '',
    note: '',
    paymentMethod: 'SAFEPAY_WALLET',
  });
  const [busy, setBusy] = useState(false);
  const subtotal = items.reduce((sum, { listing }) => sum + (listing.isFree ? 0 : listing.price), 0);
  const promoState = usePromoCode(subtotal, promo);
  const { data: paymentConfig } = useAsync(() => api('/payments/config', { auth: false }));

  function set(key) {
    return (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || promoState.busy) return;
    if (promoState.needsApply) return toast('Áp dụng hoặc xóa mã khuyến mãi trước khi đặt hàng', 'err');
    if (!form.name.trim()) return toast('Nhập tên người nhận', 'err');
    if (!PHONE.test(form.phone.trim())) return toast('SĐT giao hàng chưa đúng (VD: 0987654321)', 'err');
    if (!form.address.trim()) return toast('Nhập địa chỉ giao hàng', 'err');
    if (!items.length) return toast('Không có món nào có thể đặt hàng', 'err');

    setBusy(true);
    const orders = [];
    const errors = [];
    for (const item of items) {
      try {
        const order = await api('/orders', {
          method: 'POST',
          body: {
            listingId: item.listingId,
            shipName: form.name.trim(),
            shipPhone: form.phone.trim(),
            shipAddress: form.address.trim(),
            note: form.note,
            paymentMethod: form.paymentMethod,
            promoCode: items.length === 1 ? promoState.promo?.code : undefined,
          },
        });
        orders.push(order);
        await api('/cart/' + item.listingId, { method: 'DELETE' })
          .then(({ count }) => notifyCartCount(count))
          .catch(() => {});
      } catch (error) {
        errors.push(item.listing?.title ? `${item.listing.title}: ${error.message}` : error.message);
      }
    }
    setBusy(false);

    if (!orders.length) {
      toast(errors[0] || 'Không tạo được đơn nào', 'err');
      return;
    }

    closeModal();
    onDone?.();
    toast(
      errors.length
        ? `Đã tạo ${orders.length} đơn. ${errors.length} món chưa đặt được vẫn ở trong giỏ. ${errors[0]}`
        : `Đã tạo ${orders.length} đơn hàng.`,
      errors.length ? 'err' : 'ok',
    );
    navigate(orders.length === 1 ? '/orders/' + orders[0].id : '/orders');
  }

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 16 }}>💳 Xác nhận đặt hàng</h3>
      <div className="form-row">
        <label className="lbl" htmlFor="checkout-name">Người nhận *</label>
        <input id="checkout-name" className="input" autoComplete="shipping name" maxLength={100} value={form.name} onChange={set('name')} required />
      </div>
      <div className="form-row">
        <label className="lbl" htmlFor="checkout-phone">Số điện thoại *</label>
        <input id="checkout-phone" type="tel" className="input" autoComplete="shipping tel" value={form.phone} onChange={set('phone')} required />
      </div>
      <div className="form-row">
        <label className="lbl" htmlFor="checkout-address">Địa chỉ giao hàng *</label>
        <input
          id="checkout-address"
          className="input"
          autoComplete="shipping street-address"
          maxLength={500}
          value={form.address}
          onChange={set('address')}
          placeholder="Số nhà, đường, phường/xã, tỉnh/thành"
          required
        />
      </div>
      <div className="form-row">
        <label className="lbl" htmlFor="checkout-note">Ghi chú</label>
        <textarea id="checkout-note" className="input" rows={2} maxLength={500} value={form.note} onChange={set('note')} />
      </div>
      <div className="form-row">
        <label className="lbl" htmlFor="checkout-payment">Thanh toán cọc qua</label>
        <select id="checkout-payment" className="input" value={form.paymentMethod} onChange={set('paymentMethod')}>
          {paymentConfig?.vnpay && <option value="VNPAY">VNPay{paymentConfig.vnpayMode === 'sandbox' ? ' (thử nghiệm)' : ''}</option>}
          <option value="SAFEPAY_WALLET">👛 Ví SafePay</option>
        </select>
        {paymentConfig?.sepay && <p className="muted">Bạn có thể <Link to="/wallet" onClick={closeModal}>nạp ví SafePay qua SePay</Link> trước khi thanh toán.</p>}
      </div>
      <PromoCodeInput state={promoState} disabled={busy || items.length !== 1} />
      {items.length !== 1 && <p className="muted">Mã chỉ áp dụng khi đặt 1 món.</p>}
      <button className="btn btn-green" style={{ width: '100%' }} disabled={busy || promoState.busy || promoState.needsApply}>
        {busy ? 'Đang tạo đơn...' : 'Xác nhận đặt hàng'}
      </button>
    </form>
  );
}

function CartInner() {
  const toast = useToast();
  const { openModal } = useModal();
  const [busy, setBusy] = useState(null);
  const [code, setCode] = useState('');
  const [validatedPromo, setPromo] = useState(null);
  const [promoError, setPromoError] = useState('');

  const { data: cart, loading, error, reload } = useAsync(() => api('/cart'), []);

  const items = (cart?.items || []).filter((item) => item.listing?.status === 'ACTIVE');
  const subtotal = items.reduce((sum, { listing }) => sum + (listing.isFree ? 0 : listing.price), 0);
  const promo = items.length === 1 && validatedPromo?.listingId === items[0].listingId
    && validatedPromo.orderAmount === subtotal ? validatedPromo : null;

  async function removeItem(item) {
    setBusy(item.listingId);
    try {
      const { count } = await api('/cart/' + item.listingId, { method: 'DELETE' });
      notifyCartCount(count);
      toast('Đã xoá khỏi giỏ', 'ok');
      reload();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(null);
    }
  }

  async function clearCart() {
    if (!window.confirm('Xoá toàn bộ giỏ hàng?')) return;
    setBusy('clear');
    try {
      const { count } = await api('/cart', { method: 'DELETE' });
      notifyCartCount(count);
      reload();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(null);
    }
  }

  async function applyPromo() {
    if (!code.trim()) return;
    if (items.length !== 1) {
      setPromoError('Mã chỉ áp dụng khi đặt 1 món.');
      return;
    }
    setBusy('promo');
    setPromoError('');
    try {
      const result = await api('/promos/validate', {
        method: 'POST',
        body: { code: code.trim(), orderAmount: subtotal },
      });
      setPromo({ ...result, code: code.trim(), listingId: items[0].listingId, orderAmount: subtotal });
      toast('Đã áp dụng mã khuyến mãi', 'ok');
    } catch (error) {
      setPromo(null);
      setPromoError(error.message);
    } finally {
      setBusy(null);
    }
  }

  if (loading && !cart) return <div className="wrap"><Loading /></div>;
  if (error) return <div className="wrap"><ErrorState error={error} /></div>;
  if (!cart) return null;

  const discount = promo ? Math.min(promo.discount, subtotal) : 0;
  const estimated = subtotal - discount + SHIP_FEE * items.length;

  return (
    <div className="wrap">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 23 }}>🛒 Giỏ hàng ({cart.count})</h1>
        {cart.count > 0 && (
          <button className="btn btn-line btn-sm" disabled={Boolean(busy)} onClick={clearCart}>
            {busy === 'clear' ? 'Đang xoá...' : 'Xoá tất cả'}
          </button>
        )}
      </div>

      {cart.items.length ? (
        <div className="row2" style={{ gridTemplateColumns: '1.6fr 1fr', alignItems: 'start' }}>
          <div>
            {cart.items.map((item) => {
              const listing = item.listing;
              const available = listing?.status === 'ACTIVE';
              return (
                <div
                  key={item.listingId}
                  className="card"
                  style={{ padding: 16, marginBottom: 12, display: 'flex', gap: 14, alignItems: 'center' }}
                >
                  {available && <Link to={'/listing/' + listing.id}>
                    <img
                      src={img(listing.images?.[0]?.url)}
                      alt={listing.title}
                      style={{ width: 110, height: 88, objectFit: 'cover', borderRadius: 10 }}
                      onError={onImgError}
                    />
                  </Link>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {available ? <Link to={'/listing/' + listing.id} style={{ fontWeight: 700 }}>
                      {listing.title}
                    </Link> : <b>{listing?.title || 'Sản phẩm đã bị gỡ'}</b>}
                    {!available ? <p className="muted">Hiện không thể đặt món này.</p> : <>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {/* Mỗi tin là độc nhất; backend không có cột số lượng. */}
                      {listing.seller?.fullName || ''} · {listing.category?.name || ''} · SL: 1
                    </div>
                    <div style={{ marginTop: 6, fontWeight: 800, color: 'var(--green-dark)', fontSize: 16 }}>
                      {listing.isFree ? '🎁 0đ' : fmtVND(listing.price)}
                    </div>
                    </>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Xoá ${listing?.title || 'sản phẩm đã bị gỡ'} khỏi giỏ`}
                    className="btn btn-line btn-sm"
                    style={{ color: 'var(--red)' }}
                    disabled={Boolean(busy)}
                    onClick={() => removeItem(item)}
                  >
                    {busy === item.listingId ? 'Đang xoá...' : '✕ Xoá'}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="card cart-summary">
            <h3 style={{ marginBottom: 14 }}>Tổng đơn hàng</h3>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="muted">Tạm tính ({items.length} món có thể đặt)</span>
              <b>{fmtVND(subtotal)}</b>
            </div>
            {discount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="muted">Giảm giá</span>
                <b style={{ color: 'var(--green-dark)' }}>-{fmtVND(discount)}</b>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="muted">Phí giao hàng</span>
              <b>{fmtVND(SHIP_FEE * items.length)}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, borderTop: '1px dashed var(--line)', paddingTop: 10 }}>
              <span>Tổng dự kiến</span>
              <b style={{ color: 'var(--green-dark)', fontSize: 18 }}>{fmtVND(estimated)}</b>
            </div>

            <div className="form-row">
              <label className="lbl" htmlFor="cart-promo">Mã khuyến mãi</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="cart-promo"
                  className="input"
                  value={code}
                  disabled={Boolean(busy) || items.length !== 1}
                  onChange={(event) => {
                    setCode(event.target.value);
                    setPromo(null);
                    setPromoError('');
                  }}
                  placeholder="Nhập mã"
                  maxLength={30}
                />
                <button
                  type="button"
                  className="btn btn-line btn-sm"
                  disabled={Boolean(busy) || items.length !== 1 || !code.trim()}
                  onClick={applyPromo}
                >
                  {busy === 'promo' ? '...' : 'Áp dụng'}
                </button>
              </div>
              {items.length !== 1 && (
                <p className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
                  Mã chỉ áp dụng khi đặt 1 món.
                </p>
              )}
              {promoError && <p style={{ color: 'var(--red)', fontSize: 12, marginTop: 6 }}>{promoError}</p>}
              {promo && (
                <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                  {promo.promo?.name || promo.code} · giảm {fmtVND(discount)}
                </p>
              )}
            </div>

            <button
              type="button"
              className="btn btn-green"
              style={{ width: '100%', padding: 14 }}
              disabled={Boolean(busy) || loading || !items.length}
              onClick={() => openModal(<CheckoutForm items={items} promo={promo && { ...promo, discount }} onDone={reload} />)}
            >
              💳 Đặt hàng ({items.length} món)
            </button>
            <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
              Mỗi tin sẽ tạo 1 đơn riêng (khác người bán). Thanh toán cọc qua SafePay sau khi đặt.
            </p>
          </div>
        </div>
      ) : (
        <div className="empty">
          <div className="e">🛒</div>
          <p>Giỏ hàng trống.</p>
          <br />
          <Link className="btn btn-green" to="/">
            Tiếp tục mua sắm
          </Link>
        </div>
      )}
    </div>
  );
}

export default function Cart() {
  const { loggedIn } = useSession();
  if (!loggedIn) return <Navigate to="/login?next=%2Fcart" replace />;
  return <CartInner />;
}

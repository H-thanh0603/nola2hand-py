import { useId, useState } from 'react';
import { api } from '../api';
import { fmtVND } from '../utils';

export function usePromoCode(orderAmount, initialPromo = null) {
  const [code, setInput] = useState(initialPromo?.code || '');
  const [applied, setApplied] = useState(initialPromo);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const promo = applied?.code === code.trim() && applied?.orderAmount === orderAmount
    ? applied : null;

  function setCode(value) {
    setInput(value);
    setApplied(null);
    setError('');
  }

  async function apply() {
    if (busy || !code.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api('/promos/validate', {
        method: 'POST',
        body: { code: code.trim(), orderAmount },
      });
      setApplied({
        ...result,
        code: code.trim(),
        orderAmount,
        discount: Math.min(result.discount, orderAmount),
      });
    } catch (caught) {
      setApplied(null);
      setError(caught.message);
    } finally {
      setBusy(false);
    }
  }

  return { code, setCode, promo, error, busy, apply, needsApply: Boolean(code.trim()) && !promo };
}

export default function PromoCodeInput({ state, disabled = false }) {
  const id = useId();
  const { code, setCode, promo, error, busy, apply, needsApply } = state;

  return (
    <div className="form-row">
      <label className="lbl" htmlFor={id}>Mã khuyến mãi</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          id={id}
          className="input"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="Nhập mã khuyến mãi"
          maxLength={30}
          disabled={disabled || busy}
          aria-describedby={id + '-status'}
          aria-invalid={Boolean(error)}
        />
        <button type="button" className="btn btn-line btn-sm" onClick={apply} disabled={disabled || busy || !code.trim()}>
          {busy ? 'Đang kiểm tra...' : 'Áp dụng'}
        </button>
      </div>
      <div id={id + '-status'} aria-live="polite" style={{ fontSize: 12, marginTop: 6 }}>
        {error ? <p style={{ color: 'var(--red)' }}>{error}</p> : promo ? (
          <p style={{ color: 'var(--green-dark)' }}>{promo.promo?.name || promo.code} · giảm {fmtVND(promo.discount)}</p>
        ) : needsApply && !busy ? (
          <p className="muted">Bấm Áp dụng để dùng mã, hoặc xóa mã để tiếp tục.</p>
        ) : null}
      </div>
    </div>
  );
}

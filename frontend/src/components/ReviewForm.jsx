import { useState } from 'react';
import { api } from '../api';
import { useModal, useToast } from '../ui';

export default function ReviewForm({ order, onDone, productOnly = false }) {
  const toast = useToast();
  const { closeModal } = useModal();
  const [type, setType] = useState('PRODUCT');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api(`/reviews/orders/${order.id}/reviews`, {
        method: 'POST',
        body: { rating: Number(rating), comment, type },
      });
      closeModal();
      toast('Cảm ơn bạn đã đánh giá!', 'ok');
      onDone?.();
    } catch (error) {
      toast(error.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h3 style={{ marginBottom: 14 }}>⭐ {type === 'PRODUCT' ? 'Đánh giá sản phẩm đã mua' : 'Đánh giá người bán'}</h3>
      <p style={{ marginBottom: 14 }}>{order.listing?.title}</p>
      <p className="muted" style={{ marginBottom: 14 }}>Mỗi đơn hàng được gửi một đánh giá.</p>
      {!productOnly && (
        <div className="form-row">
          <label className="lbl" htmlFor="review-type">Nội dung đánh giá</label>
          <select id="review-type" className="input" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="PRODUCT">Sản phẩm đã mua</option>
            <option value="SELLER">Người bán</option>
          </select>
        </div>
      )}
      <div className="form-row">
        <label className="lbl" htmlFor="review-rating">Số sao</label>
        <select id="review-rating" className="input" value={rating} onChange={(event) => setRating(event.target.value)}>
          {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{'★'.repeat(value)} ({value})</option>)}
        </select>
      </div>
      <div className="form-row">
        <label className="lbl" htmlFor="review-comment">Nhận xét</label>
        <textarea id="review-comment" className="input" rows={3} value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1000} placeholder="Chia sẻ về chất lượng, tình trạng sản phẩm..." />
      </div>
      <button className="btn btn-green" style={{ width: '100%' }} disabled={busy}>
        {busy ? 'Đang gửi...' : 'Gửi đánh giá'}
      </button>
    </form>
  );
}

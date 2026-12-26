import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useSession } from '../session';
import { Avatar, ErrorState, Loading, Pagination, useAsync, useModal } from '../ui';
import { fmtDate } from '../utils';
import ReviewForm from './ReviewForm';

export default function ListingReviews({ listingId, onChanged }) {
  const [page, setPage] = useState(1);
  const { token } = useSession();
  const { openModal } = useModal();
  const reviews = useAsync(
    () => api(`/reviews/listings/${listingId}?page=${page}&limit=5`, { auth: false }),
    [listingId, page],
  );
  const pending = useAsync(
    () => token ? api(`/reviews/mine/pending?listingId=${listingId}`) : [],
    [listingId, token],
  );

  function reviewed() {
    setPage(1);
    reviews.reload();
    pending.reload();
    onChanged();
  }

  return (
    <section className="sect" style={{ marginTop: 20 }} aria-labelledby="product-reviews-heading">
      <h2 id="product-reviews-heading">Đánh giá sản phẩm</h2>
      <p className="muted">Chỉ người mua có đơn đã hoàn tất mới được đánh giá. Mỗi đơn một đánh giá.</p>
      <div style={{ margin: '14px 0' }}>
        {!token ? (
          <Link className="btn btn-line btn-sm" to={'/login?' + new URLSearchParams({ next: `/listing/${listingId}` })}>Đăng nhập để đánh giá</Link>
        ) : pending.loading ? (
          <p className="muted">Đang kiểm tra đơn đã mua...</p>
        ) : pending.error ? (
          <div role="alert">
            <p>Không kiểm tra được đơn đã mua: {pending.error.message}</p>
            <button className="btn btn-line btn-sm" onClick={pending.reload}>Thử lại</button>
          </div>
        ) : pending.data?.length ? (
          <button className="btn btn-green" onClick={() => openModal(<ReviewForm order={pending.data[0]} productOnly onDone={reviewed} />)}>Viết đánh giá sản phẩm</button>
        ) : (
          <Link className="text-link" to="/orders?status=COMPLETED">Xem đơn đã hoàn tất và đánh giá đã gửi</Link>
        )}
      </div>
      {reviews.loading ? <Loading /> : reviews.error ? (
        <>
          <ErrorState error={reviews.error} />
          <button className="btn btn-line btn-sm" onClick={reviews.reload}>Tải lại đánh giá</button>
        </>
      ) : (
        <>
          {!reviews.data?.data?.length && <p className="muted">Chưa có đánh giá sản phẩm nào.</p>}
          {(reviews.data?.data || []).map((review) => (
            <article key={review.id} style={{ padding: '16px 0', borderTop: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <Avatar user={review.reviewer} size={32} />
                <b>{review.reviewer?.fullName || 'Người mua'}</b>
                <span className="badge b-green">Đã mua hàng</span>
                <span className="muted" style={{ fontSize: 12 }}>{fmtDate(review.createdAt)}</span>
              </div>
              <p style={{ color: '#b45309', margin: '8px 0' }} aria-label={`${review.rating} trên 5 sao`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</p>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{review.comment || 'Người mua không để lại nhận xét.'}</p>
              {review.sellerReply && (
                <div style={{ marginTop: 12, padding: 12, background: 'var(--green-softer)', borderRadius: 8 }}>
                  <b>Phản hồi từ người bán</b>
                  <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{review.sellerReply}</p>
                </div>
              )}
            </article>
          ))}
          <Pagination meta={reviews.data?.meta} onPage={setPage} />
        </>
      )}
    </section>
  );
}

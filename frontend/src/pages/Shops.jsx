import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import ShopCard from '../components/ShopCard';
import { ErrorState, Loading, Pagination, useAsync } from '../ui';

export default function Shops() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') || '';
  const trusted = searchParams.get('trusted') === 'true';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const paramsString = searchParams.toString();

  useEffect(() => {
    setDraft(new URLSearchParams(paramsString).get('q') || '');
  }, [paramsString]);

  const { data, loading, error } = useAsync(
    () =>
      api(
        '/shops/search?' +
          new URLSearchParams({ q, limit: '12', page: String(page), ...(trusted ? { trusted: 'true' } : {}) }),
        { auth: false },
      ),
    [q, page, trusted],
  );

  function submit(event) {
    event.preventDefault();
    const next = new URLSearchParams();
    const value = draft.trim();
    if (value) next.set('q', value);
    if (trusted) next.set('trusted', 'true');
    setSearchParams(next);
  }

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} />;

  const shops = data?.data || [];

  return (
    <div className="wrap">
      <h1 style={{ fontSize: 23, marginBottom: 4 }}>{trusted ? 'Gian hàng uy tín' : 'Tìm gian hàng'}</h1>
      <p className="muted" style={{ marginBottom: 16 }}>
        {trusted ? 'Đã duyệt danh tính, có đơn hoàn tất và được người mua đánh giá từ 4/5.' : 'Khám phá các gian hàng trên Nola2Hand.'}
      </p>
      <form
        className="searchbar"
        style={{ maxWidth: 520, marginBottom: 20 }}
        onSubmit={submit}
      >
        <input
          placeholder="Nhập tên shop..."
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label="Tên shop"
        />
        <button type="submit">🔍 Tìm</button>
      </form>

      <label className="free-filter" style={{ marginBottom: 20 }}>
        <input type="checkbox" checked={trusted} onChange={(event) => {
          const next = new URLSearchParams(searchParams);
          if (event.target.checked) next.set('trusted', 'true');
          else next.delete('trusted');
          next.delete('page');
          setSearchParams(next);
        }} /> Chỉ xem gian hàng uy tín
      </label>
      {shops.length ? (
        <>
          <div className="shops-grid">
            {shops.map((shop) => <ShopCard key={shop.id} shop={shop} />)}
          </div>
          <Pagination
            meta={data.meta}
            onPage={(next) => {
              const params = new URLSearchParams(searchParams);
              if (q) params.set('q', q);
              if (next > 1) params.set('page', String(next));
              else params.delete('page');
              setSearchParams(params);
            }}
          />
        </>
      ) : (
        <div className="empty">
          <div className="e">🏪</div>
          {q ? (
            <p>
              Không tìm thấy gian hàng &quot;<b>{q}</b>&quot;.
            </p>
          ) : (
            <p>{trusted ? 'Chưa có gian hàng đủ tiêu chí uy tín.' : 'Chưa có gian hàng nào.'}</p>
          )}
        </div>
      )}
    </div>
  );
}

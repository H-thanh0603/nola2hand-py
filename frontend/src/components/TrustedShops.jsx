import { Link } from 'react-router-dom';
import { api } from '../api';
import { Icon, useAsync } from '../ui';
import ShopCard from './ShopCard';

export default function TrustedShops() {
  const { data, loading, error, reload } = useAsync(() => api('/shops/search?trusted=true&limit=4', { auth: false }));
  const shops = data?.data || [];
  return (
    <section className="wrap trusted-shops" id="trusted-shops" aria-label="Gian hàng uy tín" aria-busy={loading}>
      <div className="trusted-shops-panel">
        <div className="trusted-shops-intro">
          <h2><Icon name="shield" /> Gian hàng uy tín</h2>
          <p>Đã duyệt danh tính, có đơn hoàn tất và được người mua đánh giá từ 4/5.</p>
          <Link className="text-link" to="/shops?trusted=true">Khám phá gian hàng <Icon name="arrow" /></Link>
        </div>
        {shops.length ? (
          <div className="trusted-shops-grid">{shops.map((shop) => <ShopCard key={shop.id} shop={shop} />)}</div>
        ) : error ? (
          <div className="trusted-shops-state" role="status"><p>Chưa tải được gian hàng uy tín.</p><button className="btn btn-line" onClick={reload}>Thử lại</button></div>
        ) : loading ? (
          <div className="trusted-shops-state trusted-shops-placeholder" role="status">Đang tìm gian hàng uy tín…</div>
        ) : (
          <p className="trusted-shops-state">Chưa có gian hàng đủ tiêu chí. <Link to="/shops">Xem tất cả gian hàng</Link></p>
        )}
      </div>
    </section>
  );
}

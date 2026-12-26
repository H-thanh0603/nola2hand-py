import { Link } from 'react-router-dom';
import { Avatar, Icon } from '../ui';
import './shop-card.css';

export default function ShopCard({ shop }) {
  return (
    <Link className="card shop-card" to={'/shop/' + shop.id}>
      <div className="shop-card-heading">
        <Avatar user={{ fullName: shop.shopName, avatarUrl: shop.avatarUrl }} size={56} />
        <div>
          <h3>{shop.shopName}</h3>
          {shop.identityVerified && <span className="shop-verification"><Icon name="shield" /> Danh tính đã duyệt</span>}
        </div>
      </div>
      <dl className="shop-card-stats">
        <div><dt>Đánh giá</dt><dd>{shop.totalReviews > 0 ? <><Icon name="star" /> {Number(shop.rating).toFixed(1)}/5</> : 'Chưa có'}</dd></div>
        <div><dt>Lượt đánh giá</dt><dd>{shop.totalReviews}</dd></div>
        <div><dt>Đơn hoàn tất</dt><dd>{shop.totalOrders}</dd></div>
      </dl>
      <div className="shop-card-footer">
        <span>{shop.productsCount} sản phẩm đang bán</span>
        <span className="text-link">Xem gian hàng <Icon name="arrow" /></span>
      </div>
    </Link>
  );
}

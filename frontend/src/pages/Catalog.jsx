import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useCategoryState } from '../categories';
import { useSession } from '../session';
import { CATEGORY_DESIGNS, CONDITION_NAMES, DELIVERY_NAMES } from '../constants';
import { fmtVND, img, onImgError, qs } from '../utils';
import '../home.css';
import SearchAutocomplete from '../components/SearchAutocomplete';
import TrustedShops from '../components/TrustedShops';
import {
  ErrorState,
  Icon,
  ListingCard,
  Loading,
  Pagination,
  categoryIcon,
  useAsync,
  useToast,
} from '../ui';

const FILTER_KEYS = [
  'q',
  'condition',
  'minPrice',
  'maxPrice',
  'city',
  'deliveryMethod',
  'verified',
  'isFree',
];

const SORT_OPTIONS = [
  ['', 'Tin nổi bật'],
  ['newest', 'Mới nhất'],
  ['best_sellers', 'Gian hàng bán nhiều'],
  ['most_viewed', 'Xem nhiều nhất'],
  ['price_asc', 'Giá thấp đến cao'],
  ['price_desc', 'Giá cao đến thấp'],
];

function HomeShelf({ title, subtitle, to, items, badge }) {
  if (!items?.length) return null;
  return (
    <section className="wrap home-shelf" aria-label={title}>
      <div className="section-heading">
        <div><h2>{title}</h2><p className="muted">{subtitle}</p></div>
        <Link className="text-link" to={to}>Xem tất cả <Icon name="arrow" /></Link>
      </div>
      <div className="pgrid">
        {items.map((listing, index) => (
          <div className="shelf-item" key={listing.id}>
            <span className="shelf-rank">#{index + 1}</span>
            <ListingCard listing={listing} />
            <span className="shelf-badge">{badge(listing)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

const FILTER_LABELS = {
  q: 'Từ khóa',
  condition: 'Tình trạng',
  minPrice: 'Từ',
  maxPrice: 'Đến',
  city: 'Địa điểm',
  deliveryMethod: 'Giao nhận',
  verified: 'Xác minh',
  isFree: 'Cho tặng',
};

function readFilters(params) {
  const filters = {};
  FILTER_KEYS.forEach((key) => {
    const value = params.get(key);
    if (value) filters[key] = value;
  });
  return filters;
}

// Nấc giá cho thanh kéo: mỗi nấc rộng ~2 lần nấc trước để kéo được cả hàng
// trăm nghìn lẫn hàng tỷ. Thanh kéo chỉ đổi giá trị, không đổi API lọc.
const PRICE_STEPS = [
  0, 100_000, 200_000, 500_000, 1_000_000, 2_000_000, 5_000_000,
  10_000_000, 20_000_000, 50_000_000, 100_000_000, 200_000_000,
  500_000_000, 1_000_000_000, 2_000_000_000,
];
const PRICE_MAX_INDEX = PRICE_STEPS.length - 1;

function priceIndex(value) {
  const amount = Number(String(value || '').replace(/[^\d]/g, ''));
  if (!amount) return 0;
  let best = 0;
  PRICE_STEPS.forEach((step, index) => {
    if (Math.abs(step - amount) < Math.abs(PRICE_STEPS[best] - amount)) best = index;
  });
  return best;
}

function filterValueLabel(key, value) {
  if (key === 'condition') return CONDITION_NAMES[value] || value;
  if (key === 'deliveryMethod') return DELIVERY_NAMES[value] || value;
  if (key === 'minPrice' || key === 'maxPrice') return fmtVND(value);
  if (value === 'true') return 'Có';
  return value;
}

export default function Catalog() {
  const { slug } = useParams();
  const categoryState = useCategoryState();
  const categories = Array.isArray(categoryState.data) ? categoryState.data : [];
  const [searchParams, setSearchParams] = useSearchParams();
  const { token } = useSession();
  const navigate = useNavigate();
  const toast = useToast();

  const category = slug
    ? categories.find((item) => item.slug === slug)
    : null;
  const filters = readFilters(searchParams);
  const activeFilters = Object.keys(filters).length > 0;
  const urlPage = Math.max(1, Number(searchParams.get('page')) || 1);
  const sort = searchParams.get('sort') || '';
  const home = !slug && !activeFilters && !sort && urlPage <= 1;
  const basePath = category ? '/category/' + category.slug : '/';

  const [draft, setDraft] = useState(() => ({ ...readFilters(searchParams), categorySlug: slug || '' }));
  const [filterError, setFilterError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bannerBroken, setBannerBroken] = useState(false);
  const paramsString = searchParams.toString();

  useEffect(() => {
    setDraft({ ...readFilters(new URLSearchParams(paramsString)), categorySlug: slug || '' });
  }, [paramsString, slug]);

  const query = { ...filters, limit: 12 };
  if (sort) query.sort = sort;
  if (urlPage > 1) query.page = urlPage;
  if (category) query.categoryId = category.id;
  const queryString = qs(query);

  const { data, loading, error } = useAsync(async () => {
    if (slug && !category) return null;
    return api('/listings?' + queryString, { auth: false });
  }, [queryString, slug]);
  const { data: bannerData } = useAsync(
    () => home ? api('/banners?position=HOME_HERO', { auth: false }) : [],
    [home],
  );
  const { data: recommended } = useAsync(
    () => home ? api('/listings/recommended?limit=8', { auth: Boolean(token) }) : null,
    [home, token],
  );
  const { data: mostViewedData } = useAsync(
    () => home ? api('/listings?sort=most_viewed&limit=8', { auth: false }) : null,
    [home],
  );

  useEffect(() => setBannerBroken(false), [bannerData?.[0]?.imageUrl]);

  function setFilter(key, value) {
    const next = new URLSearchParams(searchParams);
    if (key !== 'page') next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  }

  function patchDraft(key, value) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  const minIndex = priceIndex(draft.minPrice);
  const maxIndex = draft.maxPrice ? priceIndex(draft.maxPrice) : PRICE_MAX_INDEX;

  function setMinIndex(value) {
    const index = Math.max(0, Math.min(Number(value), maxIndex));
    patchDraft('minPrice', index > 0 ? String(PRICE_STEPS[index]) : '');
  }

  function setMaxIndex(value) {
    const index = Math.min(PRICE_MAX_INDEX, Math.max(Number(value), minIndex));
    patchDraft('maxPrice', index < PRICE_MAX_INDEX ? String(PRICE_STEPS[index]) : '');
  }

  const priceText =
    minIndex === 0 && maxIndex === PRICE_MAX_INDEX
      ? 'Mọi mức giá'
      : `${minIndex > 0 ? fmtVND(PRICE_STEPS[minIndex]) : '0 đ'} — ${
          maxIndex < PRICE_MAX_INDEX ? fmtVND(PRICE_STEPS[maxIndex]) : 'không giới hạn'
        }`;

  function applyFilters(event) {
    event.preventDefault();
    const min = String(draft.minPrice || '').trim();
    const max = String(draft.maxPrice || '').trim();
    const invalid =
      (min && (!Number.isFinite(Number(min)) || Number(min) < 0)) ||
      (max && (!Number.isFinite(Number(max)) || Number(max) < 0)) ||
      (min && max && Number(min) > Number(max));
    if (invalid) {
      setFilterError('Giá phải không âm; giá đến phải lớn hơn hoặc bằng giá từ.');
      return;
    }
    setFilterError('');
    const next = new URLSearchParams();
    const q = String(draft.q || '').trim();
    if (q) next.set('q', q);
    if (draft.condition) next.set('condition', draft.condition);
    if (min) next.set('minPrice', min);
    if (max) next.set('maxPrice', max);
    if (draft.isFree === 'true') next.set('isFree', 'true');
    const city = String(draft.city || '').trim();
    if (city) next.set('city', city);
    if (draft.deliveryMethod) next.set('deliveryMethod', draft.deliveryMethod);
    if (draft.verified === 'true') next.set('verified', 'true');
    if (sort) next.set('sort', sort);
    const path = draft.categorySlug ? '/category/' + encodeURIComponent(draft.categorySlug) : '/';
    navigate(path + (next.size ? '?' + next : ''));
  }

  async function saveSearch() {
    if (!token) {
      const next = basePath + (paramsString ? '?' + paramsString : '');
      navigate('/login?' + new URLSearchParams({ next }));
      return;
    }
    const suggested = filters.q || category?.name || 'Đồ tôi đang tìm';
    const name = prompt('Tên tìm kiếm theo dõi:', suggested);
    if (!name?.trim()) return;
    const payload = { ...filters };
    if (category) payload.categoryId = category.id;
    try {
      await api('/saved-searches', {
        method: 'POST',
        body: { name: name.trim(), filters: payload },
      });
      toast(
        'Đã theo dõi. Tin mới phù hợp sẽ xuất hiện trong thông báo.',
        'ok',
      );
    } catch (requestError) {
      toast(requestError.message, 'err');
    }
  }

  if (slug && !category && categoryState.loading) return <Loading />;
  if (slug && categoryState.error) {
    return (
      <div className="empty">
        <p>Chưa tải được danh mục.</p>
        <button type="button" className="btn btn-line" onClick={categoryState.reload}>Thử lại</button>
      </div>
    );
  }
  if (slug && !category) {
    return (
      <div className="empty">
        <div className="e">📦</div>
        <h1>Không tìm thấy danh mục</h1>
        <p>Danh mục có thể đã được gỡ.</p>
        <Link className="btn btn-green" to="/">
          Về trang chủ
        </Link>
      </div>
    );
  }

  const design =
    CATEGORY_DESIGNS[category?.slug] || {
      theme: 'tech',
      title: 'Đồ cũ, giá trị mới.',
      description:
        'Khám phá các tin đăng trong danh mục và tìm món đồ phù hợp với bạn.',
      topics: [],
    };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} />;

  const res = data;
  const banners = bannerData || [];
  const mostViewed = mostViewedData?.data || [];
  const heroListing = res?.data?.[0];
  const page = Math.max(1, res?.meta?.page || 1);

  return (
    <>
      {category ? (
        <div className="wrap category-intro">
          <nav className="crumbs" aria-label="Đường dẫn">
            <Link to="/">Trang chủ</Link> / <span>{category.name}</span>
          </nav>
          <section className={'category-hero ' + design.theme}>
            <div>
              <span className="eyebrow">Khám phá danh mục</span>
              <h1>{category.name}</h1>
              <h2>{design.title}</h2>
              <p>{design.description}</p>
              <div className="chips">
                {design.topics.map((topic) => (
                  <Link
                    key={topic}
                    className={
                      'chip' + (filters.q === topic ? ' on' : '')
                    }
                    to={basePath + '?' + qs({ q: topic })}
                  >
                    {topic} ↗
                  </Link>
                ))}
              </div>
            </div>
            <div className="category-art" aria-hidden="true">
              <span>
                <Icon name={categoryIcon(category.slug)} />
              </span>
              <small>Đồ cũ. Giá trị mới.</small>
            </div>
          </section>
        </div>
      ) : activeFilters || page > 1 || sort ? (
        <div className="wrap search-intro">
          <nav className="crumbs" aria-label="Đường dẫn">
            <Link to="/">Trang chủ</Link> / Tìm sản phẩm
          </nav>
          <h1>
            {filters.q
              ? `Kết quả cho “${filters.q}”`
              : sort === 'best_sellers' ? 'Tin từ gian hàng bán nhiều' : 'Tìm món đồ phù hợp'}
          </h1>
          <p className="muted">
            Điều chỉnh bộ lọc để chọn đúng món bạn cần.
          </p>
        </div>
      ) : (
        <section className="hero marketplace-hero">
          <div className="wrap">
            <div className="home-hero">
              <div className="hero-copy">
                <span className="hero-kicker">
                  <Icon name="cycle" /> Vòng đời mới cho đồ còn tốt
                </span>
                <h1>
                  Món đồ bạn cần.
                  <br />
                  Mức giá bạn thích.
                </h1>
                <p className="muted">
                  Từ chiếc laptop đi làm đến món đồ cho góc nhà.
                  <br className="desktop-break" /> Khám phá đồ đã qua sử dụng, chọn điều hợp với mình.
                </p>
                <div className="hero-actions">
                  <button
                    type="button"
                    className="btn btn-green"
                    onClick={() => {
                      const target = document.getElementById('trusted-shops') || document.getElementById('catalog-results');
                      target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
                    }}
                  >
                    Khám phá gian hàng <Icon name="arrow" />
                  </button>
                  <Link className="btn btn-line" to="/seller">
                    Đăng tin bán đồ
                  </Link>
                </div>
                <nav className="hero-quick-links" aria-label="Khám phá nhanh">
                  <Link to="/?maxPrice=500000">Dưới 500.000 đ</Link>
                  <Link to="/?isFree=true">Cho tặng miễn phí</Link>
                  <Link to="/?sort=newest">Tin mới đăng</Link>
                </nav>
                <div className="hero-benefits">
                  <span>
                    <Icon name="shield" /> Ký quỹ SafePay
                  </span>
                  <span>
                    <Icon name="chat" /> Trao đổi trực tiếp
                  </span>
                </div>
              </div>
              <div className="hero-visual">
                {heroListing ? (
                  <Link className="hero-product" to={'/listing/' + heroListing.id}>
                    <span className="hero-product-tag">
                      Khám phá món đồ này
                    </span>
                    <img
                      src={img(heroListing.images?.[0]?.url)}
                      alt={heroListing.title}
                      fetchPriority="high"
                      onError={onImgError}
                    />
                    <div className="hero-product-caption">
                      <div>
                        <span>
                          {heroListing.category?.name || 'Đồ còn tốt'}
                        </span>
                        <strong>{heroListing.title}</strong>
                      </div>
                      <b>
                        {heroListing.isFree
                          ? 'Cho tặng 0đ'
                          : fmtVND(heroListing.price)}
                      </b>
                    </div>
                    <span className="hero-product-link">
                      <Icon name="arrow" />
                    </span>
                  </Link>
                ) : (
                  <div className="hero-empty">
                    <Icon name="cycle" />
                    <h2>
                      Cũ với bạn.
                      <br />
                      Mới với ai đó.
                    </h2>
                    <Link className="btn btn-green" to="/seller">
                      Đăng món đồ đầu tiên
                    </Link>
                  </div>
                )}
                <span className="visual-note">
                  <Icon name="cycle" /> Cũ với bạn, mới với ai đó
                </span>
              </div>
            </div>
            <div className="trust-strip">
              <span>
                <Icon name="search" /> Tìm theo tình trạng, giá và địa điểm
              </span>
              <span>
                <Icon name="compare" /> So sánh trước khi chọn
              </span>
              <span>
                <Icon name="shield" /> Tiền cọc được giữ hộ qua SafePay
              </span>
            </div>
          </div>
        </section>
      )}

      {home && <TrustedShops />}

      {home && (
        <section className="wrap category-discovery home-categories">
          <div className="section-heading">
            <div>
              <h2>Bạn đang tìm gì?</h2>
              <p className="muted">Bắt đầu từ một danh mục bạn yêu thích.</p>
            </div>
            <Link className="text-link" to="/shops">
              Khám phá gian hàng <Icon name="arrow" />
            </Link>
          </div>
          <div className="catgrid">
            {categories.map((item) => (
              <Link
                key={item.id}
                className={'catcard cat-' + item.slug}
                to={'/category/' + item.slug}
              >
                <span className="e">
                  <Icon name={categoryIcon(item.slug)} />
                </span>
                <b>{item.name}</b>
                <span>
                  Xem sản phẩm <Icon name="arrow" />
                </span>
              </Link>
            ))}
          </div>
          {banners[0] && !bannerBroken && (
            <div className="home-banner card">
              <img
                src={img(banners[0].imageUrl)}
                alt={banners[0].title || 'Ưu đãi Nola2Hand'}
                onError={() => setBannerBroken(true)}
              />
            </div>
          )}
        </section>
      )}

      {home && (
        <>
          <HomeShelf
            title="Đang được quan tâm"
            subtitle="Những món đang được quan tâm nhiều."
            to="/?sort=most_viewed"
            items={mostViewed.slice(0, 4)}
            badge={(l) => `${l.views ?? 0} lượt xem`}
          />
        </>
      )}

      <section className="wrap catalog-section" id="catalog-results">
        <div className="section-heading">
          <div>
            <span className="eyebrow">
              {category ? 'Chọn món đồ phù hợp' : 'Đồ tốt đang chờ bạn'}
            </span>
            <h2>
              {category
                ? 'Tin đăng ' + category.name.toLocaleLowerCase('vi')
                : 'Khám phá tin đăng'}
            </h2>
            <button
              type="button"
              className="btn btn-line btn-sm"
              onClick={saveSearch}
            >
              🔔 Theo dõi tìm kiếm này
            </button>
            <p className="muted">
              <b>{res?.meta?.total || 0}</b> tin đăng
              {filters.q ? ` cho “${filters.q}”` : ' đang phù hợp'}
            </p>
          </div>
          <label className="catalog-sort" htmlFor="f-sort">
            Sắp xếp
            <select
              className="input"
              id="f-sort"
              value={sort}
              onChange={(event) => setFilter('sort', event.target.value)}
            >
              {SORT_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
        </div>

        <div className={'catalog-layout' + (home ? ' catalog-home' : '')}>
          <aside className="catalog-sidebar">
            <button
              type="button"
              className="btn btn-line filter-toggle"
              aria-expanded={filtersOpen}
              aria-controls="catalog-filters"
              onClick={() => setFiltersOpen((value) => !value)}
            >
              <Icon name="filter" /> Bộ lọc tìm kiếm
            </button>
            <form
              id="catalog-filters"
              className={'filter-panel card' + (filtersOpen ? ' filters-open' : '')}
              onSubmit={applyFilters}
            >
              <div className="filter-title">
                <h3>
                  <Icon name="filter" /> Bộ lọc tìm kiếm
                </h3>
                <Link to={basePath}>Đặt lại</Link>
              </div>
              <div className="form-row">
                <label className="lbl" htmlFor="filter-q">
                  Từ khóa
                </label>
                <SearchAutocomplete
                  className="input"
                  id="filter-q"
                  label="Từ khóa"
                  value={draft.q || ''}
                  placeholder="Tên món đồ..."
                  onChange={(value) => patchDraft('q', value)}
                  categoryId={categories.find((item) => item.slug === draft.categorySlug)?.id}
                  onSelect={(item) => item.type === 'category'
                    ? setDraft((current) => ({ ...current, categorySlug: item.slug, q: '' }))
                    : patchDraft('q', item.text)}
                />
              </div>
              <div className="form-row">
                <label className="lbl" htmlFor="f-category">Loại sản phẩm</label>
                <select className="input" id="f-category" value={draft.categorySlug || ''}
                  onChange={(event) => patchDraft('categorySlug', event.target.value)}>
                  <option value="">Tất cả loại sản phẩm</option>
                  {categories.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}
                </select>
              </div>
              <div className="form-row">
                <label className="lbl" htmlFor="f-city">
                  Địa điểm
                </label>
                <input
                  className="input"
                  id="f-city"
                  value={draft.city || ''}
                  placeholder="Tỉnh / thành phố"
                  onChange={(event) => patchDraft('city', event.target.value)}
                />
              </div>
              <div className="form-row">
                <label className="lbl" htmlFor="f-delivery">
                  Giao nhận
                </label>
                <select
                  className="input"
                  id="f-delivery"
                  value={draft.deliveryMethod || ''}
                  onChange={(event) =>
                    patchDraft('deliveryMethod', event.target.value)
                  }
                >
                  <option value="">Tất cả</option>
                  <option value="MEETUP">Gặp trực tiếp</option>
                  <option value="DELIVERY">Giao hàng</option>
                </select>
              </div>
              <label className="free-filter">
                <input
                  id="f-verified"
                  type="checkbox"
                  checked={draft.verified === 'true'}
                  onChange={(event) =>
                    patchDraft('verified', event.target.checked ? 'true' : '')
                  }
                />{' '}
                Người bán đã duyệt danh tính
              </label>
              <div className="form-row">
                <label className="lbl" htmlFor="f-cond">
                  Tình trạng
                </label>
                <select
                  className="input"
                  id="f-cond"
                  value={draft.condition || ''}
                  onChange={(event) =>
                    patchDraft('condition', event.target.value)
                  }
                >
                  <option value="">Tất cả tình trạng</option>
                  {Object.entries(CONDITION_NAMES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <fieldset className="price-filter">
                <legend>Khoảng giá</legend>
                <div className="price-slider">
                  <div className="price-slider-track" />
                  <div
                    className="price-slider-fill"
                    style={{
                      left: (minIndex / PRICE_MAX_INDEX) * 100 + '%',
                      right: (1 - maxIndex / PRICE_MAX_INDEX) * 100 + '%',
                    }}
                  />
                  <input
                    className="price-thumb"
                    id="f-min"
                    type="range"
                    min="0"
                    max={PRICE_MAX_INDEX}
                    step="1"
                    value={minIndex}
                    aria-label="Giá thấp nhất"
                    style={{ zIndex: minIndex >= maxIndex ? 3 : 1 }}
                    onChange={(event) => setMinIndex(event.target.value)}
                  />
                  <input
                    className="price-thumb"
                    id="f-max"
                    type="range"
                    min="0"
                    max={PRICE_MAX_INDEX}
                    step="1"
                    value={maxIndex}
                    aria-label="Giá cao nhất"
                    style={{ zIndex: 2 }}
                    onChange={(event) => setMaxIndex(event.target.value)}
                  />
                </div>
                <p className="price-slider-value" id="price-slider-value">
                  {priceText}
                </p>
              </fieldset>
              <label className="free-filter">
                <input
                  id="f-free"
                  type="checkbox"
                  checked={draft.isFree === 'true'}
                  onChange={(event) =>
                    patchDraft('isFree', event.target.checked ? 'true' : '')
                  }
                />{' '}
                Chỉ xem đồ cho tặng 0đ
              </label>
              <p id="filter-error" className="filter-error" role="alert">
                {filterError}
              </p>
              <button className="btn btn-green" type="submit">
                Áp dụng bộ lọc
              </button>
            </form>

            <nav className="category-links card" aria-label="Các danh mục">
              <h3>Danh mục khác</h3>
              <Link to="/">Tất cả tin đăng</Link>
              {categories.map((item) => (
                <Link
                  key={item.id}
                  to={'/category/' + item.slug}
                  aria-current={item.id === category?.id ? 'page' : undefined}
                >
                  <Icon name={categoryIcon(item.slug)} /> {item.name} <span>›</span>
                </Link>
              ))}
            </nav>
            <div className="safepay-note">
              <span aria-hidden="true">
                <Icon name="shield" />
              </span>
              <b>Tiền cọc được giữ hộ</b>
              <p>
                Ví SafePay giữ tiền cọc trong khi đơn hàng được xử lý. Xem kỹ
                tình trạng và trao đổi với người bán trước khi mua.
              </p>
            </div>
          </aside>

          <div className="catalog-products">
            {activeFilters && (
              <div className="active-filters">
                <div className="filter-chips">
                  {Object.entries(filters).map(([key, value]) => (
                    <button
                      key={key}
                      type="button"
                      className="chip"
                      onClick={() => setFilter(key, '')}
                    >
                      {FILTER_LABELS[key] || key}:{' '}
                      {filterValueLabel(key, value)} ×
                    </button>
                  ))}
                </div>
                <Link to={basePath}>Xóa bộ lọc ✕</Link>
              </div>
            )}

            <div className="pgrid">
              {res?.data?.length ? (
                res.data.map((listing) => (
                  <ListingCard key={listing.id} listing={listing} />
                ))
              ) : (
                <div className="empty catalog-empty">
                  <div className="e">
                    <Icon
                      name={category ? categoryIcon(category.slug) : 'box'}
                    />
                  </div>
                  <h3>
                    {activeFilters
                      ? 'Chưa tìm thấy món đồ phù hợp'
                      : 'Danh mục này chưa có tin đăng'}
                  </h3>
                  <p>
                    {activeFilters
                      ? 'Thử thay đổi từ khóa hoặc mở rộng khoảng giá.'
                      : 'Bạn có món đồ thuộc danh mục này? Hãy là người đăng tin đầu tiên.'}
                  </p>
                  <Link
                    className="btn btn-green"
                    to={activeFilters ? basePath : '/seller/new'}
                  >
                    {activeFilters ? 'Xóa bộ lọc' : 'Đăng tin bán đồ'}
                  </Link>
                  <Link className="btn btn-line" to="/">
                    Khám phá tất cả tin đăng
                  </Link>
                </div>
              )}
            </div>

            {res?.noExactMatch && res?.suggestions?.length > 0 && (
              <div className="no-match-suggest">
                <h3>Có thể bạn quan tâm</h3>
                <div className="pgrid">
                  {res.suggestions.map((listing) => (
                    <ListingCard key={listing.id} listing={listing} />
                  ))}
                </div>
              </div>
            )}

            <Pagination
              meta={res?.meta}
              onPage={(next) => {
                setFilter('page', String(next));
                document.getElementById('catalog-results')?.scrollIntoView({ behavior: 'smooth' });
              }}
            />
          </div>
        </div>

        {!category && !activeFilters && page <= 1 && recommended?.items?.length ? (
          <>
            <h2 style={{ fontSize: 19, margin: '26px 0 14px' }}>
              ✨ Gợi ý cho bạn{' '}
              {recommended.basedOn === 'favorites' && (
                <span
                  className="muted"
                  style={{ fontSize: 12, fontWeight: 400 }}
                >
                  (dựa trên tin bạn đã lưu)
                </span>
              )}
            </h2>
            <div className="pgrid">
              {recommended.items.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}

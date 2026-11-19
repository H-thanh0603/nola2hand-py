# Siết bảo mật Nola2Hand — Kế hoạch thực thi

> **Dành cho agent:** làm từng task, chạy test của task, rồi commit đúng phạm vi task đó. Không gộp commit.

**Mục tiêu:** đóng các lỗ hổng Must fix và các điểm yếu Should fix đã chốt trong báo cáo rà soát, mỗi mục một commit, không đổi API công khai ngoài các trường hợp đã nêu.

**Kiến trúc:** sửa tại chỗ trong router/service hiện có; thêm một helper nhỏ cho (a) cấu hình production, (b) IP sau proxy, (c) hạn ban 7 ngày. Không thêm dependency.

**Tech stack:** FastAPI, SQLAlchemy sync, Pydantic Settings, PyJWT, pytest (test tích hợp chạm DB Supabase thật, fixture tự dọn).

**Spec:** báo cáo rà soát trong hội thoại ngày 2026-11-19 (18 finding, nhóm Must/Should/Nice).

## Ràng buộc chung

- DB dùng chung với bản Node cũ: **không xoá/đổi cột**, không đổi shape JSON mà frontend đang dùng.
- Test chạy: `cd backend && .venv/bin/python -m pytest <file>::<test> -q`.
- Mỗi commit chỉ chứa file của task đó.
- Không sửa `work/` (untracked, việc của người dùng).
- Test hiện có `tests/test_after_sales_api.py::test_bao_cao_vi_pham_va_xu_ly` đang fail vì REMOVE_CONTENT chưa ẩn tin — task 7 phải làm nó pass.

## Review Focus

- Thiếu `NODE_ENV=production` hoặc secret yếu → app phải từ chối khởi động, không chỉ log.
- `/auth/me` và `/users/me/profile` không được lộ bất kỳ cột `*Otp*`, `sessionVersion`, `googleId`, token hash.
- Report do buyer tạo cho LISTING với `targetUserId` của người khác → ban phải rơi vào chủ tin, không rơi vào `targetUserId`.
- Ban 7 ngày phải tự hết sau 7 ngày và chỉ áp cho đúng marker; ban vĩnh viễn không được hết hạn.
- PATCH tin đang `PENDING_REVIEW` không được tự chuyển `ACTIVE`; PATCH tin `REJECTED` vẫn 409.

---

### Task 1: Chặn nạp tiền giả khi chưa opt-in

**Files:**
- Modify: `backend/app/config.py`
- Modify: `backend/app/routers/wallet.py:129-143`
- Modify: `../.env.example`
- Test: `backend/tests/test_security.py`

**Interfaces:**
- Produces: `Settings.enable_fake_topup: bool` (default `False`).
- Produces: `ApiError(503, "Nạp tiền cần cổng thanh toán đã xác minh")` khi tắt.

- [ ] **Step 1: Viết test** — `Settings(database_url="postgresql://x", enable_fake_topup=True)` đọc được; gọi `POST /wallet/topup` khi `settings.enable_fake_topup` False trả 503 (monkeypatch settings trong test).
- [ ] **Step 2: Chạy test, xác nhận fail.**
- [ ] **Step 3:** thêm `enable_fake_topup: bool = False` vào Settings; đổi guard topup thành `if not settings.enable_fake_topup:`; thêm dòng `ENABLE_FAKE_TOPUP=true` (kèm cảnh báo chỉ dùng ở máy dev) vào `../.env.example`; thêm vào `backend/.env` local để test cũ chạy được.
- [ ] **Step 4: Chạy test + `pytest tests/test_orders_api.py::test_...` một ca có `_topup`.**
- [ ] **Step 5: Commit** `fix(wallet): tắt nạp tiền giả theo mặc định`.

### Task 2: Chặn cấu hình production nguy hiểm

**Files:**
- Modify: `backend/app/config.py`
- Modify: `../.env.example`
- Test: `backend/tests/test_security.py`

**Interfaces:**
- Produces: `Settings` raise `ValidationError` khi `node_env == "production"` và (`jwt_secret` < 32 ký tự hoặc thuộc danh sách mặc định, hoặc `enable_fake_topup`).

- [ ] **Step 1: Test** dựng `Settings(node_env="production", jwt_secret="dev-only-secret", database_url="postgresql://x")` → `pytest.raises(ValidationError)`; secret 40 ký tự + `enable_fake_topup=False` → OK.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** thêm `@model_validator(mode="after")` trong `Settings`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(config): từ chối khởi động production với JWT secret yếu`.

### Task 3: Không trả cột bí mật trong hồ sơ

**Files:**
- Modify: `backend/app/serialize.py` (thêm `USER_PUBLIC_FIELDS`, `public_user`)
- Modify: `backend/app/routers/auth.py:392-405`
- Modify: `backend/app/routers/users.py:22-35`
- Test: `backend/tests/test_users_api.py`, `backend/tests/test_auth_api.py`

**Interfaces:**
- Produces: `serialize.public_user(row) -> dict` chỉ gồm các cột an toàn.
- `/auth/me` vẫn trả `roles`, `sellerProfile`, `wallet` như cũ.

- [ ] **Step 1: Test** assert các key `emailOtpHash`, `emailOtpExpiresAt`, `emailOtpAttempts`, `passwordOtpHash`, `passwordOtpExpiresAt`, `passwordOtpAttempts`, `sessionVersion`, `googleId`, `passwordHash` không có trong body của cả hai endpoint.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** whitelist cột; dùng ở 2 router.
- [ ] **Step 4: Pass; chạy thêm `tests/test_auth_api.py`.**
- [ ] **Step 5: Commit** `fix(users): chỉ trả cột hồ sơ an toàn`.

### Task 4: Report suy ra chủ nội dung

**Files:**
- Modify: `backend/app/routers/reports.py:65-110`
- Test: `backend/tests/test_after_sales_api.py` (thêm test riêng)

**Interfaces:**
- Produces: `_content_owner(db, target_type, target_id) -> int`, map: LISTING/LISTING_DESC → `Listing.sellerId`, MESSAGE → `Message.senderId`, AVATAR → `targetId` (User.id), SHOP/USER → `targetId`; COMMENT → `ApiError(400, ...)`; id không tồn tại → 404.
- `targetUserId` gửi lên bị **bỏ qua**, DB lưu giá trị suy ra.

- [ ] **Step 1: Test** buyer báo LISTING của seller A nhưng gửi `targetUserId` của seller B; gọi admin resolve `BAN_PERMANENT`; assert A bị ban, B còn ACTIVE.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** implement; gán `report.targetUserId = owner`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(reports): suy ra chủ nội dung thay vì tin targetUserId`.

### Task 5: Ban 7 ngày hết hạn

**Files:**
- Create: `backend/app/services/bans.py`
- Modify: `backend/app/routers/auth.py` (login + `verify` path dùng `current_user`)
- Modify: `backend/app/deps.py` (`current_user`)
- Modify: `backend/app/routers/reports.py` (dùng marker chung)
- Test: `backend/tests/test_auth_api.py`

**Interfaces:**
- Produces: `BAN_7_DAYS_MARK = "khóa 7 ngày"`; `lift_expired_ban(db, user) -> bool` mở ban khi `status == "BANNED"` và marker nằm trong `banReason` và `bannedAt + 7 ngày <= now()`.

- [ ] **Step 1: Test** set user BANNED, `banReason="x (khóa 7 ngày)"`, `bannedAt=now()-8d`; login → 200 và status ACTIVE. User ban vĩnh viễn (`khóa vĩnh viễn`, bannedAt cũ) → vẫn 403.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** implement helper, gọi sau khi load user ở login và trong `current_user`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(reports): ban 7 ngày tự hết hạn`.

### Task 6: REMOVE_CONTENT thực sự ẩn nội dung

**Files:**
- Modify: `backend/app/routers/reports.py:276-286`
- Test: `backend/tests/test_after_sales_api.py::test_bao_cao_vi_pham_va_xu_ly` (đang fail)

- [ ] **Step 1:** chạy test hiện có, xác nhận fail `'RESERVED' == 'HIDDEN'`.
- [ ] **Step 2:** implement: LISTING/LISTING_DESC → `Listing.status = "HIDDEN"` (chỉ khi đang ACTIVE/RESERVED/PENDING_REVIEW); AVATAR → `User.avatarUrl = None`; SHOP/USER giữ audit noop; MESSAGE/COMMENT ghi audit `REMOVE_CONTENT_UNSUPPORTED`.
- [ ] **Step 3: Chạy test → pass.**
- [ ] **Step 4: Commit** `fix(reports): ẩn nội dung khi admin chọn REMOVE_CONTENT`.

### Task 7: Tin PENDING_REVIEW không tự duyệt; boost/favorite kiểm tra trạng thái

**Files:**
- Modify: `backend/app/routers/listings.py:663-720, 745-770, 790-810`
- Test: `backend/tests/test_listing_moderation.py`, `backend/tests/test_listings_api.py`

- [ ] **Step 1: Test** tạo tin rồi force `PENDING_REVIEW`; PATCH giá → 409 và status vẫn PENDING_REVIEW. Boost tin HIDDEN → 400, không trừ ví. Favorite listing id không tồn tại → 404.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** trong `update_listing`, nếu `listing.status == "PENDING_REVIEW"` → không cho PATCH (409) hoặc giữ nguyên status; chọn **giữ nguyên**: `values(**data, status=listing.status if listing.status == "PENDING_REVIEW" else "ACTIVE", ...)`.
- [ ] **Step 4: Pass; chạy cả `tests/test_listings_api.py`.**
- [ ] **Step 5: Commit** `fix(listings): không tự duyệt tin chờ duyệt, chặn boost tin ẩn`.

### Task 8: Mỗi user chỉ dùng mã khuyến mãi một lần

**Files:**
- Modify: `backend/app/services/orders.py:140-220`
- Test: `backend/tests/test_orders_api.py`

- [ ] **Step 1: Test** cùng buyer tạo 2 đơn với cùng mã còn lượt → đơn thứ hai 400 "Bạn đã dùng mã này".
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** trong nhánh promo, `select(Promo).where(...).with_for_update()`, kiểm tra `PromoUsage` theo `(promoId, userId)` trước khi tăng `usedCount`; thêm `PromoUsage` như cũ.
- [ ] **Step 4: Pass; chạy `tests/test_orders_api.py`.**
- [ ] **Step 5: Commit** `fix(promos): giới hạn mỗi người dùng một lượt`.

### Task 9: Lấy IP thật sau reverse proxy

**Files:**
- Modify: `backend/app/config.py` (`trust_proxy_headers: bool = False`)
- Modify: `backend/app/limits.py`
- Modify: `backend/app/routers/auth.py:25-33`
- Test: `backend/tests/test_security.py`

**Interfaces:**
- Produces: `limits.client_ip(request) -> str`; khi `settings.trust_proxy_headers` thì lấy phần tử đầu `X-Forwarded-For`, ngược lại `request.client.host`.

- [ ] **Step 1: Test** request giả có header XFF `1.2.3.4, 10.0.0.1`; bật cờ → `client_ip` trả `1.2.3.4`; tắt → trả host.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** implement + thay 3 chỗ dùng `request.client.host`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(limits): lấy IP thật khi chạy sau proxy`.

### Task 10: Lỗi 500 DoS nhẹ do input

**Files:**
- Modify: `backend/app/deps.py:45-58`
- Modify: `backend/app/routers/users.py:258-275`
- Test: `backend/tests/test_security.py`, `backend/tests/test_users_api.py`

- [ ] **Step 1: Test** token hợp lệ nhưng `sub="abc"` → 401; PATCH `{"dateOfBirth": ""}` → 400.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** bọc `int(payload["sub"])` trong `try/except (KeyError, TypeError, ValueError)` → `ApiError(401, ...)`; đổi điều kiện ngày sinh thành `if changes.get("dateOfBirth") is not None:` và `_js_date("")` → `ApiError(400, "Ngày sinh không hợp lệ")`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(api): trả 401/400 thay vì 500 cho token và ngày sinh`.

### Task 11: CORS chỉ cho origin cấu hình

**Files:**
- Modify: `backend/app/config.py`
- Modify: `backend/app/main.py:86-92`
- Modify: `../.env.example`
- Test: `backend/tests/test_security.py`

**Interfaces:**
- Produces: `Settings.cors_origins: str = ""`; `Settings.allowed_origins -> list[str]` = env split hoặc `[client_url, app_url]` đã dedupe.

- [ ] **Step 1: Test** client gửi `Origin: https://evil.example` → không có header `access-control-allow-origin`; `Origin: http://localhost:5173` → có.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** thay `allow_origin_regex=".*"` bằng `allow_origins=settings.allowed_origins`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(cors): chỉ cho origin đã cấu hình`.

### Task 12: Lỗi 500 lộ exception

**Files:**
- Modify: `backend/app/errors.py:60-64`
- Test: `backend/tests/test_security.py`

- [ ] **Step 1: Test** gọi handler với `Exception("boom /srv/secret")` → body không chứa `boom`, có message chung.
- [ ] **Step 2: Fail.**
- [ ] **Step 3:** trả `"Lỗi hệ thống, vui lòng thử lại sau"`; vẫn `logging.exception`.
- [ ] **Step 4: Pass.**
- [ ] **Step 5: Commit** `fix(errors): không lộ chi tiết exception ra client`.

---

## Ngoài phạm vi đợt này (đã ghi nhận)

- Sidecar video: thêm shared token, TTL job — cần sửa `video-agent` + backend cùng lúc, làm đợt riêng.
- Upload công khai / ảnh URL ngoài: đổi sẽ phá dữ liệu và test dùng URL ngoài; cần quyết định sản phẩm.
- `become_seller` chưa xác minh, chat `listingId`, trạng thái return/dispute, mã đơn, bài viết, saved-search: mức thấp, để sau.
- Rate-limit theo tài khoản khi login: cần bảng đếm mới; chỉ sửa IP trong đợt này.

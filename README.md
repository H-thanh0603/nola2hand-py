# Nola2Hand (Python + React)

Bản viết lại của sàn thương mại điện tử đồ cũ **Nola2Hand** bằng **FastAPI** (backend) và **React** (frontend).

- Bản gốc đang chạy được (Node.js + Express + Prisma + frontend thuần): [H-thanh0603/nola2hand-ft](https://github.com/H-thanh0603/nola2hand-ft)
- Dùng chung **một database PostgreSQL trên Supabase** với bản gốc. Không cần nạp lại dữ liệu; xem [`docs/DATABASE.md`](docs/DATABASE.md).
- Mục tiêu: giữ nguyên toàn bộ 143 endpoint cũ để frontend có thể chuyển sang React từng bước.

## Trạng thái

- Backend FastAPI: đủ **143/143 endpoint** của bản Express, giữ nguyên đường dẫn và dạng JSON.
- Frontend React: đủ màn hình mua sắm, tài khoản, ví/đơn/ký quỹ, kênh người bán và quản trị.
- Đã đối chiếu JSON hai backend trên cùng database (70/72 ca khớp; 2 ca còn lại là lỗi sẵn có của bản Node)
  và chạy thử luồng tiền + quản trị qua giao diện React.

## Cấu trúc

```
backend/    FastAPI: router, model SQLAlchemy, service nghiệp vụ, migration Alembic
frontend/   React + Vite + React Router; bản build nằm ở `frontend/dist`
docs/       `PROJECT.md` (tổng quan), `API.md` (endpoint), `DATABASE.md` (Supabase), `TASKS.md` (kế hoạch), `KE-HOACH-TASK-4-NGUOI.xlsx` (bản Excel giao việc)
```

## Chạy thử

```bash
# Backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env    # rồi sửa DATABASE_URL (Supabase), JWT_SECRET
uvicorn app.main:app --reload --port 4000

# Frontend (dev, proxy /api + /uploads sang cổng 4000)
cd frontend
npm install
npm run dev                # http://localhost:5173

# Bản build: backend tự phục vụ frontend/dist tại http://localhost:4000/
cd frontend && npm run build
```

Google login dùng `GOOGLE_CLIENT_ID` trong `backend/.env`; frontend tự lấy qua `/api/v1/auth/config`.
Trong Google Cloud Console, thêm `http://localhost:4000` (và `http://localhost:5173` khi chạy Vite)
vào **Authorized JavaScript origins** của OAuth client.

## Email xác nhận đăng ký

Đăng ký gửi mã OTP 6 số (10 phút) và liên kết xác nhận (24 giờ) đến email của từng người đăng ký.
Người dùng có thể xác nhận bằng một trong hai cách, hoặc bấm **Gửi lại mã** trên trang xác nhận.

1. Tạo tài khoản [Resend](https://resend.com/signup) bằng `tthhaannhh06032005@gmail.com` để thử nhận thư vào Gmail này.
2. Tạo khóa có quyền gửi email tại [API Keys](https://resend.com/api-keys), rồi điền vào `backend/.env`:

   ```dotenv
   RESEND_API_KEY="<khóa vừa tạo>"
   MAIL_FROM="Nola2Hand <onboarding@resend.dev>"
   CLIENT_URL="http://localhost:5173"
   ```

3. Khởi động lại backend, mở `http://localhost:5173/#/register`, đăng ký bằng Gmail trên, kiểm tra hộp thư đến và thư rác. Nếu email đã có tài khoản, mở `/#/verify-otp`, nhập email và bấm **Gửi lại mã**.
4. Khi gửi cho người dùng khác, [xác minh tên miền gửi thư](https://resend.com/domains) rồi đổi `MAIL_FROM` sang địa chỉ thuộc tên miền đó. Địa chỉ `onboarding@resend.dev` chỉ gửi thử đến email của tài khoản Resend ([giới hạn gửi thử](https://resend.com/docs/api-reference/errors)). Đặt `CLIENT_URL` thành URL frontend thực tế khi triển khai; nếu dùng bản build do backend phục vụ, dùng `http://localhost:4000` ở máy local.

Không commit khóa API. Khi chưa cấu hình Resend trong development, thư chỉ lưu tại `backend/.local/mail/`, không gửi đến Gmail. Production báo dịch vụ chưa cấu hình.

## Tạo video quảng bá 10 giây (tuỳ chọn)

Người bán vào **Kênh người bán → Video quảng bá** để dựng video dọc 9:16 từ tối đa 3 ảnh sản phẩm.
Video do [Muse](https://muse.ai) sinh ra qua một sidecar Node chạy cùng máy.

**Giới hạn cố định:** mỗi video đúng **10 giây**, tối đa **3 ảnh**, tổng ảnh ≤ 8 MB.
Prompt người dùng nhập được làm sạch — mọi mốc `15s / 20 giây / 1 phút` đều bị bỏ, hệ thống luôn ép 10 giây.

Cài đặt một lần:

```bash
sudo apt install ffmpeg          # cần google-chrome nữa
cd video-agent && npm start      # nghe http://127.0.0.1:48910
```

Lần chạy đầu cần đăng nhập Muse **đúng profile của agent** (agent chạy Chrome ẩn, nên đăng nhập
ở cửa sổ Chrome thường không có tác dụng):

```bash
cd video-agent && node login.js   # mở cửa sổ Chrome, đăng nhập muse.ai, Ctrl+C khi xong
```

Kiểm tra: `curl 127.0.0.1:48910/health` → `"museLogin": true`.

Bật trong `backend/.env`:

```
VIDEO_AGENT_ENABLED=true
VIDEO_AGENT_URL=http://127.0.0.1:48910
```

Chi tiết API và cảnh báo: [`video-agent/README.md`](video-agent/README.md).

## Database dùng chung

Database nằm trên Supabase. Thông tin kết nối và cách vào làm cùng: [`docs/DATABASE.md`](docs/DATABASE.md).
Connection string gửi riêng, không commit `backend/.env`.

## Lưu ý quan trọng

Chỉ chạy **một** backend chạm database tại mỗi thời điểm. Bản Node có vòng lặp 60 giây tự huỷ đơn quá hạn
(`nola2hand-ft/src/app.js:79`); chạy song song hai backend sẽ khiến cùng một đơn bị xử lý hai lần.

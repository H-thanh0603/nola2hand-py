# Nạp SafePay qua SePay và thanh toán VNPay

## Trạng thái triển khai

Mã tích hợp không đồng nghĩa cổng đã thu tiền thật. Thiếu tài khoản ngân hàng kết nối SePay, khóa webhook, merchant VNPay hoặc URL công khai thì chưa thể xác nhận hoạt động thực tế. Không điền khóa mẫu để làm cổng hiện trạng thái bật.

Migration `d9e0f1a2b3c4` nối tiếp revision `c8d9e0f1a2b3`, chỉ thêm bảng `BankTransfer`, index, khóa ngoại và RLS; không sửa/xóa bảng hay giao dịch cũ. Kiểm tra `alembic current` và được chủ dự án đồng ý trước khi áp dụng trên DB dùng chung.

```bash
cd backend
.venv/bin/alembic current
.venv/bin/alembic upgrade head
```

Khởi động lại backend sau migration và cấu hình. `GET /api/v1/payments/config` chỉ trả trạng thái sẵn sàng, không trả khóa bí mật. VNPay sandbox được ghi rõ trên giao diện. Nạp demo bị chặn ở API khi QR ngân hàng, SePay hoặc VNPay live được cấu hình, kể cả khi cờ demo cũ còn bật.

## Chỉ hiển thị QR chuyển khoản

Điền `SEPAY_BANK_CODE`, `SEPAY_BANK_NAME`, `SEPAY_ACCOUNT_NUMBER`, `SEPAY_ACCOUNT_NAME` trong `backend/.env`. Ví dụ VPBank dùng mã `VPB`; giữ số tài khoản ở dạng chuỗi để không mất số 0 đầu. Không cần merchant VNPay hay khóa webhook cho chế độ này. Tắt `ENABLE_FAKE_TOPUP`.

Sau khi khởi động lại backend, `/api/v1/payments/config` trả `bankQr: true`. Người dùng vào Ví → Nạp tiền, nhập số tiền rồi bấm **Hiện mã QR chuyển khoản**. QR chứa tài khoản nhận tiền, số tiền và nội dung `NOLA NAP VI <userId>`. API chỉ tạo thông tin QR, không ghi giao dịch hay thay đổi số dư.

Ảnh QR được tạo bởi [dịch vụ QR SePay](https://developer.sepay.vn/vi/tien-ich-khac/tao-qr-code); trình duyệt cần Internet để tải ảnh. Nếu tải ảnh thất bại, thông tin chuyển khoản vẫn hiển thị để sao chép.

Chưa kết nối ngân hàng/webhook thì hệ thống không tự xác nhận, cộng ví hoặc đưa giao dịch ngân hàng vào danh sách ngoài lề. Khách giữ biên lai để quản trị viên đối soát. Chế độ QR ngân hàng cũng chặn API nạp demo dù cờ demo còn bật.

## Kết nối SePay

1. Tạo tài khoản SePay và kết nối tài khoản ngân hàng nhận tiền của hệ thống. Chọn chế độ thật, không dùng tài khoản mô phỏng.
2. Điền trực tiếp trong `backend/.env`, không gửi khóa qua chat và không commit:

```dotenv
SEPAY_BANK_CODE=VCB
SEPAY_BANK_NAME=Vietcombank
SEPAY_ACCOUNT_NUMBER=
SEPAY_ACCOUNT_NAME=
SEPAY_WEBHOOK_SECRET=
ENABLE_FAKE_TOPUP=false
```

`SEPAY_BANK_NAME` phải khớp trường `gateway` của ngân hàng trong webhook; account number giữ nguyên số 0 đầu. Secret HMAC ít nhất 32 ký tự, tạo ngẫu nhiên, lưu ở cả SePay và server.

3. Tạo webhook POST JSON tới `https://<ten-mien>/api/v1/payments/sepay/webhook`. Chọn xác thực **HMAC-SHA256**. Endpoint kiểm tra chữ ký trên bytes gốc và timestamp lệch tối đa 5 phút.
4. Chọn mọi giao dịch tiền vào của tài khoản này. **Không bật “chỉ gửi khi có mã thanh toán” hoặc lọc theo tiền tố**, vì chuyển sai nội dung vẫn phải đến hàng chờ admin. Cấu trúc mã nhận diện: tiền tố `NOLA`, hậu tố 20 ký tự chữ và số.

Tài liệu chính thức: [Payload, phản hồi, chống trùng](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook), [HMAC-SHA256](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc), [QR động](https://docs.sepay.vn/tao-qr-code-vietqr-dong.html).

## Luồng tiền và giao dịch ngoài lề

- Người dùng tạo yêu cầu nạp 10.000–500.000.000 đ, nhận QR và nội dung duy nhất. Tạo QR hay bấm “Kiểm tra thanh toán” không cộng tiền.
- Chỉ webhook có chữ ký hợp lệ, đúng ngân hàng/tài khoản, đúng nội dung, đúng số tiền và thời điểm giao dịch trong 30 phút của yêu cầu mới cộng ví. Thời điểm ngân hàng được dùng để không làm mất tiền khi webhook đến trễ.
- Mọi biên nhận tiền vào hợp lệ được lưu cùng payload gốc. Trùng event ID hoặc tham chiếu ngân hàng không cộng thêm. Giao dịch sai/thiếu nội dung, sai tiền, mã đã trả, quá hạn hoặc vượt hạn mức ví giữ trạng thái `UNMATCHED`.
- Admin tài chính vào **Giao dịch ngoài lề**, đối chiếu chứng từ, tra đúng email khách và xác nhận nhận diện trước khi cộng **đúng số tiền thực nhận**. Hoặc chuyển hoàn tại ngân hàng rồi nhập mã chứng từ và căn cứ. Nút xác nhận hoàn tiền không tự chuyển tiền ngân hàng.
- Giao dịch đã xử lý không được cộng/hoàn lại lần nữa. Các xử lý thủ công có admin ID, thời gian và nhật ký audit. Người dùng thường/admin nội dung không được truy cập.

Webhook chỉ nhận các giao dịch mà SePay gửi tới. Theo dõi log giao webhook và gửi lại các event thất bại trong SePay; chưa có tác vụ tự động kéo sao kê để phục hồi giao dịch mà webhook chưa từng tới server. Không tự nhập hay xử lý các bảng prototype của nhánh khác trong DB dùng chung.

## Chạy VNPay sandbox

Đăng ký merchant thử nghiệm tại [VNPay Sandbox](https://sandbox.vnpayment.vn/devreg/). Dùng `TmnCode` và `Hash Secret` do VNPay cấp cho chính merchant sandbox này; khóa tự tạo hoặc khóa của bộ test nội bộ không xác thực được với VNPay.

Điền trực tiếp hai giá trị vào `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET` trong `backend/.env`, không gửi khóa qua chat. Cấu hình thử nghiệm trên máy local:

```dotenv
VNPAY_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html
VNPAY_RETURN_URL=http://localhost:5173/payment/vnpay-return
ENABLE_FAKE_TOPUP=false
```

Nếu dùng cổng hoặc hostname frontend khác, đổi return URL tương ứng. Khởi động lại backend sau khi điền khóa. `/api/v1/payments/config` phải trả `vnpay: true`, `vnpayMode: "sandbox"`, `demoTopup: false`; trước khi có khóa, `vnpay: false` là đúng. Giao diện nạp ví ghi rõ VNPay thử nghiệm. Tiền cộng trong quá trình sandbox là số dư kiểm thử, không phải tiền thu từ khách.

Dùng tài khoản QA khi thử, không kết hợp giao dịch sandbox với số dư khách hàng thật. ReturnURL có kiểm chữ ký nên có thể xác nhận khi trình duyệt quay về local; callback IPN từ VNPay cần một endpoint công khai. Không chuyển ReturnURL thành địa chỉ webhook IPN.

## Bật VNPay thật

Nhập `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` do VNPay cấp cho merchant thật. Đặt `VNPAY_URL` bằng URL production trong hồ sơ merchant; URL mặc định của dự án là sandbox nên nhập mỗi TMN/HASH vẫn chưa chuyển sang thu tiền thật.

Đặt `VNPAY_RETURN_URL=https://<ten-mien>/payment/vnpay-return`, đăng ký IPN `https://<ten-mien>/api/v1/payments/vnpay/ipn` với VNPay. Tắt demo. Không gửi khóa merchant trong chat, Git hay log.

Kiểm tra `/api/v1/payments/config` phải có `vnpay: true`, `vnpayMode: "live"`, `demoTopup: false`. Callback không xử lý khi thiếu khóa; callback VNPay không thể xác nhận intent SePay. Trước khi mở cho khách, chạy giao dịch nhỏ bằng tài khoản được chủ dự án cho phép, đối soát số tiền thực nhận và xác nhận callback lặp không cộng trùng. Chưa thực hiện giao dịch tiền thật trong lần triển khai mã này.

## Kiểm thử

```bash
cd backend
.venv/bin/python -m pytest tests/test_sepay_api.py tests/test_payments.py -q -p no:warnings
cd ../frontend
npm run build
```

Các test tích hợp dùng DB trong cấu hình và tạo dữ liệu QA; nên chạy trên DB thử riêng đã áp dụng migration. Kiểm thử SePay dùng webhook ký bằng khóa kiểm thử, không gọi ngân hàng hoặc chuyển tiền thật.

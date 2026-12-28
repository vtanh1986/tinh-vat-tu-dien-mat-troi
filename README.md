# Tính vật tư điện mặt trời

Trang tính là một file `public/index.html`, không cần bước build. `public/pdfjs/` là bộ đọc PDF của Mozilla (pdf.js 6.4.299, giấy phép Apache 2.0) dùng để lấy thông số từ datasheet. `src/` là phần đăng nhập và quản trị chạy trên Cloudflare Workers.

## Đăng nhập

- Chỉ Gmail có trong bảng `users` (Cloudflare D1) mới vào được. Người có `role = 'admin'` thêm, xóa người dùng ở `/quan-tri`.
- Trang không có cách nào tạo thêm người quản trị. Muốn đổi thì sửa trực tiếp trong D1.
- `GOOGLE_CLIENT_ID` trong `wrangler.jsonc` là mã công khai của Google. Địa chỉ trang phải có trong mục Authorized JavaScript origins của mã này.
- Cấu trúc bảng ở `schema.sql`. Chạy thử: `npm test` (cần Node 22 trở lên).

## Cập nhật trang

Sửa `public/index.html` rồi đẩy lên nhánh `main`. Cloudflare tự đưa bản mới lên.

## Nối với Cloudflare (làm một lần)

1. Cloudflare → Workers & Pages → Create application → GitHub, chọn kho mã này.
2. Giữ tên Worker là `tinh-vat-tu-dien-mat-troi` (phải trùng `name` trong `wrangler.jsonc`), để trống lệnh build, lệnh deploy là `npx wrangler deploy`.
3. Bấm Save and Deploy.

## Tự đọc ảnh, bản vẽ mái

`src/ai.js` gọi Workers AI (binding `AI`): Qwen 3.8 27B, khi lỗi hoặc gần hết lượt thì dùng Gemma 4 26B. Bảng `ai_use` trong D1 đếm số neuron mỗi ngày và dừng ở 10.000, là phần miễn phí của Cloudflare, tính lại lúc 7 giờ sáng giờ Việt Nam.

Với bản vẽ mặt bằng mái, AI chỉ tìm khung mái và kích thước; trang nắn thẳng ảnh (cả ảnh chụp xiên lẫn giấy cong) rồi tự chia mặt mái theo nét vẽ (các khối chữ nhật, đường xéo 45°, vùng có nét ngói). Bản vẽ không đủ rõ thì dùng mặt mái AI trả về.

## Dữ liệu

Công trình và ảnh mái được lưu trong trình duyệt của người dùng, không lưu trên máy chủ. Khi tự nhận diện mái, ảnh được gửi qua máy chủ tới Workers AI để đọc rồi bỏ đi. Máy chủ chỉ lưu danh sách Gmail được vào, lần đăng nhập gần nhất và thư viện thiết bị (thông số đọc từ datasheet, không lưu file PDF). Người quản trị thêm, xóa thiết bị; mọi người được đăng nhập đều chọn được. Thiết bị do người khác thêm chỉ nằm trên trình duyệt của họ. Dùng "Tải file sao lưu" để chuyển sang máy khác.

# Tính vật tư điện mặt trời

Trang một file, không cần bước build: `public/index.html`.

## Cập nhật trang

Sửa `public/index.html` rồi đẩy lên nhánh `main`. Cloudflare tự đưa bản mới lên.

## Nối với Cloudflare (làm một lần)

1. Cloudflare → Workers & Pages → Create application → GitHub, chọn kho mã này.
2. Giữ tên Worker là `tinh-vat-tu-dien-mat-troi` (phải trùng `name` trong `wrangler.jsonc`), để trống lệnh build, lệnh deploy là `npx wrangler deploy`.
3. Bấm Save and Deploy.

## Dữ liệu

Công trình và ảnh mái được lưu trong trình duyệt của người dùng, không gửi lên máy chủ. Dùng "Tải file sao lưu" để chuyển sang máy khác.

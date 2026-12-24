-- key: Gmail đã chuẩn hóa (chữ thường, bỏ dấu chấm và phần sau dấu +)
CREATE TABLE users (
  key TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
  created INTEGER NOT NULL,
  last_login INTEGER
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, -- SHA-256 của mã phiên trong cookie
  key TEXT NOT NULL REFERENCES users(key) ON DELETE CASCADE,
  exp INTEGER NOT NULL
);
CREATE INDEX sessions_key ON sessions(key);

-- Thư viện thiết bị lấy từ datasheet, data là JSON (Worker cũng tự tạo bảng này nếu chưa có)
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL);

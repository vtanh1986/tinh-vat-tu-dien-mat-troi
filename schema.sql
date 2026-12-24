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

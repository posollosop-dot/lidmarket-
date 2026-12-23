-- Таблица заявок для Neon (PostgreSQL).
-- Функция api/lead.js создаёт её автоматически при первой заявке,
-- но таблицу можно создать и вручную в Neon SQL Editor.
CREATE TABLE IF NOT EXISTS leads (
  id BIGSERIAL PRIMARY KEY,
  number TEXT NOT NULL,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  sphere TEXT NOT NULL DEFAULT '',
  need TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Последние заявки (удобно проверять в SQL Editor):
-- SELECT number, name, contact, need, file_name, created_at
-- FROM leads ORDER BY created_at DESC LIMIT 20;

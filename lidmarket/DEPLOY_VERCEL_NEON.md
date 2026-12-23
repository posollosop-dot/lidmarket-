# Деплой «везде»: Vercel (сайт) + Neon (база заявок) + Telegram (уведомления)

Архитектура после деплоя:

```
Посетитель -> Vercel (статика + функция /api/lead)
                |-> Neon Postgres: заявка сохраняется в таблицу leads
                |-> Telegram: сообщение + прикреплённый файл приходят боту @leadmarketz_bot
```

Локальный `server.py` остаётся для запуска на VPS/локально; на Vercel работает
serverless-функция `api/lead.js` (форма на сайте обращается к тому же адресу `/api/lead`).

---

## Шаг 1. Neon — строка подключения

1. Откройте [neon.tech](https://neon.tech) → войдите в свой аккаунт.
2. Создайте проект (регион — ближайший к вашей аудитории, например EU Frankfurt).
3. На дашборде проекта скопируйте **Connection string** (режим **Pooled**):
   `postgresql://user:pass@ep-...-pooler....neon.tech/neondb?sslmode=require`
4. (Необязательно) В **SQL Editor** выполните `neon-schema.sql` — таблица `leads`
   создастся и сама при первой заявке, но ручное создание нагляднее.

Эту строку мы используем как `DATABASE_URL`.

## Шаг 2. Vercel — переменные окружения

В проекте Vercel: **Settings → Environment Variables**, окружение **Production**
(при желании — также Preview):

| Переменная | Значение |
|---|---|
| `TELEGRAM_BOT_TOKEN` | токен бота @leadmarketz_bot |
| `TELEGRAM_CHAT_ID` | ваш chat ID |
| `DATABASE_URL` | строка подключения Neon из шага 1 |

Рекомендуется отметить значения как **Sensitive**.

## Шаг 3. Деплой (любой вариант)

### Вариант A — через CLI из этой папки
```bash
npm install -g vercel
vercel login
vercel link            # выбрать/создать проект
# переменные окружения добавить в дашборде (шаг 2) или командами:
# vercel env add TELEGRAM_BOT_TOKEN production
# vercel env add TELEGRAM_CHAT_ID production
# vercel env add DATABASE_URL production
vercel --prod
```
Vercel сам определит статичный сайт в корне и функцию в `api/lead.js`,
зависимости (`@neondatabase/serverless`, `formidable`) поставит из `package.json`.

### Вариант B — импорт из GitHub
1. Загрузите папку проекта в GitHub (файл `.env` не коммитится — он в `.gitignore`).
2. На vercel.com → **Add New → Project** → импортируйте репозиторий.
3. Framework Preset: **Other**, Root Directory: `./` — настройки по умолчанию подходят.
4. Добавьте переменные окружения (шаг 2) и нажмите **Deploy**.

### Вариант C — мы деплоим за вас
Пришлите в чат: (1) строку `DATABASE_URL` из Neon и (2) Vercel API Token
(vercel.com → Settings → Tokens). После деплоя токен лучше отозвать
(**Revoke**) и выпустить новый при необходимости — токен даёт полный доступ
к аккаунту Vercel, относитесь к нему как к паролю.

## Шаг 4. Проверка

1. Откройте выданный Vercel-URL (например, `your-project.vercel.app`).
2. Отправьте тестовую заявку через форму внизу сайта.
3. Проверьте три места:
   - **Telegram** — пришло сообщение заявки (+ файл, если прикрепляли);
   - **Neon** — в Table Editor / SQL Editor появилась строка в `leads`;
   - сайт показал экран «Заявка отправлена» с номером DBS-xxxx.

## Домен и «везде»

- Vercel-URL уже работает с любого устройства и страны (CDN Vercel).
- Свой домен: Vercel → проект → **Settings → Domains** → добавить домен и
  указать DNS-записи у регистратора по подсказкам Vercel. После этого сайт
  будет одинаково доступен по `вашдомен.ru` и по `*.vercel.app`.

## Нюансы

- Функция `/api/lead` принимает файлы до 10 МБ — как и локальный сервер.
- Если `DATABASE_URL` не задан, заявки всё равно уходят в Telegram (Neon пропускается).
- Если Telegram не настроен, но Neon задан — заявка сохраняется в базу и форма отвечает успехом.
- `vercel dev` локально поднимает сайт с функцией на `localhost:3000` — удобно тестировать без `server.py`.
- Секреты нельзя хранить в коде: только в `.env` локально и в Environment Variables на Vercel.

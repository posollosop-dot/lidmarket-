# LidMarket — 8 бизнес-систем в одном сайте

Ресторан · Склад крепёжа (FASTENER PRO) · Автосервис · Салон красоты (ÉLAN) · **PHUKET RENT FLOW** (аренда техники на Пхукете) · Груз Зерно · AUTO IMPORT PRO

Статика (HTML) + serverless API (`api/`) + Neon PostgreSQL. Деплой — Vercel (бесплатный тариф).

## Как опубликовать на GitHub и Vercel (бесплатно, ~10 минут)

### Шаг 1. Создать репозиторий на GitHub
1. Зайдите на <https://github.com> (создайте аккаунт, если нет).
2. Кнопка **+ → New repository** (или <https://github.com/new>).
3. Имя: `lidmarket`, доступность: **Public**.
4. **НЕ** ставить галочки «Add a README» и «Add .gitignore» (нужен полностью пустой репозиторий).
5. Нажмите **Create repository**.

### Шаг 2. Загрузить файлы в репозиторий (любой способ)

**Способ А — через браузер (без программ, проще всего):**
1. Распакуйте архив `lidmarket-repo.zip` — получится папка `lidmarket`.
2. В своём репозитории на GitHub нажмите **Add file → Upload files**.
3. Перетащите **всю папку `lidmarket` целиком** в окно браузера (работает в Chrome/Edge/Firefox).
4. Нажмите **Commit changes**.

**Способ Б — GitHub Desktop (удобно для дальнейших обновлений):**
1. Установите <https://desktop.github.com> и войдите в аккаунт.
2. **File → Add Local Repository** → выберите папку `lidmarket` (GitHub Desktop сам создаст git-репозиторий в ней).
3. **Publish repository** → имя `lidmarket`, Public.

**Способ В — через терминал (git):**
```bash
cd lidmarket
git push -u origin https://github.com/ВАШ_ЛОГИН/lidmarket.git main
```
> Если `origin` ещё не задан: `git remote add origin https://github.com/ВАШ_ЛОГИН/lidmarket.git`
> Пароль при push — **не** пароль аккаунта, а токен: GitHub → **Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token**, галочка **repo**. Вставьте токен вместо пароля.

### Шаг 3. Подключить Vercel к GitHub
1. Зайдите на <https://vercel.com> → **Sign Up → Continue with GitHub**.
2. **Add New → Project → Import** → выберите репозиторий **lidmarket**.
3. Оставьте настройки по умолчанию (Framework: Other, Root Directory: `./`) → **Deploy**.
4. После первого деплоя откройте **Settings → Environment Variables** и добавьте:
   - `DATABASE_URL` — строка подключения Neon (обязательно, без неё API вернёт 503).
   - `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID` — опционально, если нужны заявки с лендинга в Telegram.
5. **Deployments → ⋯ → Redeploy** (чтобы подхватить переменные).

### Шаг 4 (один раз). База данных Neon
1. <https://neon.tech> → **New Project** (бесплатный тариф) → скопируйте **Connection string**.
2. Вставьте её в `DATABASE_URL` в Vercel (шаг 3.4).
3. Таблицы создадутся автоматически при первом открытии сайта — ничего настраивать не нужно.

## Готово
Сайт по адресу `https://lidmarket.vercel.app` (Vercel может дать другое имя — видно в Dashboard → проект → Domains) доступен всем, с любого интернета.

**Обновления:** каждый `git push` в ветку `main` автоматически создаёт новый деплой Vercel через ~30 секунд.

## Важно
- Файл `.env` **никогда не загружайте в GitHub** — он уже в `.gitignore`, а в этой папке его нет. Переменные задаются только в Vercel.
- Лимиты бесплатных тарифов достаточны: GitHub (публичный репозиторий), Vercel Hobby (100 ГБ трафика/мес), Neon free (0,5 ГБ БД).
 

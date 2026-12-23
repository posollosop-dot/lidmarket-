// Vercel serverless function: POST /api/lead
// Saves the lead to Neon Postgres (if DATABASE_URL is set) and forwards it to Telegram.
// Env vars (Vercel -> Settings -> Environment Variables):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, DATABASE_URL, LEAD_API_KEY
import { neon } from "@neondatabase/serverless";
import formidable from "formidable";
import { readFile } from "node:fs/promises";

export const config = { api: { bodyParser: false } };

const MAX_FILE = 10 * 1024 * 1024;
const hits = new Map(); // ip -> timestamps (best-effort, per instance)

function clean(v, limit) {
  return String(v || "").replace(/\s+/g, " ").trim().slice(0, limit);
}
function esc(v) {
  return clean(v, 500)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(payload));
}
function first(v) {
  return Array.isArray(v) ? v[0] || "" : v || "";
}
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 600000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 5;
}

let tableReady = null;
async function saveToNeon(lead) {
  if (!process.env.DATABASE_URL) return false;
  const sql = neon(process.env.DATABASE_URL);
  if (!tableReady) {
    tableReady = (async () => {
      await sql`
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
          utm_source TEXT NOT NULL DEFAULT '',
          utm_medium TEXT NOT NULL DEFAULT '',
          utm_campaign TEXT NOT NULL DEFAULT '',
          utm_content TEXT NOT NULL DEFAULT '',
          utm_term TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_source TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_medium TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_campaign TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_content TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_term TEXT NOT NULL DEFAULT ''`;
    })();
  }
  await tableReady;
  await sql`
    INSERT INTO leads (number, name, contact, company, sphere, need, description, file_name, file_size,
      utm_source, utm_medium, utm_campaign, utm_content, utm_term)
    VALUES (${lead.number}, ${lead.name}, ${lead.contact}, ${lead.company}, ${lead.sphere},
            ${lead.need}, ${lead.description}, ${lead.fileName}, ${lead.fileSize},
            ${lead.utmSource}, ${lead.utmMedium}, ${lead.utmCampaign}, ${lead.utmContent}, ${lead.utmTerm})`;
  return true;
}

async function sendTelegramMessage(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, parse_mode: "HTML" }),
  });
  if (!resp.ok) {
    const detail = (await resp.text()).replace(token, "[bot token]").slice(0, 300);
    throw new Error(`Telegram sendMessage HTTP ${resp.status}: ${detail}`);
  }
}

async function sendTelegramDocument(buffer, filename, mime, caption) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const fd = new FormData();
  fd.append("chat_id", process.env.TELEGRAM_CHAT_ID);
  fd.append("caption", caption);
  fd.append("document", new Blob([buffer], { type: mime || "application/octet-stream" }), filename);
  const resp = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: "POST", body: fd });
  if (!resp.ok) {
    const detail = (await resp.text()).replace(token, "[bot token]").slice(0, 300);
    throw new Error(`Telegram sendDocument HTTP ${resp.status}: ${detail}`);
  }
}

// Forwards the lead to the external lead bot (leadmarket.spru.run).
// Returns the bot's lead id, or "" if LEAD_API_KEY is not configured / bot rejected it.
async function forwardLead(lead) {
  const key = process.env.LEAD_API_KEY;
  if (!key) return "";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch("https://leadmarket.spru.run/lead", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-lead-key": key },
      body: JSON.stringify({
        name: lead.name,
        contact: lead.contact,
        need: lead.need,
        description: lead.description,
        source: lead.utmSource || "site",
      }),
      signal: ctrl.signal,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(`Lead bot HTTP ${resp.status}`);
    return data && data.id != null ? String(data.id) : "";
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { ok: false, error: "Метод не поддерживается." });

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "unknown";
  if (rateLimited(ip)) return send(res, 429, { ok: false, error: "Слишком много заявок. Попробуйте позже." });

  let fields, files;
  try {
    const form = formidable({ maxFiles: 1, maxFileSize: MAX_FILE, multiples: false });
    [fields, files] = await form.parse(req);
  } catch (e) {
    return send(res, 400, { ok: false, error: "Не удалось прочитать форму. Файл должен быть не больше 10 МБ." });
  }

  // Anti-spam honeypot: silently accept, save nothing.
  if (clean(first(fields.website_url), 10)) {
    return send(res, 200, { ok: true, number: `DBS-${Math.floor(1000 + Math.random() * 9000)}` });
  }

  const name = clean(first(fields.name), 100);
  const contact = clean(first(fields.contact), 120);
  const company = clean(first(fields.company), 150);
  const utmSource = clean(first(fields.utm_source), 120);
  const utmMedium = clean(first(fields.utm_medium), 120);
  const utmCampaign = clean(first(fields.utm_campaign), 120);
  const utmContent = clean(first(fields.utm_content), 120);
  const utmTerm = clean(first(fields.utm_term), 120);
  const sphere = clean(first(fields.sphere), 100);
  const need = clean(first(fields.need), 120);
  const description = String(first(fields.description) || "").trim().slice(0, 3000);
  const consent = ["on", "true", "1", "yes"].includes(String(first(fields.consent)).toLowerCase());

  const errors = {};
  if (name.length < 2) errors.name = "Укажите имя.";
  if (contact.length < 6) errors.contact = "Укажите телефон или Telegram.";
  if (description.length < 10) errors.description = "Опишите задачу чуть подробнее.";
  if (!consent) errors.consent = "Нужно согласие на обработку данных.";
  if (Object.keys(errors).length) {
    return send(res, 400, { ok: false, error: "Заполните обязательные поля.", errors });
  }

  const fileEntry = first(files.attachment) ? files.attachment[0] : null;
  let fileBuffer = null, fileName = "", fileSize = 0, fileMime = "";
  if (fileEntry) {
    try {
      fileBuffer = await readFile(fileEntry.filepath);
      fileName = (fileEntry.originalFilename || "attachment").split(/[\\/]/).pop();
      fileSize = fileBuffer.length;
      fileMime = fileEntry.mimetype || "";
    } catch {
      return send(res, 400, { ok: false, error: "Не удалось прочитать прикреплённый файл." });
    }
  }

  const number = `DBS-${Math.floor(1000 + Math.random() * 9000)}`;
  const lead = { number, name, contact, company, sphere, need, description, fileName, fileSize, utmSource, utmMedium, utmCampaign, utmContent, utmTerm };

  // 1) Neon (best-effort: the lead still goes to Telegram even if the DB hiccups)
  try {
    await saveToNeon(lead);
  } catch (e) {
    console.error("Neon save failed:", e.message);
    tableReady = null;
  }

  // 2) Lead bot — best-effort. If it accepts the lead, its id becomes the client-facing number.
  let botId = "";
  try {
    botId = await forwardLead(lead);
  } catch (e) {
    console.error("Lead bot forward failed:", e.message);
  }
  const clientNumber = botId || number;

  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) {
    if (process.env.DATABASE_URL || botId) return send(res, 200, { ok: true, number: clientNumber });
    return send(res, 503, { ok: false, error: "Форма ещё не настроена на сервере (нет переменных окружения)." });
  }

  // 2) Telegram
  const now = new Date().toLocaleString("ru-RU");
  const fileLine = fileBuffer
    ? `📎 <b>Файл:</b> ${esc(fileName)} (${Math.round(fileSize / 1024)} КБ) — прикреплён следующим сообщением`
    : "📎 <b>Файл:</b> не приложен";
  const text =
    `🆕 <b>Новая заявка ${esc(number)}</b>\n\n` +
    `👤 <b>Имя:</b> ${esc(name)}\n` +
    `📱 <b>Контакт:</b> ${esc(contact)}\n` +
    `🏢 <b>Компания:</b> ${esc(company) || "—"}\n` +
    `📣 <b>Метки:</b> src=${esc(utmSource) || "—"} · med=${esc(utmMedium) || "—"} · cam=${esc(utmCampaign) || "—"}${utmContent || utmTerm ? ` · cont=${esc(utmContent)} · term=${esc(utmTerm)}` : ""}\n` +
    `🧭 <b>Сфера:</b> ${esc(sphere) || "—"}\n` +
    `🛠 <b>Требуется:</b> ${esc(need) || "—"}\n` +
    `📝 <b>Задача:</b> ${esc(description)}\n` +
    `${fileLine}\n` +
    `🕐 <b>Время:</b> ${now}`;

  try {
    await sendTelegramMessage(text);
    if (fileBuffer) await sendTelegramDocument(fileBuffer, fileName, fileMime, `Файл к заявке ${number}`);
  } catch (e) {
    console.error("Telegram send failed:", e.message);
    if (botId) return send(res, 200, { ok: true, number: clientNumber });
    return send(res, 502, { ok: false, error: "Не удалось доставить заявку. Попробуйте ещё раз чуть позже." });
  }

  return send(res, 200, { ok: true, number: clientNumber });
}

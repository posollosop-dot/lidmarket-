// Shared server core for the LidMarket live demo:
// Neon database access, schema, seed data, password hashing, sessions, mail, Web Push.
import { neon } from "@neondatabase/serverless";
import crypto from "node:crypto";
import { promisify } from "node:util";
import webPush from "web-push";

const scrypt = promisify(crypto.scrypt);
export const SESSION_COOKIE = "dbs_session";
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

export function getSql() {
  if (!process.env.DATABASE_URL) return null;
  return neon(process.env.DATABASE_URL);
}
export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(payload));
}
export async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("body_too_large");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  return raw ? JSON.parse(raw) : {};
}
export function clean(v, limit) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, limit || 500);
}
export function esc(s) {
  return clean(s, 500).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const rateMap = new Map();
export function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const arr = (rateMap.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  rateMap.set(key, arr);
  return arr.length > max;
}
export function clientIp(req) {
  return (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "unknown";
}

/* ---------- passwords & tokens ---------- */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${derived.toString("hex")}`;
}
export async function verifyPassword(password, stored) {
  try {
    const [scheme, saltHex, hashHex] = String(stored || "").split(":");
    if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
    const derived = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
    const expected = Buffer.from(hashHex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch { return false; }
}
export function randomToken() { return crypto.randomBytes(32).toString("base64url"); }
export function tokenHash(token) { return crypto.createHash("sha256").update(String(token)).digest("hex"); }

/* ---------- signed sessions (httpOnly cookie) ---------- */
function sessionSecret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}
export function signSession(userId, workspaceId) {
  const payload = { uid: userId, wid: workspaceId, exp: Date.now() + SESSION_TTL_MS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}
export function verifySession(token) {
  try {
    const [body, sig] = String(token || "").split(".");
    if (!body || !sig) return null;
    const expected = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf-8"));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch { return null; }
}
export function setSessionCookie(res, userId, workspaceId) {
  const token = signSession(userId, workspaceId);
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${SESSION_TTL_MS / 1000}; SameSite=Lax; Secure`);
}
export function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax; Secure`);
}
export function sessionFromReq(req) {
  const raw = req.headers.cookie || "";
  const m = raw.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return m ? verifySession(decodeURIComponent(m[1])) : null;
}
/** Returns the DB user + workspace for the current session, or null. */
export async function getAuthUser(req) {
  const sql = getSql();
  if (!sql) return null;
  const payload = sessionFromReq(req);
  if (!payload) return null;
  await ensureSchema(sql);
  const [user] = await sql`SELECT * FROM users WHERE id = ${payload.uid}`;
  if (!user) return null;
  const [ws] = await sql`SELECT * FROM workspaces WHERE owner_user_id = ${user.id}`;
  if (!ws || String(ws.id) !== String(payload.wid)) return null;
  return { user, workspace: ws };
}

/* ---------- schema ---------- */
let schemaPromise = null;
export function ensureSchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS users (
        id BIGSERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
        email_verified BOOLEAN NOT NULL DEFAULT false, verification_token_hash TEXT, verification_expires TIMESTAMPTZ,
        reset_token_hash TEXT, reset_expires TIMESTAMPTZ, demo_role TEXT NOT NULL DEFAULT 'owner',
        notif_prefs TEXT NOT NULL DEFAULT '{}', is_guest BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT false`;
      await sql`CREATE TABLE IF NOT EXISTS workspaces (
        id BIGSERIAL PRIMARY KEY, owner_user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'LidMarket Demo', description TEXT NOT NULL DEFAULT '',
        last_reset_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS teachers (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL, specialty TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#7C6CFF')`;
      await sql`CREATE TABLE IF NOT EXISTS students (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#38BDF8')`;
      await sql`CREATE TABLE IF NOT EXISTS demo_profiles (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        role TEXT NOT NULL, name TEXT NOT NULL,
        teacher_id BIGINT REFERENCES teachers(id) ON DELETE SET NULL,
        student_id BIGINT REFERENCES students(id) ON DELETE SET NULL,
        color TEXT NOT NULL DEFAULT '#7C6CFF')`;
      await sql`CREATE TABLE IF NOT EXISTS subscriptions (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        plan TEXT NOT NULL DEFAULT '', total_lessons INT NOT NULL DEFAULT 0, remaining_lessons INT NOT NULL DEFAULT 0,
        price INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS lessons (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        title TEXT NOT NULL, teacher_id BIGINT REFERENCES teachers(id) ON DELETE SET NULL,
        student_id BIGINT REFERENCES students(id) ON DELETE SET NULL, group_name TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL DEFAULT 'individual', starts_at TIMESTAMPTZ NOT NULL,
        duration_min INT NOT NULL DEFAULT 60, status TEXT NOT NULL DEFAULT 'scheduled',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS lesson_participants (
        lesson_id BIGINT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        workspace_id BIGINT NOT NULL, PRIMARY KEY (lesson_id, student_id))`;
      await sql`CREATE TABLE IF NOT EXISTS payments (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        student_id BIGINT REFERENCES students(id) ON DELETE SET NULL, amount INT NOT NULL,
        method TEXT NOT NULL DEFAULT 'Карта', lessons_added INT NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'demo_paid', note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS attendance (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        lesson_id BIGINT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        status TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (lesson_id, student_id))`;
      await sql`CREATE TABLE IF NOT EXISTS notifications (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        recipient_profile_id BIGINT REFERENCES demo_profiles(id) ON DELETE CASCADE,
        type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
        is_read BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS push_subscriptions (
        id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
        user_agent TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS demo_events (
        id BIGSERIAL PRIMARY KEY, user_id BIGINT, workspace_id BIGINT,
        event TEXT NOT NULL, section TEXT NOT NULL DEFAULT '', meta TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS idx_lessons_ws_start ON lessons(workspace_id, starts_at)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_notif_ws_recipient ON notifications(workspace_id, recipient_profile_id, created_at DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_payments_ws_created ON payments(workspace_id, created_at DESC)`;
    })().catch((e) => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

/* ---------- seed demo organization ---------- */
function dayISO(offsetDays, hour, min) {
  const t = new Date();
  t.setDate(t.getDate() + offsetDays);
  t.setHours(hour || 17, min || 0, 0, 0);
  return t.toISOString();
}
export async function seedWorkspace(sql, workspaceId) {
  const teacherDefs = [
    { name: "Анна Волкова", specialty: "Фортепиано · старший преподаватель", color: "#7C6CFF" },
    { name: "Дмитрий Орлов", specialty: "Фортепиано · джазовая импровизация", color: "#38BDF8" },
    { name: "Мария Лебедева", specialty: "Фортепиано · начинающие ученики", color: "#F472B6" },
  ];
  const teachers = [];
  for (const t of teacherDefs) {
    const [row] = await sql`INSERT INTO teachers (workspace_id, name, specialty, color) VALUES (${workspaceId}, ${t.name}, ${t.specialty}, ${t.color}) RETURNING id`;
    teachers.push({ ...t, id: row.id });
  }
  const studentDefs = [
    { name: "Алиса Смирнова", contact: "+7 (900) 111-24-80", color: "#F472B6" },
    { name: "Тимофей Козлов", contact: "+7 (900) 222-41-37", color: "#38BDF8" },
    { name: "София Никитина", contact: "+7 (900) 333-90-12", color: "#34D399" },
    { name: "Марк Шевченко", contact: "+7 (900) 444-58-66", color: "#FBBF24" },
    { name: "Ева Морозова", contact: "+7 (900) 555-17-03", color: "#A78BFA" },
    { name: "Артём Лебедев", contact: "+7 (900) 666-73-29", color: "#FB7185" },
  ];
  const students = [];
  for (const s of studentDefs) {
    const [row] = await sql`INSERT INTO students (workspace_id, name, contact, color) VALUES (${workspaceId}, ${s.name}, ${s.contact}, ${s.color}) RETURNING id`;
    students.push({ ...s, id: row.id });
  }
  // demo profiles (the people you can "view the system as")
  const profiles = {};
  const addProfile = async (key, role, name, color, teacherId, studentId) => {
    const [row] = await sql`INSERT INTO demo_profiles (workspace_id, role, name, color, teacher_id, student_id)
      VALUES (${workspaceId}, ${role}, ${name}, ${color}, ${teacherId || null}, ${studentId || null}) RETURNING id`;
    profiles[key] = row.id;
  };
  await addProfile("owner", "owner", "Руководитель студии", "#7C6CFF", null, null);
  await addProfile("admin", "admin", "Администратор", "#5B8CFF", null, null);
  teachers.forEach((t, i) => { /* filled below sequentially */ });
  for (let i = 0; i < teachers.length; i++) await addProfile("teacher" + i, "teacher", teachers[i].name, teachers[i].color, teachers[i].id, null);
  for (let i = 0; i < students.length; i++) await addProfile("student" + i, "student", students[i].name, students[i].color, null, students[i].id);

  const subDefs = [
    { student: 0, plan: "Индивидуальный · 8 занятий", total: 8, remaining: 5, price: 11800 },
    { student: 1, plan: "Индивидуальный · 8 занятий", total: 8, remaining: 3, price: 11800 },
    { student: 2, plan: "Индивидуальный · 8 занятий", total: 8, remaining: 7, price: 11800 },
    { student: 3, plan: "Индивидуальный · 4 занятия", total: 4, remaining: 2, price: 6400 },
    { student: 4, plan: "Группа · 8 занятий", total: 8, remaining: 6, price: 8900 },
    { student: 5, plan: "Группа · 8 занятий", total: 8, remaining: 4, price: 8900 },
  ];
  for (const s of subDefs) {
    await sql`INSERT INTO subscriptions (workspace_id, student_id, plan, total_lessons, remaining_lessons, price, expires_at)
      VALUES (${workspaceId}, ${students[s.student].id}, ${s.plan}, ${s.total}, ${s.remaining}, ${s.price}, ${dayISO(45, 0, 0)})`;
  }
  const lessonDefs = [
    { day: -9, h: 17, teacher: 2, students: [4, 5, 2], title: "Групповое занятие", group: "Группа · Юные пианисты", status: "done" },
    { day: -5, h: 16, teacher: 2, students: [2], title: "Индивидуальное занятие", status: "done" },
    { day: -5, h: 17, teacher: 0, students: [3], title: "Индивидуальное занятие", status: "done", absentStudent: 3 },
    { day: -2, h: 17, teacher: 0, students: [0], title: "Индивидуальное занятие", status: "done" },
    { day: -2, h: 18, teacher: 1, students: [1], title: "Индивидуальное занятие", status: "done" },
    { day: 0, h: 17, teacher: 0, students: [0], title: "Индивидуальное занятие", status: "scheduled" },
    { day: 0, h: 18, m: 30, teacher: 1, students: [1], title: "Индивидуальное занятие", status: "scheduled" },
    { day: 1, h: 16, teacher: 1, students: [0], title: "Индивидуальное занятие", status: "scheduled" },
    { day: 1, h: 17, teacher: 2, students: [4, 5], title: "Групповое занятие", group: "Группа · Юные пианисты", status: "scheduled" },
    { day: 2, h: 17, teacher: 0, students: [2], title: "Индивидуальное занятие", status: "scheduled" },
    { day: 3, h: 18, teacher: 2, students: [3], title: "Индивидуальное занятие", status: "scheduled" },
    { day: 4, h: 16, m: 30, teacher: 0, students: [0], title: "Индивидуальное занятие", status: "scheduled" },
  ];
  for (const l of lessonDefs) {
    const teacher = teachers[l.teacher];
    const single = l.students.length === 1 ? students[l.students[0]].id : null;
    const [lesson] = await sql`INSERT INTO lessons (workspace_id, title, teacher_id, student_id, group_name, type, starts_at, duration_min, status)
      VALUES (${workspaceId}, ${l.title}, ${teacher.id}, ${single}, ${l.group || ""}, ${l.students.length > 1 ? "group" : "individual"},
      ${dayISO(l.day, l.h, l.m || 0)}, 60, ${l.status}) RETURNING id`;
    for (const si of l.students) {
      await sql`INSERT INTO lesson_participants (lesson_id, student_id, workspace_id) VALUES (${lesson.id}, ${students[si].id}, ${workspaceId})`;
      if (l.status === "done") {
        const st = l.absentStudent === si ? "absent" : "present";
        await sql`INSERT INTO attendance (workspace_id, lesson_id, student_id, status, comment)
          VALUES (${workspaceId}, ${lesson.id}, ${students[si].id}, ${st}, ${st === "present" ? "Отлично поработали" : "Не пришёл · перенесём встречу"})`;
      }
    }
  }
  const paymentDefs = [
    { student: 1, amount: 11800, method: "Карта", lessons: 8, daysAgo: 15, note: "Абонемент · 8 занятий" },
    { student: 0, amount: 11800, method: "Карта", lessons: 8, daysAgo: 12, note: "Абонемент · 8 занятий" },
    { student: 2, amount: 11800, method: "СБП", lessons: 8, daysAgo: 9, note: "Абонемент · 8 занятий" },
    { student: 4, amount: 8900, method: "СБП", lessons: 8, daysAgo: 6, note: "Групповой абонемент" },
    { student: 3, amount: 6400, method: "Наличные", lessons: 4, daysAgo: 20, note: "Абонемент · 4 занятия" },
  ];
  for (const p of paymentDefs) {
    const t = new Date(); t.setDate(t.getDate() - p.daysAgo); t.setHours(12, 30, 0, 0);
    await sql`INSERT INTO payments (workspace_id, student_id, amount, method, lessons_added, status, note, created_at)
      VALUES (${workspaceId}, ${students[p.student].id}, ${p.amount}, ${p.method}, ${p.lessons}, 'demo_paid', ${p.note}, ${t.toISOString()})`;
  }
  const notifs = [
    { to: "owner", type: "system_welcome", title: "Добро пожаловать в LidMarket", body: "Этонстрационное пространство: тестовые ученики, занятия и платежи уже загружены. Выполняйте действия — всё связано.", read: false },
    { to: "owner", type: "payment_received", title: "Оплата абонемента", body: "Ева Морозова · 8 900 ₽ (платёж)", read: false },
    { to: "admin", type: "lesson_created", title: "Занятие сегодня в 17:00", body: "Алиса Смирнова · преподаватель Анна Волкова", read: false },
    { to: "teacher0", type: "lesson_created", title: "Новое занятие в вашем расписании", body: "Сегодня, 17:00 · Алиса Смирнова", read: false },
    { to: "student0", type: "lesson_created", title: "Новое занятие", body: "Сегодня в 17:00 · преподаватель Анна Волкова", read: false },
    { to: "student0", type: "attendance_marked", title: "Посещение отмечено", body: "Занятие зачтено. Осталось 5 занятий по абонементу.", read: true },
  ];
  for (const n of notifs) {
    await sql`INSERT INTO notifications (workspace_id, recipient_profile_id, type, title, body, is_read)
      VALUES (${workspaceId}, ${profiles[n.to]}, ${n.type}, ${n.title}, ${n.body}, ${n.read})`;
  }
  await sql`UPDATE workspaces SET name = 'LidMarket Demo', description = ${" система для управления учебным бизнесом: преподаватели, ученики, расписание, абонементы и платежи."} WHERE id = ${workspaceId}`;
  return profiles;
}

export async function clearWorkspaceData(sql, workspaceId) {
  await sql`DELETE FROM notifications WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM attendance WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM lesson_participants WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM payments WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM subscriptions WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM lessons WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM demo_profiles WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM students WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM teachers WHERE workspace_id = ${workspaceId}`;
}

/* ---------- profile helpers ---------- */
export async function getProfileForRole(sql, workspaceId, role) {
  if (role === "teacher") {
    const [p] = await sql`SELECT * FROM demo_profiles WHERE workspace_id = ${workspaceId} AND role = 'teacher' ORDER BY id ASC LIMIT 1`;
    return p || null;
  }
  if (role === "student") {
    const [p] = await sql`SELECT * FROM demo_profiles WHERE workspace_id = ${workspaceId} AND role = 'student' ORDER BY id ASC LIMIT 1`;
    return p || null;
  }
  const [p] = await sql`SELECT * FROM demo_profiles WHERE workspace_id = ${workspaceId} AND role = ${role} ORDER BY id ASC LIMIT 1`;
  return p || null;
}
export async function profileByStudent(sql, workspaceId, studentId) {
  const [p] = await sql`SELECT * FROM demo_profiles WHERE workspace_id = ${workspaceId} AND student_id = ${studentId} LIMIT 1`;
  return p || null;
}
export async function profileByTeacher(sql, workspaceId, teacherId) {
  const [p] = await sql`SELECT * FROM demo_profiles WHERE workspace_id = ${workspaceId} AND teacher_id = ${teacherId} LIMIT 1`;
  return p || null;
}
export function parsePrefs(user) {
  try { return JSON.parse(user.notif_prefs || "{}"); } catch { return {}; }
}
export async function track(sql, userId, workspaceId, event, section, meta) {
  try {
    await sql`INSERT INTO demo_events (user_id, workspace_id, event, section, meta)
      VALUES (${userId || null}, ${workspaceId || null}, ${event}, ${section || ""}, ${meta ? JSON.stringify(meta).slice(0, 500) : ""})`;
  } catch { /* analytics must never break UX */ }
}

/* ---------- mail (Resend API if key set, else SMTP via nodemailer) ---------- */
export function isMailConfigured() {
  return Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST);
}
export async function sendMail({ to, subject, html, text }) {
  try {
    if (process.env.RESEND_API_KEY) {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: process.env.MAIL_FROM || "LidMarket Demo <onboarding@resend.dev>", to: [to], subject, html, text }),
      });
      return resp.ok;
    }
    if (process.env.SMTP_HOST) {
      const nodemailer = (await import("nodemailer")).default;
      const port = parseInt(process.env.SMTP_PORT || "587", 10);
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST, port, secure: port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
      });
      await transport.sendMail({ from: process.env.MAIL_FROM || "LidMarket Demo <demo@lidmarket.local>", to, subject, html, text });
      return true;
    }
  } catch (e) {
    console.error("sendMail failed:", e.message);
  }
  return false;
}

/* ---------- Web Push ---------- */
export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}
function vapidReady() {
  if (!pushConfigured()) return false;
  try {
    webPush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:demo@lidmarket.local", process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    return true;
  } catch (e) {
    console.error("VAPID keys invalid:", e.message);
    return false;
  }
}
export async function sendPushToUser(sql, userId, title, body) {
  if (!vapidReady()) return 0;
  let sent = 0;
  try {
    const subs = await sql`SELECT * FROM push_subscriptions WHERE user_id = ${userId}`;
    for (const s of subs) {
      try {
        await webPush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title, body, url: "/resto.html", icon: "/favicon.svg", badge: "/favicon.svg" }),
          { TTL: 86400 }
        );
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await sql`DELETE FROM push_subscriptions WHERE id = ${s.id}`;
        }
      }
    }
  } catch { /* push is best-effort */ }
  return sent;
}
/** Insert an in-app notification + (prefs permitting) a Web Push to the demo account owner's devices. */
export async function notify(sql, { workspaceId, ownerUserId, recipientProfileId, actorProfileId, type, title, body }) {
  if (!recipientProfileId || String(recipientProfileId) === String(actorProfileId || "")) return;
  await sql`INSERT INTO notifications (workspace_id, recipient_profile_id, type, title, body)
    VALUES (${workspaceId}, ${recipientProfileId}, ${type}, ${title}, ${body})`;
  const [u] = await sql`SELECT notif_prefs FROM users WHERE id = ${ownerUserId}`;
  const prefs = parsePrefs(u || {});
  const key = type.startsWith("payment") ? "payment" : type.startsWith("attendance") ? "attendance" : type.startsWith("lesson") ? "lesson" : "system";
  if (prefs[key] === false) return;
  await sendPushToUser(sql, ownerUserId, title, body);
}

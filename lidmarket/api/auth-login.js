import {
  getSql, ensureSchema, sendJson, readJson, clean, clientIp, rateLimited,
  verifyPassword, setSessionCookie, isMailConfigured, seedWorkspace, track,
} from "../lib/_db.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
  const email = clean(body.email, 254).toLowerCase();
  const password = String(body.password || "");
  if (rateLimited("login:" + clientIp(req) + ":" + email, 8, 900000)) {
    return sendJson(res, 429, { ok: false, error: "Слишком много попыток входа. Попробуйте позже." });
  }
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureSchema(sql);
    const [user] = await sql`SELECT * FROM users WHERE email = ${email}`;
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return sendJson(res, 401, { ok: false, error: "Неверный email или пароль." });
    }
    if (!user.email_verified && isMailConfigured()) {
      return sendJson(res, 403, { ok: false, error: "Сначала подтвердите email — проверьте входящие (письмо со ссылкой)." });
    }
    let [ws] = await sql`SELECT * FROM workspaces WHERE owner_user_id = ${user.id}`;
    if (!ws) {
      [ws] = await sql`INSERT INTO workspaces (owner_user_id) VALUES (${user.id}) RETURNING id`;
      await seedWorkspace(sql, ws.id);
    }
    await track(sql, user.id, ws.id, "login", "", {});
    setSessionCookie(res, user.id, ws.id);
    return sendJson(res, 200, { ok: true, email: user.email, demoRole: user.demo_role, isGuest: Boolean(user.is_guest) });
  } catch (e) {
    console.error("login failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Не удалось войти. Попробуйте позже." });
  }
}

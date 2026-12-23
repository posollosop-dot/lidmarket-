import { getSql, ensureSchema, sendJson, readJson, tokenHash, hashPassword, track } from "../lib/_db.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
  const password = String(body.password || "");
  if (password.length < 8 || password.length > 200) return sendJson(res, 400, { ok: false, error: "Пароль должен быть от 8 символов." });
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureSchema(sql);
    const hash = tokenHash(String(body.token || ""));
    const [user] = await sql`SELECT * FROM users WHERE reset_token_hash = ${hash}`;
    if (!user || !user.reset_expires || new Date(user.reset_expires) < new Date()) {
      return sendJson(res, 400, { ok: false, error: "Ссылка сброса недействительна или истекла." });
    }
    const newHash = await hashPassword(password);
    await sql`UPDATE users SET password_hash = ${newHash}, reset_token_hash = NULL, reset_expires = NULL WHERE id = ${user.id}`;
    const [ws] = await sql`SELECT id FROM workspaces WHERE owner_user_id = ${user.id}`;
    await track(sql, user.id, ws ? ws.id : null, "password_reset", "", {});
    return sendJson(res, 200, { ok: true, message: "Пароль изменён. Войдите с новым паролем." });
  } catch (e) {
    console.error("reset failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Ошибка сервера." });
  }
}

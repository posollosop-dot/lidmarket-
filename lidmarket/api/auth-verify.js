import { getSql, ensureSchema, sendJson, readJson, tokenHash, track } from "../lib/_db.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureSchema(sql);
    const hash = tokenHash(String(body.token || ""));
    const [user] = await sql`SELECT * FROM users WHERE verification_token_hash = ${hash}`;
    if (!user || !user.verification_expires || new Date(user.verification_expires) < new Date()) {
      return sendJson(res, 400, { ok: false, error: "Ссылка недействительна или истекла. Войдите и зарегистрируйтесь заново или запросите восстановление доступом." });
    }
    await sql`UPDATE users SET email_verified = true, verification_token_hash = NULL, verification_expires = NULL WHERE id = ${user.id}`;
    const [ws] = await sql`SELECT id FROM workspaces WHERE owner_user_id = ${user.id}`;
    await track(sql, user.id, ws ? ws.id : null, "email_verified", "", {});
    return sendJson(res, 200, { ok: true, message: "Email подтверждён. Теперь можно войти." });
  } catch (e) {
    console.error("verify failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Ошибка сервера." });
  }
}

// One-click guest entry into the LidMarket demo:
// creates an anonymous isolated demo workspace + session, no email/password needed.
import crypto from "node:crypto";
import {
  getSql, ensureSchema, sendJson, clientIp, rateLimited,
  hashPassword, randomToken, tokenHash, setSessionCookie, seedWorkspace, track,
} from "../lib/_db.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  if (rateLimited("guest:" + clientIp(req), 10, 600000)) {
    return sendJson(res, 429, { ok: false, error: "Слишком много попыток открыть. Попробуйте чуть позже." });
  }
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureSchema(sql);
    if (new URL(req.url || "", "http://x").searchParams.get("warm")) { await sql`SELECT 1`; return sendJson(res, 200, { ok: true, warm: true }); }
    const passwordHash = "guest:" + tokenHash(randomToken());
    let user = null;
    for (let attempt = 0; attempt < 3 && !user; attempt++) {
      const email = `guest-${crypto.randomBytes(8).toString("hex")}@demo.lidmarket.local`;
      try {
        [user] = await sql`INSERT INTO users (email, password_hash, email_verified, is_guest)
          VALUES (${email}, ${passwordHash}, true, true) RETURNING id`;
      } catch (e) {
        if (attempt === 2) throw e; // email collision is astronomically unlikely; retry just in case
      }
    }
    const [ws] = await sql`INSERT INTO workspaces (owner_user_id) VALUES (${user.id}) RETURNING id`;
    await seedWorkspace(sql, ws.id);
    await track(sql, user.id, ws.id, "guest_entered", "", {});
    setSessionCookie(res, user.id, ws.id);
    return sendJson(res, 200, { ok: true, isGuest: true, message: "Гостевой доступ открыт: вы вошли без регистрации." });
  } catch (e) {
    console.error("guest entry failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Не удалось открыть. Попробуйте позже." });
  }
}

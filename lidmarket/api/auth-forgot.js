import {
  getSql, ensureSchema, sendJson, readJson, clean, clientIp, rateLimited,
  randomToken, tokenHash, isMailConfigured, sendMail,
} from "../lib/_db.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  if (rateLimited("forgot:" + clientIp(req), 5, 900000)) return sendJson(res, 429, { ok: false, error: "Слишком много запросов. Попробуйте позже." });
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
  const email = clean(body.email, 254).toLowerCase();
  const generic = { ok: true, message: "Если аккаунт с таким email существует, мы отправили ссылку для сброса пароля." };
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureSchema(sql);
    const [user] = await sql`SELECT * FROM users WHERE email = ${email}`;
    if (user) {
      const token = randomToken();
      const expires = new Date(Date.now() + 3600 * 1000).toISOString();
      await sql`UPDATE users SET reset_token_hash = ${tokenHash(token)}, reset_expires = ${expires} WHERE id = ${user.id}`;
      if (isMailConfigured()) {
        const proto = req.headers["x-forwarded-proto"] || "https";
        const host = req.headers["x-forwarded-host"] || req.headers.host || "";
        const link = `${proto}://${host}/resto.html?mode=reset&token=${token}`;
        await sendMail({
          to: email,
          subject: "Сброс пароля — LidMarket",
          text: `Вы запросили сброс пароля для системы LidMarket.\n${link}\nСсылка действует 1 час. Если вы не запрашивали сброс — проигнорируйте письмо.`,
          html: `<p>Вы запросили сброс пароля для работы <b>LidMarket</b>.</p><p><a href="${link}">Задать новый пароль</a></p><p>Ссылка действует 1 час. Если вы не запрашивали сброс — проигнорируйте письмо.</p>`,
        });
      }
    }
    return sendJson(res, 200, generic);
  } catch (e) {
    console.error("forgot failed:", e.message);
    return sendJson(res, 200, generic);
  }
}

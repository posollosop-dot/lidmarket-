import {
  getSql, ensureSchema, sendJson, readJson, clean, clientIp, rateLimited,
  hashPassword, randomToken, tokenHash, setSessionCookie, isMailConfigured, sendMail, seedWorkspace, track, esc,
} from "../lib/_db.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  if (rateLimited("reg:" + clientIp(req), 5, 600000)) return sendJson(res, 429, { ok: false, error: "Слишком много попыток. Попробуйте позже." });
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
  if (clean(body.website_url, 10)) return sendJson(res, 200, { ok: true }); // honeypot
  const email = clean(body.email, 254).toLowerCase();
  const password = String(body.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { ok: false, error: "Укажите корректный email." });
  if (password.length < 8 || password.length > 200) return sendJson(res, 400, { ok: false, error: "Пароль должен быть от 8 символов." });

  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureSchema(sql);
    const [existing] = await sql`SELECT id FROM users WHERE email = ${email}`;
    if (existing) return sendJson(res, 409, { ok: false, error: "Аккаунт с таким email уже существует. Войдите." });
    const mailConfigured = isMailConfigured();
    const passwordHash = await hashPassword(password);
    let verificationHash = null, verificationExpires = null, token = null;
    if (mailConfigured) {
      token = randomToken();
      verificationHash = tokenHash(token);
      verificationExpires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    }
    const [user] = await sql`INSERT INTO users (email, password_hash, email_verified, verification_token_hash, verification_expires)
      VALUES (${email}, ${passwordHash}, ${!mailConfigured}, ${verificationHash}, ${verificationExpires}) RETURNING id`;
    const [ws] = await sql`INSERT INTO workspaces (owner_user_id) VALUES (${user.id}) RETURNING id`;
    await seedWorkspace(sql, ws.id);
    if (token) {
      const proto = req.headers["x-forwarded-proto"] || "https";
      const host = req.headers["x-forwarded-host"] || req.headers.host || "";
      const link = `${proto}://${host}/resto.html?mode=verify&token=${token}`;
      await sendMail({
        to: email,
        subject: "Подтвердите email — LidMarket",
        text: `Здравствуйте! Подтвердите адрес электронной почты, чтобы войти внстрацию LidMarket:\n${link}\nСсылка действует 24 часа. Если вы не регистрировались — просто проигнорируйте это письмо.`,
        html: `<p>Здравствуйте!</p><p>Подтвердите адрес электронной почты, чтобы войти внстрацию <b>LidMarket</b>:</p><p><a href="${link}">Подтвердить email</a></p><p>Ссылка действует 24 часа. Если вы не регистрировались — просто проигнорируйте это письмо.</p>`,
      });
    }
    await track(sql, user.id, ws.id, "registered", "", {});
    setSessionCookie(res, user.id, ws.id);
    return sendJson(res, 200, {
      ok: true, mailConfigured, emailVerified: !mailConfigured,
      message: mailConfigured ? "Мы отправили письмо для подтверждения на вашу почту." : "Аккаунт создан. Внстрации отправка писем не настроена (SMTP), поэтому вход разрешён без подтверждения.",
    });
  } catch (e) {
    console.error("register failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Не удалось создать аккаунт. Попробуйте позже." });
  }
}

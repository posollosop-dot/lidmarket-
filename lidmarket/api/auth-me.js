import { getSql, sendJson, getAuthUser, getProfileForRole, isMailConfigured } from "../lib/_db.js";
export default async function handler(req, res) {
  if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    const auth = await getAuthUser(req);
    if (!auth) return sendJson(res, 401, { ok: false, error: "Вы не вошли." });
    const profile = await getProfileForRole(sql, auth.workspace.id, auth.user.demo_role);
    return sendJson(res, 200, {
      ok: true,
      user: { email: auth.user.email, demoRole: auth.user.demo_role, emailVerified: auth.user.email_verified, isGuest: Boolean(auth.user.is_guest), mailConfigured: isMailConfigured() },
      workspace: { id: auth.workspace.id, name: auth.workspace.name },
      profile: profile ? { id: profile.id, role: profile.role, name: profile.name, color: profile.color } : null,
    });
  } catch (e) {
    console.error("me failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Ошибка сервера." });
  }
}

import { sendJson, clearSessionCookie } from "../lib/_db.js";
export default function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  clearSessionCookie(res);
  return sendJson(res, 200, { ok: true });
}

// CONTROL SPACE demo state: one JSON document per workspace (the whole
// custom-built space: blocks, notices+receipts, tasks, forms, channels,
// employees, automations). The client mutates its local copy and syncs the
// document here; on load the server copy wins when present.
import {
  getSql, sendJson, readJson, getAuthUser,
} from "../lib/_db.js";

let ensured = null;
function ensureTable(sql) {
  if (!ensured) {
    ensured = sql`CREATE TABLE IF NOT EXISTS control_state (
      workspace_id BIGINT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  }
  return ensured;
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    await ensureTable(sql);
    if (new URL(req.url, "http://x").searchParams.get("warm")) { await sql`SELECT 1`; return sendJson(res, 200, { ok: true, warm: true }); }
    const auth = await getAuthUser(req);
    if (!auth) return sendJson(res, 401, { ok: false, error: "Вы не вошли." });
    const wid = auth.workspace.id;
    if (req.method === "GET") {
      const [row] = await sql`SELECT state, updated_at FROM control_state WHERE workspace_id = ${wid}`;
      return sendJson(res, 200, { ok: true, state: row ? row.state : null, updatedAt: row ? row.updated_at : null });
    }
    const body = await readJson(req);
    const state = body && body.state;
    if (!state || typeof state !== "object" || !Array.isArray(state.employees)) {
      return sendJson(res, 400, { ok: false, error: "Некорректное состояние пространства." });
    }
    if (JSON.stringify(state).length > 900000) return sendJson(res, 413, { ok: false, error: "Слишком большие данные пространства." });
    await sql`INSERT INTO control_state (workspace_id, state) VALUES (${wid}, ${state})
      ON CONFLICT (workspace_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`;
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    console.error("control-state failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Не удалось сохранить пространство. Попробуйте позже." });
  }
}

// FASTENER PRO single-function router (Vercel Hobby allows 12 functions):
// GET  /api/fst?mode=state   -> demo state for the current role
// POST /api/fst?mode=action  -> {action, ...} business operations
// GET|POST /api/fst?mode=control-state -> CONTROL SPACE state document
import { getSql, sendJson, readJson, getAuthUser } from "../lib/_db.js";
import { ensureFastener, getStaffForRoleF, FST_ROLES } from "../lib/_fastener.js";
import { buildFastenerState, handleFastenerAction } from "../lib/_fastener_ops.js";
import { ensureAuto, getStaffForRoleA, AUTO_ROLES } from "../lib/_auto.js";
import { buildAutoState, handleAutoAction } from "../lib/_auto_ops.js";
import { ensureBeauty, getStaffForRoleB, BEAUTY_ROLES } from "../lib/_beauty.js";
import { buildBeautyState, handleBeautyAction } from "../lib/_beauty_ops.js";
import { ensurePhuket, PHUKET_ROLES } from "../lib/_phuket.js";
import { buildPhuketState, handlePhuketAction } from "../lib/_phuket_ops.js";
import { ensureGrain, GRAIN_ROLES } from "../lib/_grain.js";
import { buildGrainState, handleGrainAction } from "../lib/_grain_ops.js";
import { ensureAutoImp, AUTOIMP_ROLES } from "../lib/_autoimp.js";
import { buildAutoImpState, handleAutoImpAction } from "../lib/_autoimp_ops.js";

const PHUKET_ROLE_MAP = {
  sales: "booker", waiter: "booker", host: "booker", teacher: "manager",
  picker: "deliverer", cook: "deliverer", mechanic: "mechanic",
  purchaser: "admin", storekeeper: "admin",
  cashier: "accountant", student: "booker", client: "booker",
  master: "mechanic", warehouse: "admin",
};

const BEAUTY_ROLE_MAP = {
  sales: "admin", waiter: "admin", host: "admin", teacher: "admin",
  picker: "master", cook: "master", mechanic: "master",
  purchaser: "warehouse", storekeeper: "warehouse",
  student: "client",
};

const AUTO_ROLE_MAP = {
  owner: "owner", manager: "manager", admin: "admin", master: "master", mechanic: "mechanic",
  warehouse: "warehouse", client: "client", sales: "admin", waiter: "admin", cook: "mechanic",
  storekeeper: "warehouse", purchaser: "warehouse", picker: "mechanic", cashier: "admin",
  host: "admin", teacher: "admin", student: "client",
};

const AUTOIMP_ROLE_MAP = {
  owner: "owner", manager: "owner", admin: "owner", sales: "manager", waiter: "manager",
  host: "manager", teacher: "manager", master: "manager", purchaser: "buyer", picker: "buyer",
  warehouse: "buyer", cook: "logistics", mechanic: "logistics", storekeeper: "logistics",
  cashier: "accountant", student: "client", client: "client",
};

const GRAIN_ROLE_MAP = {
  owner: "owner", manager: "owner", admin: "owner", sales: "dispatcher", waiter: "dispatcher",
  host: "dispatcher", teacher: "dispatcher", purchaser: "dispatcher", warehouse: "dispatcher",
  cook: "driver", student: "driver", client: "driver", master: "driver",
  picker: "mechanic", storekeeper: "mechanic", cashier: "accountant",
};

const ROLE_MAP = {
  owner: "owner", manager: "owner", sales: "sales", waiter: "sales", host: "sales",
  warehouse: "warehouse", storekeeper: "warehouse", purchaser: "purchaser",
  cashier: "cashier", picker: "picker", cook: "picker", client: "client",
  admin: "owner", teacher: "sales", student: "client", mechanic: "picker", master: "warehouse",
};

let controlEnsured = null;
function ensureControlTable(sql) {
  if (!controlEnsured) {
    controlEnsured = sql`CREATE TABLE IF NOT EXISTS control_state (
      workspace_id BIGINT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  }
  return controlEnsured;
}

let clearpathEnsured = null;
function ensureClearpathTable(sql) {
  if (!clearpathEnsured) {
    clearpathEnsured = sql`CREATE TABLE IF NOT EXISTS clearpath_state (
      workspace_id BIGINT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  }
  return clearpathEnsured;
}

export default async function handler(req, res) {
  const url = new URL(req.url, "http://x");
  const mode = url.searchParams.get("mode") || "state";
  const isAuto = mode === "auto-state" || mode === "auto-action";
  const isBeauty = mode === "beauty-state" || mode === "beauty-action";
  const isPhuket = mode === "phuket-state" || mode === "phuket-action";
  const isGrain = mode === "grain-state" || mode === "grain-action";
  const isAutoImp = mode === "autoimp-state" || mode === "autoimp-action";
  const isControl = mode === "control-state";
  const isClearpath = mode === "clearpath-state";
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    if (mode === "warm" || (mode === "control-state" && url.searchParams.get("warm")) || (mode === "clearpath-state" && url.searchParams.get("warm"))) { await sql`SELECT 1`; return sendJson(res, 200, { ok: true, warm: true }); }
    const auth = await getAuthUser(req);
    if (!auth) return sendJson(res, 401, { ok: false, error: "Вы не вошли." });
    if (isControl) {
      await ensureControlTable(sql);
      const wid = auth.workspace.id;
      if (req.method === "GET" && mode === "control-state") {
        const [row] = await sql`SELECT state, updated_at FROM control_state WHERE workspace_id = ${wid}`;
        return sendJson(res, 200, { ok: true, state: row ? row.state : null, updatedAt: row ? row.updated_at : null });
      }
      if (req.method === "POST" && mode === "control-state") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const state = body && body.state;
        if (!state || typeof state !== "object" || !Array.isArray(state.employees)) return sendJson(res, 400, { ok: false, error: "Некорректное состояние пространства." });
        if (JSON.stringify(state).length > 900000) return sendJson(res, 413, { ok: false, error: "Слишком большие данные пространства." });
        await sql`INSERT INTO control_state (workspace_id, state) VALUES (${wid}, ${state})
          ON CONFLICT (workspace_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`;
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isClearpath) {
      await ensureClearpathTable(sql);
      const wid = auth.workspace.id;
      if (req.method === "GET" && mode === "clearpath-state") {
        const [row] = await sql`SELECT state, updated_at FROM clearpath_state WHERE workspace_id = ${wid}`;
        return sendJson(res, 200, { ok: true, state: row ? row.state : null, updatedAt: row ? row.updated_at : null });
      }
      if (req.method === "POST" && mode === "clearpath-state") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const state = body && body.state;
        if (!state || typeof state !== "object" || Array.isArray(state) || !state.user || typeof state.user !== "object") return sendJson(res, 400, { ok: false, error: "Некорректное состояние CLEARPATH." });
        if (JSON.stringify(state).length > 900000) return sendJson(res, 413, { ok: false, error: "Слишком большие данные маршрута." });
        await sql`INSERT INTO clearpath_state (workspace_id, state) VALUES (${wid}, ${state})
          ON CONFLICT (workspace_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`;
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isBeauty) {
      const bbiz = await ensureBeauty(sql, auth.workspace.id);
      const brole = BEAUTY_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (BEAUTY_ROLE_MAP[auth.user.demo_role] || "owner");
      const bprofile = await getStaffForRoleB(sql, bbiz.id, brole);
      if (req.method === "GET" && mode === "beauty-state") {
        return sendJson(res, 200, await buildBeautyState(sql, bbiz, brole, auth.user));
      }
      if (req.method === "POST" && mode === "beauty-action") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const result = await handleBeautyAction(sql, { biz: bbiz, role: brole, profile: bprofile, user: auth.user, workspaceId: auth.workspace.id, body });
        return sendJson(res, result.status, result.payload);
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isPhuket) {
      const pbiz = await ensurePhuket(sql, auth.workspace.id);
      const prole = PHUKET_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (PHUKET_ROLE_MAP[auth.user.demo_role] || "owner");
      if (req.method === "GET" && mode === "phuket-state") {
        return sendJson(res, 200, await buildPhuketState(sql, pbiz, prole, auth.user));
      }
      if (req.method === "POST" && mode === "phuket-action") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const result = await handlePhuketAction(sql, { biz: pbiz, role: prole, user: auth.user, workspaceId: auth.workspace.id, body });
        return sendJson(res, result.status, result.payload);
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isGrain) {
      const gbiz = await ensureGrain(sql, auth.workspace.id);
      const grole = GRAIN_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (GRAIN_ROLE_MAP[auth.user.demo_role] || "owner");
      if (req.method === "GET" && mode === "grain-state") {
        return sendJson(res, 200, await buildGrainState(sql, gbiz, grole, auth.user));
      }
      if (req.method === "POST" && mode === "grain-action") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const result = await handleGrainAction(sql, { biz: gbiz, role: grole, user: auth.user, workspaceId: auth.workspace.id, body });
        return sendJson(res, result.status, result.payload);
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isAutoImp) {
      const abiz = await ensureAutoImp(sql, auth.workspace.id);
      const arole = AUTOIMP_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (AUTOIMP_ROLE_MAP[auth.user.demo_role] || "owner");
      if (req.method === "GET" && mode === "autoimp-state") {
        return sendJson(res, 200, await buildAutoImpState(sql, abiz, arole, auth.user));
      }
      if (req.method === "POST" && mode === "autoimp-action") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const result = await handleAutoImpAction(sql, { biz: abiz, role: arole, user: auth.user, workspaceId: auth.workspace.id, body });
        return sendJson(res, result.status, result.payload);
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isAuto) {
      const biz = await ensureAuto(sql, auth.workspace.id);
      const role = AUTO_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (AUTO_ROLE_MAP[auth.user.demo_role] || "owner");
      const profile = await getStaffForRoleA(sql, biz.id, role);
      if (req.method === "GET" && mode === "auto-state") {
        return sendJson(res, 200, await buildAutoState(sql, biz, role, auth.user));
      }
      if (req.method === "POST" && mode === "auto-action") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const result = await handleAutoAction(sql, { biz, role, profile, user: auth.user, workspaceId: auth.workspace.id, body });
        return sendJson(res, result.status, result.payload);
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }

    const biz = await ensureFastener(sql, auth.workspace.id);
    const role = FST_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (ROLE_MAP[auth.user.demo_role] || "owner");
    const profile = await getStaffForRoleF(sql, biz.id, role);

    if (req.method === "GET" && mode === "state") {
      return sendJson(res, 200, await buildFastenerState(sql, biz, role, auth.user));
    }
    if (req.method === "POST" && mode === "action") {
      let body;
      try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
      const result = await handleFastenerAction(sql, { biz, role, profile, user: auth.user, workspaceId: auth.workspace.id, body });
      return sendJson(res, result.status, result.payload);
    }
    return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  } catch (e) {
    console.error("fst failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Ошибка сервера." });
  }
}

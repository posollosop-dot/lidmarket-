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

let clearpathOpsEnsured = null;
function ensureClearpathOpsTable(sql) {
  if (!clearpathOpsEnsured) {
    clearpathOpsEnsured = sql`CREATE TABLE IF NOT EXISTS clearpath_ops (
      workspace_id BIGINT REFERENCES workspaces(id) ON DELETE CASCADE,
      op_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'xp',
      amount INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (workspace_id, op_id)
    )`;
  }
  return clearpathOpsEnsured;
}

let containerEnsured = null;
function ensureContainerTable(sql) {
  if (!containerEnsured) {
    containerEnsured = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS container_state (
        workspace_id BIGINT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`ALTER TABLE container_state ADD COLUMN IF NOT EXISTS rev BIGINT NOT NULL DEFAULT 0`;
    })();
  }
  return containerEnsured;
}
const CF_TRANSITIONS = {
  new: ["needcar", "search", "assigned"],
  needcar: ["search", "waitconf", "assigned", "new"],
  search: ["waitconf", "assigned", "needcar"],
  waitconf: ["search", "assigned"],
  assigned: ["terminal", "transit", "waitconf", "search"],
  terminal: ["ready", "transit", "assigned"],
  ready: ["transit", "terminal"],
  transit: ["delivered", "ready"],
  delivered: ["docs", "transit"],
  docs: ["closed", "delivered"],
  closed: []
};
function validateContainerTransitions(oldState, newState) {
  if (!oldState || !Array.isArray(oldState.orders) || !Array.isArray(newState.orders)) return null;
  const oldById = {};
  oldState.orders.forEach(o => { if (o && o.id) oldById[o.id] = o; });
  for (const o of newState.orders) {
    if (!o || !o.id) continue;
    const old = oldById[o.id];
    if (!old) continue;
    const from = old.stage, to = o.stage;
    if (!from || !to || from === to) continue;
    const exc = o.exception;
    const hasExc = exc && exc.from === from && exc.to === to && typeof exc.reason === "string" && exc.reason.trim().length >= 3 && typeof exc.by === "string" && exc.by.length > 0;
    if (hasExc) continue;
    const allowed = CF_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) return { ok: false, orderNo: o.no, from, to, reason: "Переход «" + from + "» → «" + to + "» запрещён машиной состояний" };
    if (to === "ready" || to === "transit") {
      for (const c of (o.containers || [])) {
        if (!c.driverId) return { ok: false, orderNo: o.no, from, to, reason: "Контейнер " + c.no + ": не назначен водитель" };
        if (!c.vehicleId) return { ok: false, orderNo: o.no, from, to, reason: "Контейнер " + c.no + ": не назначен автомобиль" };
        if (!c.passNo) return { ok: false, orderNo: o.no, from, to, reason: "Контейнер " + c.no + ": нет терминального пропуска" };
        if ((o.type === "import" || o.type === "domestic") && !c.releaseOk) return { ok: false, orderNo: o.no, from, to, reason: "Контейнер " + c.no + ": таможенный выпуск не разрешён" };
      }
    }
    if (to === "assigned" && !(o.containers || []).some(c => c.driverId && c.vehicleId)) return { ok: false, orderNo: o.no, from, to, reason: "Не назначен ни один автомобиль с водителем" };
    if (to === "closed") {
      if (Array.isArray(newState.docs) && !newState.docs.some(d => d && d.orderId === o.id)) return { ok: false, orderNo: o.no, from, to, reason: "Нет подтверждающих документов по заказу" };
      if ((o.containers || []).some(c => !["done", "delivered", "empty_returned"].includes(c.status))) return { ok: false, orderNo: o.no, from, to, reason: "Не все контейнеры завершили перевозку" };
      const fin = o.fin || {};
      const opsCost = (Array.isArray(o.finOps) ? o.finOps : []).filter(x => x && x.side === "expense" && x.status === "paid").reduce((a, x) => a + (Number(x.amount) || 0), 0);
      const costFact = (Number(fin.carrierCostFact) || 0) + opsCost;
      if (costFact > 0 && fin.payCarrier !== "paid") return { ok: false, orderNo: o.no, from, to, reason: "Подрядчик ещё не оплачен — закройте оплату или оформите исключение владельца" };
    }
  }
  return null;
}
const CP_MISSION_IDS = ["m11","m12","m13","m14","m21","m22","m23","m24","m31","m32","m33","m34","m41","m42","m43","m44","m51","m52","m53","m54","m61","m62","m63","m64"];
const CP_ACH_IDS = ["first_step","observer","new_route","first_win","ally_ach","restart","architect","new_chapter","breath_master","ten_minutes","boss1","boss2","boss3","boss4","boss5","squad_ach","creator","diary7"];

export default async function handler(req, res) {
  const url = new URL(req.url, "http://x");
  const mode = url.searchParams.get("mode") || "state";
  const isAuto = mode === "auto-state" || mode === "auto-action";
  const isBeauty = mode === "beauty-state" || mode === "beauty-action";
  const isPhuket = mode === "phuket-state" || mode === "phuket-action";
  const isGrain = mode === "grain-state" || mode === "grain-action";
  const isAutoImp = mode === "autoimp-state" || mode === "autoimp-action";
  const isControl = mode === "control-state";
  const isClearpath = mode === "clearpath-state" || mode === "clearpath-ops";
  const isContainer = mode === "container-state";
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    if (mode === "warm" || (mode === "control-state" && url.searchParams.get("warm")) || (mode === "clearpath-state" && url.searchParams.get("warm")) || (mode === "clearpath-ops" && url.searchParams.get("warm")) || (mode === "container-state" && url.searchParams.get("warm"))) { await sql`SELECT 1`; return sendJson(res, 200, { ok: true, warm: true }); }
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
      if (req.method === "POST" && mode === "clearpath-ops") {
        await ensureClearpathOpsTable(sql);
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const ops = Array.isArray(body && body.ops) ? body.ops : [];
        let accepted = 0, duplicates = 0;
        for (const op of ops.slice(0, 100)) {
          if (!op || typeof op.id !== "string" || !op.id) continue;
          const amount = Math.max(0, Math.min(500, Math.floor(Number(op.amount) || 0)));
          const kind = typeof op.kind === "string" ? op.kind.slice(0, 24) : "xp";
          const r = await sql`INSERT INTO clearpath_ops (workspace_id, op_id, kind, amount) VALUES (${wid}, ${op.id.slice(0, 64)}, ${kind}, ${amount}) ON CONFLICT (workspace_id, op_id) DO NOTHING RETURNING op_id`;
          if (r.length) accepted++; else duplicates++;
        }
        const [agg] = await sql`SELECT COALESCE(SUM(amount), 0)::int AS xp_server FROM clearpath_ops WHERE workspace_id = ${wid}`;
        return sendJson(res, 200, { ok: true, accepted, duplicates, xpServer: agg ? agg.xp_server : 0 });
      }
      if (req.method === "POST" && mode === "clearpath-state") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const state = body && body.state;
        if (!state || typeof state !== "object" || Array.isArray(state) || !state.user || typeof state.user !== "object") return sendJson(res, 400, { ok: false, error: "Некорректное состояние CLEARPATH." });
        if (JSON.stringify(state).length > 900000) return sendJson(res, 413, { ok: false, error: "Слишком большие данные маршрута." });
        if (Array.isArray(state.achievements)) state.achievements = state.achievements.filter(id => CP_ACH_IDS.includes(id));
        if (state.missionsDone && typeof state.missionsDone === "object") state.missionsDone = Object.fromEntries(Object.entries(state.missionsDone).filter(([k]) => CP_MISSION_IDS.includes(k)));
        const [prev] = await sql`SELECT state FROM clearpath_state WHERE workspace_id = ${wid}`;
        let clamped = false;
        if (prev && prev.state && typeof prev.state.xp === "number") {
          const pxp = prev.state.xp;
          const nxp = typeof state.xp === "number" ? state.xp : 0;
          if (nxp < pxp) return sendJson(res, 200, { ok: true, serverAhead: true, state: prev.state });
          if (nxp - pxp > 800) { state.xp = pxp + 800; clamped = true; }
        }
        await sql`INSERT INTO clearpath_state (workspace_id, state) VALUES (${wid}, ${state})
          ON CONFLICT (workspace_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`;
        return sendJson(res, 200, { ok: true, clamped, xp: typeof state.xp === "number" ? state.xp : 0 });
      }
      return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
    }
    if (isContainer) {
      await ensureContainerTable(sql);
      const wid = auth.workspace.id;
      if (req.method === "GET" && mode === "container-state") {
        const [row] = await sql`SELECT state, updated_at, rev FROM container_state WHERE workspace_id = ${wid}`;
        return sendJson(res, 200, { ok: true, state: row ? row.state : null, updatedAt: row ? row.updated_at : null, rev: row ? Number(row.rev || 0) : 0 });
      }
      if (req.method === "POST" && mode === "container-state") {
        let body;
        try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
        const state = body && body.state;
        if (!state || typeof state !== "object" || Array.isArray(state) || !state.company || typeof state.company !== "object" || !Array.isArray(state.orders)) return sendJson(res, 400, { ok: false, error: "Некорректное состояние CONTAINER FLOW." });
        if (JSON.stringify(state).length > 900000) return sendJson(res, 413, { ok: false, error: "Слишком большие данные системы." });
        const [prev] = await sql`SELECT state, rev, updated_at FROM container_state WHERE workspace_id = ${wid}`;
        const prevRev = prev ? Number(prev.rev || 0) : 0;
        const clientRev = body && typeof body.rev === "number" ? body.rev : null;
        if (prev && clientRev !== null && clientRev !== prevRev) return sendJson(res, 409, { ok: false, error: "conflict", rev: prevRev, state: prev.state, updatedAt: prev.updated_at });
        const viol = validateContainerTransitions(prev ? prev.state : null, state);
        if (viol) return sendJson(res, 422, viol);
        const newRev = prevRev + 1;
        await sql`INSERT INTO container_state (workspace_id, state, rev) VALUES (${wid}, ${state}, ${newRev})
          ON CONFLICT (workspace_id) DO UPDATE SET state = EXCLUDED.state, rev = EXCLUDED.rev, updated_at = now()`;
        return sendJson(res, 200, { ok: true, rev: newRev });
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

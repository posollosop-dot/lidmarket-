// AUTO FLOW operations: state assembly + server-side actions
// (appointments with slot conflicts, order lifecycle, client approvals,
//  mechanics' works, parts reservation/consumption, payments, purchases).
import { track } from "./_db.js";
import {
  AUTO_ROLES, AUTO_ROLE_LABELS, AUTO_ORDER_STATUSES, AUTO_APPT_STATUSES, AUTO_POSTS, AUTO_SERVICES,
  getStaffForRoleA, addActivityA, notifyStaffA, notifyClientA, addOrderEventA, resetAuto,
} from "./_auto.js";

const num = (v) => Number(v || 0);
const minsAgo = (ts) => (ts ? Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)) : 0);
const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");
const FIN_ROLES = ["owner", "manager", "admin"];

async function recomputeOrder(sql, orderId) {
  const [w] = await sql`SELECT COALESCE(SUM(price),0)::float8 AS s FROM auto_order_works WHERE order_id = ${orderId}`;
  const [p] = await sql`SELECT COALESCE(SUM((qty - returned_qty) * price),0)::float8 AS s FROM auto_order_parts WHERE order_id = ${orderId}`;
  await sql`UPDATE auto_orders SET total_works = ${Math.round(num(w.s))}, total_parts = ${Math.round(num(p.s))}, updated_at = now() WHERE id = ${orderId}`;
  return { works: Math.round(num(w.s)), parts: Math.round(num(p.s)) };
}
async function orderBalance(sql, order) {
  const disc = num(order.discount_pct);
  const total = Math.round((num(order.total_works) + num(order.total_parts)) * (1 - disc / 100));
  const rows = await sql`SELECT type, COALESCE(SUM(amount),0)::float8 AS s FROM auto_payments WHERE order_id = ${order.id} GROUP BY type`;
  let paid = 0;
  for (const r of rows) paid += r.type === "refund" ? -num(r.s) : num(r.s);
  return { total, paid: Math.round(paid), balance: total - Math.round(paid) };
}

export async function buildAutoState(sql, biz, role, user) {
  const bid = biz.id;
  const profile = await getStaffForRoleA(sql, bid, role);
  const ownClientId = role === "client" && profile ? profile.client_id : null;
  const isBoss = role === "owner" || role === "manager";
  const canFinance = FIN_ROLES.includes(role) || isBoss;

  const [staffRows, allClients, allCars, serviceRows, _apptAll, _orderAll, _mechWrows] = await Promise.all([
    sql`SELECT * FROM auto_staff WHERE business_id = ${bid} ORDER BY id`,
    sql`SELECT * FROM auto_clients WHERE business_id = ${bid} ORDER BY id`,
    sql`SELECT * FROM auto_cars WHERE business_id = ${bid} ORDER BY id`,
    sql`SELECT * FROM auto_services WHERE business_id = ${bid} ORDER BY category, price`,
    sql`SELECT * FROM auto_appointments WHERE business_id = ${bid} ORDER BY starts_at`,
    sql`SELECT * FROM auto_orders WHERE business_id = ${bid} ORDER BY created_at DESC`,
    role === "mechanic" && profile ? sql`SELECT DISTINCT order_id FROM auto_order_works WHERE mechanic_id = ${profile.id}` : Promise.resolve([]),
  ]);
  const staffById = Object.fromEntries(staffRows.map((s) => [String(s.id), s]));
  const clientNameById = Object.fromEntries(allClients.map((c) => [String(c.id), c.name]));
  let clients = allClients;
  if (role === "client") clients = clients.filter((c) => String(c.id) === String(ownClientId));
  if (role === "mechanic" || role === "warehouse") clients = [];
  const clientList = clients.map((c) => ({
    id: c.id, name: c.name, phone: c.phone, email: c.email, discount: num(c.discount_pct), comment: c.comment, mins: minsAgo(c.created_at),
  }));
  const carById = Object.fromEntries(allCars.map((c) => [String(c.id), c]));
  let carRows = allCars;
  if (role === "client") carRows = carRows.filter((c) => String(c.client_id) === String(ownClientId));
  if (role === "mechanic" || role === "warehouse") carRows = [];
  const cars = carRows.map((c) => ({
    id: c.id, clientId: c.client_id, clientName: clientNameById[String(c.client_id)] || "—",
    brand: c.brand, model: c.model, year: c.year, vin: c.vin, plate: c.plate, mileage: num(c.mileage),
    engine: c.engine, gearbox: c.gearbox, fuel: c.fuel, nextService: c.next_service,
  }));
  const services = serviceRows.length ? serviceRows.map((s) => ({ id: s.id, name: s.name, category: s.category, price: num(s.price), duration: s.duration_min })) : AUTO_SERVICES.map((s, i) => ({ id: -i, name: s[0], category: s[1], price: s[2], duration: s[3] }));
  let apptRows = _apptAll;
  if (role === "client") apptRows = apptRows.filter((a) => String(a.client_id) === String(ownClientId));
  if (role === "mechanic" || role === "warehouse") apptRows = role === "warehouse" ? [] : apptRows.filter((a) => a.master_id && String(a.master_id) === String(profile && profile.id));
  const appointments = apptRows.map((a) => {
    const car = carById[String(a.car_id)] || {};
    return {
      id: a.id, clientId: a.client_id, clientName: clientNameById[String(a.client_id)] || "—",
      carId: a.car_id, carLabel: (car.brand || "") + " " + (car.model || ""), plate: car.plate || "",
      service: a.service_name, startsAt: a.starts_at, duration: a.duration_min, post: a.post,
      masterId: a.master_id, masterName: a.master_id ? (staffById[String(a.master_id)] || {}).name || "" : "",
      status: a.status, statusLabel: AUTO_APPT_STATUSES[a.status] || a.status, comment: a.comment,
    };
  });
  let orderRows = _orderAll;
  const allOrderRows = orderRows;
  if (role === "client") orderRows = orderRows.filter((o) => String(o.client_id) === String(ownClientId));
  let mechanicWorkOrderIds = null;
  if (role === "mechanic" && profile) {
    mechanicWorkOrderIds = new Set(_mechWrows.map((r) => String(r.order_id)));
    orderRows = orderRows.filter((o) => String(o.mechanic_id) === String(profile.id) || mechanicWorkOrderIds.has(String(o.id)));
  }
  const visibleIds = orderRows.map((o) => o.id);

  const worksByOrder = {}, partsByOrder = {}, approvalsByOrder = {}, eventsByOrder = {}, paymentsByOrder = {};
  if (visibleIds.length) {
    const [wr, pr, ar, ev, pay] = await Promise.all([
      sql`SELECT w.* FROM auto_order_works w JOIN auto_orders o ON o.id = w.order_id WHERE o.business_id = ${bid} ORDER BY w.created_at`,
      sql`SELECT p.* FROM auto_order_parts p JOIN auto_orders o ON o.id = p.order_id WHERE o.business_id = ${bid} ORDER BY p.created_at`,
      sql`SELECT a.* FROM auto_approvals a JOIN auto_orders o ON o.id = a.order_id WHERE o.business_id = ${bid} ORDER BY a.created_at`,
      sql`SELECT e.* FROM auto_order_events e JOIN auto_orders o ON o.id = e.order_id WHERE o.business_id = ${bid} ORDER BY e.created_at`,
      (canFinance || role === "client") ? sql`SELECT p.* FROM auto_payments p JOIN auto_orders o ON o.id = p.order_id WHERE o.business_id = ${bid} ORDER BY p.created_at` : Promise.resolve([]),
    ]);
    for (const w of wr) (worksByOrder[String(w.order_id)] ||= []).push({ id: w.id, name: w.name, price: num(w.price), mechanicId: w.mechanic_id, mechanicName: w.mechanic_id ? (staffById[String(w.mechanic_id)] || {}).name || "" : "", status: w.status, comment: w.comment });
    for (const p of pr) (partsByOrder[String(p.order_id)] ||= []).push({ id: p.id, partId: p.part_id, name: p.name, sku: p.sku, price: num(p.price), costPrice: num(p.cost_price), qty: num(p.qty), consumed: p.consumed, returnedQty: num(p.returned_qty) });
    for (const a of ar) (approvalsByOrder[String(a.order_id)] ||= []).push({ id: a.id, title: a.title, reason: a.reason, price: num(a.price), partId: a.part_id, partQty: num(a.part_qty), status: a.status });
    for (const e of ev) (eventsByOrder[String(e.order_id)] ||= []).push({ text: e.text, actor: e.actor_name, role: e.actor_role, mins: minsAgo(e.created_at) });
    for (const p of pay) (paymentsByOrder[String(p.order_id)] ||= []).push({ id: p.id, amount: num(p.amount), method: p.method, type: p.type, mins: minsAgo(p.created_at) });
  }

  const orders = orderRows.map((o) => {
    const car = carById[String(o.car_id)] || {};
    const works = worksByOrder[String(o.id)] || [];
    const partsList = partsByOrder[String(o.id)] || [];
    const pays = paymentsByOrder[String(o.id)] || [];
    const disc = num(o.discount_pct);
    const total = Math.round((num(o.total_works) + num(o.total_parts)) * (1 - disc / 100));
    let paid = 0;
    if (canFinance || role === "client") for (const p of pays) paid += p.type === "refund" ? -p.amount : p.amount;
    return {
      id: o.id, number: o.number, appointmentId: o.appointment_id,
      clientId: o.client_id, clientName: clientNameById[String(o.client_id)] || "—",
      carId: o.car_id, carLabel: ((car.brand || "") + " " + (car.model || "")).trim(), plate: car.plate || "", year: car.year, mileage: num(car.mileage),
      masterId: o.master_id, masterName: o.master_id ? (staffById[String(o.master_id)] || {}).name || "" : "",
      mechanicId: o.mechanic_id, mechanicName: o.mechanic_id ? (staffById[String(o.mechanic_id)] || {}).name || "" : "",
      post: o.post, status: o.status, statusLabel: AUTO_ORDER_STATUSES[o.status] || o.status,
      complaints: o.complaints, diagnosis: o.diagnosis, discount: disc,
      totalWorks: num(o.total_works), totalParts: num(o.total_parts), total,
      paid: Math.round(paid), balance: total - Math.round(paid),
      dueAt: o.due_at, mins: minsAgo(o.created_at),
      works, parts: partsList, approvals: approvalsByOrder[String(o.id)] || [],
      payments: (canFinance || role === "client") ? pays : [], events: eventsByOrder[String(o.id)] || [],
    };
  });

  const _supWanted = !(role === "mechanic" || role === "client");
  const _poWanted = !["mechanic", "client"].includes(role);
  const [supplierRows, partRows, poRowsPre, poItemsPre, payRowsPre, notifRowsPre, moveRows, actRows] = await Promise.all([
    _supWanted ? sql`SELECT * FROM auto_suppliers WHERE business_id = ${bid} ORDER BY id` : Promise.resolve([]),
    sql`SELECT * FROM auto_parts WHERE business_id = ${bid} ORDER BY category, name`,
    _poWanted ? sql`SELECT * FROM auto_purchase_orders WHERE business_id = ${bid} ORDER BY created_at DESC` : Promise.resolve([]),
    _poWanted ? sql`SELECT pi.* FROM auto_purchase_items pi JOIN auto_purchase_orders po ON po.id = pi.purchase_order_id WHERE po.business_id = ${bid}` : Promise.resolve([]),
    canFinance ? sql`SELECT * FROM auto_payments WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 60` : Promise.resolve([]),
    role === "client" && ownClientId
      ? sql`SELECT * FROM auto_notifications WHERE client_id = ${ownClientId} ORDER BY created_at DESC LIMIT 50`
      : profile ? sql`SELECT * FROM auto_notifications WHERE staff_id = ${profile.id} ORDER BY created_at DESC LIMIT 50` : Promise.resolve([]),
    role === "client" ? Promise.resolve([]) : sql`SELECT mv.*, p.name AS pname FROM auto_movements mv JOIN auto_parts p ON p.id = mv.part_id WHERE mv.business_id = ${bid} ORDER BY mv.created_at DESC LIMIT 120`,
    ["client", "mechanic", "warehouse"].includes(role) ? Promise.resolve([]) : sql`SELECT * FROM auto_activity WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 25`,
  ]);
  const supplierById = Object.fromEntries(supplierRows.map((s) => [String(s.id), s]));
  const parts = partRows.map((p) => {
    const stock = num(p.qty), reserved = num(p.reserved);
    return {
      id: p.id, sku: p.sku, barcode: p.barcode, name: p.name, category: p.category, brand: p.brand, compatibility: p.compatibility,
      purchasePrice: num(p.purchase_price), salePrice: num(p.sale_price), minQty: num(p.min_qty),
      qty: stock, reserved, available: Math.max(0, stock - reserved), low: stock < num(p.min_qty),
      supplierId: p.supplier_id, supplierName: p.supplier_id ? (supplierById[String(p.supplier_id)] || {}).name || "" : "", location: p.location, active: p.active,
    };
  });
  let purchases = [];
  if (_poWanted) {
    const poRows = poRowsPre;
    const poItems = poItemsPre;
    const partNameById = Object.fromEntries(partRows.map((p) => [String(p.id), p]));
    const itemsByPo = {};
    for (const it of poItems) {
      const pr = partNameById[String(it.part_id)] || {};
      (itemsByPo[String(it.purchase_order_id)] ||= []).push({ partId: it.part_id, name: pr.name || "", sku: pr.sku || "", qty: num(it.qty), price: num(it.price) });
    }
    purchases = poRows.map((po) => ({
      id: po.id, number: po.number, supplierId: po.supplier_id,
      supplierName: po.supplier_id ? (supplierById[String(po.supplier_id)] || {}).name || "—" : "—",
      status: po.status, total: po.total, expectedAt: po.expected_at, mins: minsAgo(po.created_at),
      items: itemsByPo[String(po.id)] || [],
    }));
  }
  let payments = [];
  if (canFinance) {
    payments = payRowsPre.map((p) => ({ id: p.id, orderId: p.order_id, clientId: p.client_id, clientName: p.client_id ? clientNameById[String(p.client_id)] || "" : "", amount: num(p.amount), method: p.method, type: p.type, mins: minsAgo(p.created_at) }));
  }
  const notifications = notifRowsPre.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, isRead: n.is_read, mins: minsAgo(n.created_at) }));
  const unread = notifications.filter((n) => !n.isRead).length;
  const movements = moveRows.map((m) => ({ id: m.id, partId: m.part_id, name: m.pname, type: m.type, qty: num(m.qty), reservedDelta: num(m.reserved_delta), note: m.note, actor: m.actor, mins: minsAgo(m.created_at) }));
  const activity = actRows.map((a) => ({ id: a.id, actor: a.actor_name, role: a.actor_role, text: a.text, mins: minsAgo(a.created_at) }));

  // ---- analytics (from all orders) ----
  let stats = null;
  if (canFinance) {
    const [finPay, effRows, balRows] = await Promise.all([
      sql`SELECT amount, type, created_at FROM auto_payments WHERE business_id = ${bid}`,
      sql`SELECT w.name, w.mechanic_id, COUNT(*)::int AS c, COALESCE(SUM(w.price),0)::float8 AS s FROM auto_order_works w JOIN auto_orders o ON o.id = w.order_id WHERE o.business_id = ${bid} AND w.status = 'done' GROUP BY w.name, w.mechanic_id`,
      sql`SELECT o.id, o.total_works, o.total_parts, o.discount_pct, o.status, COALESCE(SUM(CASE WHEN p.type='refund' THEN -p.amount ELSE p.amount END),0)::float8 AS paid FROM auto_orders o LEFT JOIN auto_payments p ON p.order_id = o.id WHERE o.business_id = ${bid} AND o.status = 'issued' GROUP BY o.id`,
    ]);
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    let revenueToday = 0, revenueMonth = 0, revenueByDay = {};
    for (const p of finPay) {
      const amt = p.type === "refund" ? -num(p.amount) : num(p.amount);
      const t = new Date(p.created_at);
      if (t >= todayStart) revenueToday += amt;
      if (Date.now() - t.getTime() < 30 * 86400000) revenueMonth += amt;
      const day = t.toISOString().slice(0, 10);
      revenueByDay[day] = (revenueByDay[day] || 0) + amt;
    }
    const salesByDay = [];
    for (let d = 6; d >= 0; d--) {
      const dt = new Date(Date.now() - d * 86400000);
      salesByDay.push({ label: dt.toLocaleDateString("ru-RU", { weekday: "short" }), sum: Math.round(revenueByDay[dt.toISOString().slice(0, 10)] || 0) });
    }
    const issued = allOrderRows.filter((o) => o.status === "issued");
    const issuedRevenue = issued.reduce((a, o) => a + (num(o.total_works) + num(o.total_parts)) * (1 - num(o.discount_pct) / 100), 0);
    const activeStatuses = ["accepted", "diagnosis", "approval_wait", "parts_wait", "repair", "qc", "ready"];
    const postLoad = {};
    for (const o of allOrderRows) if (activeStatuses.includes(o.status) && o.post) postLoad[o.post] = (postLoad[o.post] || 0) + 1;
    const busyMechanics = new Set(allOrderRows.filter((o) => ["repair", "diagnosis", "qc"].includes(o.status)).map((o) => String(o.mechanic_id)));
    const mechRows = staffRows.filter((s) => s.role === "mechanic");
    const svcCount = {};
    const mechEff = {};
    for (const r of effRows) {
      svcCount[r.name] = (svcCount[r.name] || 0) + r.c;
      if (r.mechanic_id) { const m = (mechEff[String(r.mechanic_id)] ||= { done: 0, sum: 0 }); m.done += r.c; m.sum += num(r.s); }
    }
    const debtTotal = balRows.reduce((a, o) => { const t = Math.round((num(o.total_works) + num(o.total_parts)) * (1 - num(o.discount_pct) / 100)); return a + Math.max(0, t - Math.round(num(o.paid))); }, 0);
    stats = {
      revenueToday: Math.round(revenueToday), revenueMonth: Math.round(revenueMonth),
      activeOrders: allOrderRows.filter((o) => activeStatuses.includes(o.status) || o.status === "new").length,
      carsInWork: allOrderRows.filter((o) => activeStatuses.includes(o.status)).length,
      apptToday: apptRows.filter((a) => new Date(a.starts_at).toDateString() === new Date().toDateString() && a.status !== "cancelled").length,
      completed: issued.length,
      avgCheck: issued.length ? Math.round(issuedRevenue / issued.length) : 0,
      debtTotal: Math.round(debtTotal),
      postsLoad: AUTO_POSTS.map((post) => ({ post, count: postLoad[post] || 0 })),
      freeMechanics: mechRows.filter((m) => !busyMechanics.has(String(m.id))).length,
      mechanicsTotal: mechRows.length,
      salesByDay,
      popularServices: Object.entries(svcCount).map(([name, c]) => ({ name, count: c })).sort((a, b) => b.count - a.count).slice(0, 5),
      mechanics: mechRows.map((m) => ({ id: m.id, name: m.name, color: m.color, done: (mechEff[String(m.id)] || {}).done || 0, sum: Math.round((mechEff[String(m.id)] || {}).sum || 0), busy: busyMechanics.has(String(m.id)) })),
      lowParts: parts.filter((p) => p.low).length,
      stockValue: Math.round(parts.reduce((a, p) => a + p.qty * p.purchasePrice, 0)),
    };
  }

  return {
    ok: true,
    user: { email: user.email, isGuest: Boolean(user.is_guest), demoRole: role },
    business: { id: biz.id, name: biz.name },
    profile: profile ? { id: profile.id, role: profile.role, name: profile.name, color: profile.color, clientId: profile.client_id } : null,
    staff: staffRows.map((s) => ({ id: s.id, role: s.role, roleLabel: AUTO_ROLE_LABELS[s.role] || s.role, name: s.name, color: s.color, clientId: s.client_id })),
    clients: clientList,
    cars,
    services,
    posts: AUTO_POSTS,
    appointments,
    orders,
    parts,
    suppliers: supplierRows.map((s) => ({ id: s.id, name: s.name, contact: s.contact_person, phone: s.phone, email: s.email, deliveryDays: s.delivery_days })),
    purchases,
    payments,
    notifications, unread, movements, activity, stats,
  };
}

/* ---------- actions ---------- */
export async function handleAutoAction(sql, ctx) {
  const { biz, role, profile, user, workspaceId, body } = ctx;
  const bid = biz.id;
  const actor = profile || { id: null, name: "Сотрудник", role };
  const isBoss = role === "owner" || role === "manager";
  const done = (extra = {}) => ({ status: 200, payload: Object.assign({ ok: true }, extra) });
  const bad = (msg, status = 400) => ({ status, payload: { ok: false, error: msg } });
  const perm = (roles) => roles.includes(role) || isBoss;
  const deny = () => bad("Нет прав на это действие для роли «" + (AUTO_ROLE_LABELS[role] || role) + "».", 403);

  const getClient = async (id) => { const [c] = await sql`SELECT * FROM auto_clients WHERE id = ${id} AND business_id = ${bid}`; return c || null; };
  const getCar = async (id) => { const [c] = await sql`SELECT * FROM auto_cars WHERE id = ${id} AND business_id = ${bid}`; return c || null; };
  const getOrder = async (id) => { const [o] = await sql`SELECT * FROM auto_orders WHERE id = ${id} AND business_id = ${bid}`; return o || null; };
  const getPart = async (id) => { const [p] = await sql`SELECT * FROM auto_parts WHERE id = ${id} AND business_id = ${bid}`; return p || null; };
  const getAppt = async (id) => { const [a] = await sql`SELECT * FROM auto_appointments WHERE id = ${id} AND business_id = ${bid}`; return a || null; };
  const firstStaff = async (r) => { const [s] = await sql`SELECT * FROM auto_staff WHERE business_id = ${bid} AND role = ${r} ORDER BY id LIMIT 1`; return s || null; };
  const notifyRole = async (r, type, title, text) => { const s = await firstStaff(r); if (s) await notifyStaffA(sql, bid, s.id, type, title, text); };
  const orderNumber = async () => { const [c] = await sql`SELECT COUNT(*)::int AS c FROM auto_orders WHERE business_id = ${bid}`; return "AZ-" + (1059 + (c ? c.c : 0)); };

  async function checkSlot(startsAt, durMin, post, masterId, excludeId) {
    const start = new Date(startsAt);
    if (isNaN(start.getTime())) throw new Error("Некорректная дата и время записи.");
    const end = new Date(start.getTime() + (Number(durMin) || 60) * 60000);
    const rows = await sql`SELECT * FROM auto_appointments WHERE business_id = ${bid} AND status IN ('pending','confirmed') AND starts_at < ${end.toISOString()} AND starts_at + (duration_min || ' minutes')::interval > ${start.toISOString()}`;
    for (const a of rows) {
      if (excludeId && String(a.id) === String(excludeId)) continue;
      if (post && a.post === post) throw new Error(`Пост «${post}» занят в это время (${new Date(a.starts_at).toLocaleString("ru-RU")}). Выберите другой пост или время.`);
      if (masterId && a.master_id && String(a.master_id) === String(masterId)) throw new Error("Мастер-приёмщик занят в это время. Выберите другое время.");
    }
    return { start, end };
  }
  async function freePost(startsAt, durMin) {
    for (const post of AUTO_POSTS) {
      try { await checkSlot(startsAt, durMin, post, null, null); return post; } catch { /* busy */ }
    }
    return null;
  }
  async function consumeOrderParts(order) {
    const items = await sql`SELECT * FROM auto_order_parts WHERE order_id = ${order.id} AND consumed = false`;
    for (const it of items) {
      const qty = num(it.qty) - num(it.returned_qty);
      if (qty > 0) {
        await sql`UPDATE auto_parts SET qty = qty - ${qty}, reserved = GREATEST(reserved - ${qty}, 0) WHERE id = ${it.part_id}`;
        await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.part_id}, 'consume', ${-qty}, ${-qty}, ${"Заказ-наряд " + order.number}, ${actor.name})`;
      }
      await sql`UPDATE auto_order_parts SET consumed = true WHERE id = ${it.id}`;
    }
  }
  async function unreserveOrderParts(order) {
    const items = await sql`SELECT * FROM auto_order_parts WHERE order_id = ${order.id} AND consumed = false`;
    for (const it of items) {
      await sql`UPDATE auto_parts SET reserved = GREATEST(reserved - ${it.qty}, 0) WHERE id = ${it.part_id}`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.part_id}, 'unreserve', 0, ${-num(it.qty)}, ${"Отмена заказ-наряда " + order.number}, ${actor.name})`;
    }
  }
  async function lowCheck(partIds) {
    for (const pid of [...new Set((partIds || []).map(String))]) {
      const p = await getPart(pid);
      if (p && num(p.qty) < num(p.min_qty)) {
        const msg = `Остаток «${p.name}»: ${p.qty} шт при минимуме ${p.min_qty}.`;
        await notifyRole("warehouse", "stock_low", "Низкий остаток на складе", msg);
        await notifyRole("owner", "stock_low", "Низкий остаток на складе", msg);
      }
    }
  }

  switch (body.action) {
    case "set_role": {
      if (!AUTO_ROLES.includes(body.role)) return bad("Неизвестная роль.");
      await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${user.id}`;
      return done({ role: body.role });
    }
    case "reset_auto": {
      const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${workspaceId}`;
      if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
      await resetAuto(sql, workspaceId);
      await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${workspaceId}`;
      return done({ message: "AUTO FLOW сброшена." });
    }
    case "create_client": {
      if (!perm(["admin", "master"])) return deny();
      const name = String(body.name || "").trim().slice(0, 120);
      if (!name) return bad("Укажите имя клиента.");
      const [row] = await sql`INSERT INTO auto_clients (business_id, name, phone, email, discount_pct, comment)
        VALUES (${bid}, ${name}, ${String(body.phone || "").slice(0, 40)}, ${String(body.email || "").slice(0, 120)}, ${Math.max(0, Math.min(30, Number(body.discountPct) || 0))}, ${String(body.comment || "").slice(0, 300)}) RETURNING id`;
      await addActivityA(sql, bid, actor, `Клиенты: добавлен ${name}`);
      return done({ clientId: row.id });
    }
    case "create_car": {
      if (!perm(["admin", "master", "client"])) return deny();
      let clientId = body.clientId;
      if (role === "client") clientId = profile.customer_id || profile.client_id;
      const client = await getClient(clientId);
      if (!client) return bad("Выберите клиента — владельца автомобиля.");
      if (role === "client" && String(client.id) !== String(profile.client_id)) return deny();
      const [row] = await sql`INSERT INTO auto_cars (business_id, client_id, brand, model, year, vin, plate, mileage, engine, gearbox, fuel, next_service)
        VALUES (${bid}, ${client.id}, ${String(body.brand || "").slice(0, 40)}, ${String(body.model || "").slice(0, 60)}, ${Number(body.year) || 2018}, ${String(body.vin || "").slice(0, 20)}, ${String(body.plate || "").slice(0, 16)}, ${Math.max(0, Number(body.mileage) || 0)}, ${String(body.engine || "").slice(0, 40)}, ${String(body.gearbox || "").slice(0, 30)}, ${String(body.fuel || "Бензин").slice(0, 20)}, ${String(body.nextService || "").slice(0, 60)}) RETURNING id`;
      await addActivityA(sql, bid, actor, `Автомобили: добавлен ${body.brand || ""} ${body.model || ""} (${client.name})`);
      return done({ carId: row.id });
    }
    case "create_appointment": {
      if (!perm(["admin", "master", "client"])) return deny();
      let client = null, car = null;
      if (role === "client") { client = await getClient(profile.client_id); car = await getCar(body.carId); }
      else { client = await getClient(body.clientId); car = await getCar(body.carId); }
      if (!client) return bad("Выберите клиента.");
      if (!car) return bad("Выберите автомобиль.");
      if (role === "client" && (String(car.client_id) !== String(client.id))) return bad("Этот автомобиль не принадлежит вам.");
      const serviceName = String(body.service || "").slice(0, 120) || "Диагностика";
      const dur = Math.max(15, Math.min(480, Number(body.duration) || 60));
      let post = String(body.post || "");
      const master = await firstStaff("master");
      try { await checkSlot(body.startsAt, dur, post || null, master ? master.id : null, null); }
      catch (e) { return bad(e.message); }
      if (!post) { post = await freePost(body.startsAt, dur); if (!post) return bad("Все посты заняты в это время. Выберите другое время."); }
      const [row] = await sql`INSERT INTO auto_appointments (business_id, client_id, car_id, service_name, starts_at, duration_min, post, master_id, status, comment)
        VALUES (${bid}, ${client.id}, ${car.id}, ${serviceName}, ${new Date(body.startsAt).toISOString()}, ${dur}, ${post}, ${master ? master.id : null}, ${role === "client" ? "pending" : "confirmed"}, ${String(body.comment || "").slice(0, 400)}) RETURNING id`;
      if (role === "client") { await notifyRole("admin", "appt_new", "Новая онлайн-запись", `${client.name}: ${serviceName} — ${new Date(body.startsAt).toLocaleString("ru-RU")}.`); await notifyRole("master", "appt_new", "Новая онлайн-запись", `${client.name}: ${serviceName}.`); }
      else await notifyClientA(sql, bid, client.id, "appt_confirmed", "Запись подтверждена", `${serviceName} — ${new Date(body.startsAt).toLocaleString("ru-RU")}, ${post}.`);
      track(sql, user.id, workspaceId, "auto_appointment_created", "", { source: role });
      return done({ appointmentId: row.id });
    }
    case "confirm_appointment": {
      if (!perm(["admin", "master"])) return deny();
      const a = await getAppt(body.appointmentId);
      if (!a || a.status !== "pending") return bad("Запись не найдена или уже обработана.");
      await sql`UPDATE auto_appointments SET status = 'confirmed' WHERE id = ${a.id}`;
      await notifyClientA(sql, bid, a.client_id, "appt_confirmed", "Запись подтверждена", `${a.service_name} — ${new Date(a.starts_at).toLocaleString("ru-RU")}, ${a.post}. Ждём вас в АвтоФорсаж.`);
      return done({});
    }
    case "cancel_appointment": {
      if (!perm(["admin", "master", "client"])) return deny();
      const a = await getAppt(body.appointmentId);
      if (!a || a.status === "cancelled" || a.status === "done") return bad("Запись не найдена или уже завершена.");
      if (role === "client" && String(a.client_id) !== String(profile.client_id)) return deny();
      await sql`UPDATE auto_appointments SET status = 'cancelled' WHERE id = ${a.id}`;
      if (role === "client") await notifyRole("admin", "appt_cancelled", "Запись отменена клиентом", `${a.service_name} — ${new Date(a.starts_at).toLocaleString("ru-RU")}.`);
      return done({});
    }
    case "reschedule_appointment": {
      if (!perm(["admin", "master"])) return deny();
      const a = await getAppt(body.appointmentId);
      if (!a || a.status === "cancelled" || a.status === "done") return bad("Запись не найдена или уже завершена.");
      try { await checkSlot(body.startsAt, a.duration_min, a.post, a.master_id, a.id); }
      catch (e) { return bad(e.message); }
      await sql`UPDATE auto_appointments SET starts_at = ${new Date(body.startsAt).toISOString()} WHERE id = ${a.id}`;
      await notifyClientA(sql, bid, a.client_id, "appt_rescheduled", "Запись перенесена", `${a.service_name} — новое время ${new Date(body.startsAt).toLocaleString("ru-RU")}.`);
      return done({});
    }
    case "accept_appointment": {
      if (!perm(["admin", "master"])) return deny();
      const a = await getAppt(body.appointmentId);
      if (!a || !["pending", "confirmed"].includes(a.status)) return bad("Запись не найдена или уже принята.");
      const client = await getClient(a.client_id);
      const master = await firstStaff("master");
      const number = await orderNumber();
      const [ao] = await sql`INSERT INTO auto_orders (business_id, number, appointment_id, client_id, car_id, master_id, mechanic_id, post, status, complaints, discount_pct, due_at)
        VALUES (${bid}, ${number}, ${a.id}, ${a.client_id}, ${a.car_id}, ${master ? master.id : null}, NULL, ${a.post}, 'accepted', ${a.comment || a.service_name}, ${client ? client.discount_pct : 0}, ${new Date(Date.now() + 86400000).toISOString()}) RETURNING id`;
      await sql`INSERT INTO auto_order_works (order_id, name, price, status) VALUES (${ao.id}, ${a.service_name}, 0, 'pending')`;
      const svcRow = await sql`SELECT price FROM auto_services WHERE business_id = ${bid} AND name = ${a.service_name} LIMIT 1`;
      if (svcRow.length) await sql`UPDATE auto_order_works SET price = ${num(svcRow[0].price)} WHERE order_id = ${ao.id}`;
      await sql`UPDATE auto_appointments SET status = 'done' WHERE id = ${a.id}`;
      await addOrderEventA(sql, ao.id, actor, "Автомобиль принят, заказ-наряд создан");
      await notifyClientA(sql, bid, a.client_id, "car_accepted", `Автомобиль принят (${number})`, "Мастер принял автомобиль и начнёт диагностику.");
      await addActivityA(sql, bid, actor, `${number}: автомобиль принят по записи`);
      return done({ orderId: ao.id, number });
    }
    case "create_order": {
      if (!perm(["admin", "master"])) return deny();
      const client = await getClient(body.clientId);
      const car = await getCar(body.carId);
      if (!client || !car) return bad("Выберите клиента и автомобиль.");
      const master = await firstStaff("master");
      const number = await orderNumber();
      const [ao] = await sql`INSERT INTO auto_orders (business_id, number, client_id, car_id, master_id, post, status, complaints, discount_pct, due_at)
        VALUES (${bid}, ${number}, ${client.id}, ${car.id}, ${master ? master.id : null}, ${String(body.post || "")}, 'new', ${String(body.complaints || "").slice(0, 500)}, ${client.discount_pct}, ${new Date(Date.now() + 86400000).toISOString()}) RETURNING id`;
      await addOrderEventA(sql, ao.id, actor, "Заказ-наряд создан");
      await notifyRole("master", "order_new", `${number}: новый заказ-наряд`, `${client.name} — ${car.brand} ${car.model}.`);
      return done({ orderId: ao.id, number });
    }
    case "set_order_status": {
      const o = await getOrder(body.orderId);
      if (!o) return bad("Заказ-наряд не найден.");
      const to = String(body.status || "");
      const allowed = {
        new: ["accepted", "cancelled"],
        accepted: ["diagnosis", "cancelled"],
        diagnosis: ["approval_wait", "parts_wait", "repair", "cancelled"],
        approval_wait: ["repair", "diagnosis", "cancelled"],
        parts_wait: ["repair", "cancelled"],
        repair: ["qc", "parts_wait", "cancelled"],
        qc: ["ready", "repair"],
        ready: ["qc"],
        issued: [], cancelled: [],
      };
      if (!(allowed[o.status] || []).includes(to)) return bad(`Нельзя перевести заказ из статуса «${AUTO_ORDER_STATUSES[o.status]}» в «${AUTO_ORDER_STATUSES[to] || to}».`);
      const canManage = perm(["admin", "master"]);
      const canMechanic = role === "mechanic" && to === "qc" && o.status === "repair" && profile && String(o.mechanic_id) === String(profile.id);
      if (!canManage && !canMechanic) return deny();
      if (to === "cancelled") await unreserveOrderParts(o);
      if (to === "qc" && o.status === "repair") await consumeOrderParts(o);
      await sql`UPDATE auto_orders SET status = ${to}, updated_at = now() WHERE id = ${o.id}`;
      await addOrderEventA(sql, o.id, actor, `Статус: ${AUTO_ORDER_STATUSES[o.status]} → ${AUTO_ORDER_STATUSES[to]}`);
      await notifyClientA(sql, bid, o.client_id, "order_status", `${o.number}: ${AUTO_ORDER_STATUSES[to]}`, "Статус вашего ремонта обновился в приложении.");
      if (to === "qc") await notifyRole("master", "qc_wait", `${o.number} на контроле качества`, "Механик завершил работы — нужна проверка.");
      if (to === "cancelled") await notifyRole("admin", "order_cancelled", `${o.number} отменён`, "Резерв запчастей освобождён.");
      await addActivityA(sql, bid, actor, `${o.number}: ${AUTO_ORDER_STATUSES[to]}`);
      return done({});
    }
    case "assign_mechanic": {
      if (!perm(["master", "admin"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o) return bad("Заказ-наряд не найден.");
      const [m] = await sql`SELECT * FROM auto_staff WHERE id = ${body.mechanicId} AND business_id = ${bid} AND role = 'mechanic'`;
      if (!m) return bad("Механик не найден.");
      await sql`UPDATE auto_orders SET mechanic_id = ${m.id}, updated_at = now() WHERE id = ${o.id}`;
      await sql`UPDATE auto_order_works SET mechanic_id = ${m.id} WHERE order_id = ${o.id} AND status = 'pending'`;
      await addOrderEventA(sql, o.id, actor, `Назначен механик: ${m.name}`);
      await notifyStaffA(sql, bid, m.id, "task_new", `Новое задание: ${o.number}`, "Открыт заказ-наряд — посмотрите перечень работ.");
      return done({});
    }
    case "add_work": {
      if (!perm(["master", "admin"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || ["issued", "cancelled"].includes(o.status)) return bad("Заказ не найден или уже закрыт.");
      const price = Math.max(0, Number(body.price) || 0);
      const name = String(body.name || "").trim().slice(0, 160);
      if (!name) return bad("Укажите название работы.");
      await sql`INSERT INTO auto_order_works (order_id, name, price, mechanic_id, comment) VALUES (${o.id}, ${name}, ${price}, ${body.mechanicId || o.mechanic_id}, ${String(body.comment || "").slice(0, 300)})`;
      await recomputeOrder(sql, o.id);
      await addOrderEventA(sql, o.id, actor, `Добавлена работа: ${name}`);
      return done({});
    }
    case "set_work_status": {
      const [w] = await sql`SELECT w.*, o.mechanic_id AS o_mech, o.number FROM auto_order_works w JOIN auto_orders o ON o.id = w.order_id WHERE w.id = ${body.workId} AND o.business_id = ${bid}`;
      if (!w) return bad("Работа не найдена.");
      const to = String(body.status || "");
      if (!["pending", "active", "paused", "done"].includes(to)) return bad("Неизвестный статус работы.");
      const mine = role === "mechanic" && profile && (String(w.mechanic_id) === String(profile.id) || String(w.o_mech) === String(profile.id));
      if (!mine && !perm(["master", "admin"])) return deny();
      await sql`UPDATE auto_order_works SET status = ${to} WHERE id = ${w.id}`;
      await addOrderEventA(sql, w.order_id, actor, `Работа «${w.name}»: ${to === "done" ? "выполнена" : to === "active" ? "в работе" : to === "paused" ? "приостановлена" : "ожидает"}`);
      if (to === "done") {
        const [ord] = await sql`SELECT * FROM auto_orders WHERE id = ${w.order_id}`;
        if (ord && ord.master_id) await notifyStaffA(sql, bid, ord.master_id, "work_done", `${w.number}: работа завершена`, `«${w.name}» — ${actor.name}.`);
        await notifyClientA(sql, bid, ord ? ord.client_id : null, "work_done", `${w.number}: этап завершён`, `Выполнено: ${w.name}.`);
      }
      return done({});
    }
    case "add_part_to_order": {
      if (!perm(["master", "mechanic"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || ["issued", "cancelled"].includes(o.status)) return bad("Заказ не найден или уже закрыт.");
      const part = await getPart(body.partId);
      if (!part) return bad("Запчасть не найдена на складе.");
      const qty = Math.max(1, Number(body.qty) || 1);
      const avail = num(part.qty) - num(part.reserved);
      if (avail < qty) return bad(`Недостаточно запчасти «${part.name}»: доступно ${avail}, нужно ${qty}.`);
      await sql`UPDATE auto_parts SET reserved = reserved + ${qty} WHERE id = ${part.id}`;
      await sql`INSERT INTO auto_order_parts (order_id, part_id, name, sku, price, cost_price, qty) VALUES (${o.id}, ${part.id}, ${part.name}, ${part.sku}, ${part.sale_price}, ${part.purchase_price}, ${qty})`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${part.id}, 'reserve', 0, ${qty}, ${"Заказ-наряд " + o.number}, ${actor.name})`;
      await recomputeOrder(sql, o.id);
      await addOrderEventA(sql, o.id, actor, `Запчасть зарезервирована: ${part.name} ×${qty}`);
      return done({});
    }
    case "remove_order_part": {
      if (!perm(["master", "admin"])) return deny();
      const [it] = await sql`SELECT op.*, o.number FROM auto_order_parts op JOIN auto_orders o ON o.id = op.order_id WHERE op.id = ${body.itemId} AND o.business_id = ${bid}`;
      if (!it || it.consumed) return bad("Позицию не найти, или запчасть уже списана со склада (используйте возврат).");
      await sql`UPDATE auto_parts SET reserved = GREATEST(reserved - ${it.qty}, 0) WHERE id = ${it.part_id}`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.part_id}, 'unreserve', 0, ${-num(it.qty)}, ${"Снятие из заказ-наряда " + it.number}, ${actor.name})`;
      await sql`DELETE FROM auto_order_parts WHERE id = ${it.id}`;
      await recomputeOrder(sql, it.order_id);
      return done({});
    }
    case "return_order_part": {
      if (!perm(["master", "warehouse", "admin"])) return deny();
      const [it] = await sql`SELECT op.*, o.number FROM auto_order_parts op JOIN auto_orders o ON o.id = op.order_id WHERE op.id = ${body.itemId} AND o.business_id = ${bid}`;
      if (!it || !it.consumed) return bad("Возврат возможен только для списанной запчасти.");
      const qty = Number(body.qty);
      const maxR = num(it.qty) - num(it.returned_qty);
      if (!(qty > 0) || qty > maxR) return bad(`Можно вернуть не более ${maxR}.`);
      await sql`UPDATE auto_parts SET qty = qty + ${qty} WHERE id = ${it.part_id}`;
      await sql`UPDATE auto_order_parts SET returned_qty = returned_qty + ${qty} WHERE id = ${it.id}`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.part_id}, 'return', ${qty}, 0, ${"Возврат в заказ-наряде " + it.number}, ${actor.name})`;
      await recomputeOrder(sql, it.order_id);
      await addOrderEventA(sql, it.order_id, actor, `Возврат запчасти на склад: ${it.name} ×${qty}`);
      return done({});
    }
    case "propose_approval": {
      if (!perm(["master"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || ["issued", "cancelled"].includes(o.status)) return bad("Заказ не найден или уже закрыт.");
      const title = String(body.title || "").trim().slice(0, 160);
      if (!title) return bad("Укажите, что предлагаете клиенту.");
      let partId = null, partQty = 0;
      if (body.partId) {
        const part = await getPart(body.partId);
        if (!part) return bad("Запчасть не найдена на складе.");
        partId = part.id; partQty = Math.max(1, Number(body.partQty) || 1);
      }
      await sql`INSERT INTO auto_approvals (order_id, title, reason, price, part_id, part_qty, status) VALUES (${o.id}, ${title}, ${String(body.reason || "").slice(0, 400)}, ${Math.max(0, Number(body.price) || 0)}, ${partId}, ${partQty}, 'pending')`;
      if (o.status === "diagnosis") await sql`UPDATE auto_orders SET status = 'approval_wait', updated_at = now() WHERE id = ${o.id}`;
      await addOrderEventA(sql, o.id, actor, `Клиенту отправлено согласование: ${title}`);
      await notifyClientA(sql, bid, o.client_id, "approval_pending", `${o.number}: требуется согласование`, `${title} — ${fmt(Math.max(0, Number(body.price) || 0))} ₽. Откройте приложение, чтобы подтвердить или отклонить.`);
      return done({});
    }
    case "client_respond_approval": {
      if (role !== "client") return deny();
      const [ap] = await sql`SELECT a.*, o.number, o.client_id, o.status AS ostatus, o.mechanic_id FROM auto_approvals a JOIN auto_orders o ON o.id = a.order_id WHERE a.id = ${body.approvalId} AND o.business_id = ${bid}`;
      if (!ap || ap.status !== "pending" || String(ap.client_id) !== String(profile.client_id)) return bad("Согласование не найдено или уже обработано.");
      const verdict = body.verdict === "approve" ? "approved" : "rejected";
      await sql`UPDATE auto_approvals SET status = ${verdict} WHERE id = ${ap.id}`;
      const [ord] = await sql`SELECT * FROM auto_orders WHERE id = ${ap.order_id}`;
      if (verdict === "approved") {
        await sql`INSERT INTO auto_order_works (order_id, name, price, mechanic_id, comment) VALUES (${ap.order_id}, ${ap.title}, ${ap.price}, ${ord ? ord.mechanic_id : null}, ${"Согласовано клиентом"})`;
        if (ap.part_id) {
          const part = await getPart(ap.part_id);
          const qty = num(ap.part_qty) || 1;
          if (part) {
            const avail = num(part.qty) - num(part.reserved);
            if (avail >= qty) {
              await sql`UPDATE auto_parts SET reserved = reserved + ${qty} WHERE id = ${part.id}`;
              await sql`INSERT INTO auto_order_parts (order_id, part_id, name, sku, price, cost_price, qty) VALUES (${ap.order_id}, ${part.id}, ${part.name}, ${part.sku}, ${part.sale_price}, ${part.purchase_price}, ${qty})`;
              await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${part.id}, 'reserve', 0, ${qty}, ${"Заказ-наряд " + ap.number}, ${"Клиент (согласование)"})`;
            } else {
              await addOrderEventA(sql, ap.order_id, actor, `Внимание: запчасть ${part.name} закончилась на складе — нужен заказ поставщику`);
              await notifyRole("warehouse", "stock_low", "Не хватает запчасти под согласованную работу", `${part.name}: доступно ${avail}, нужно ${qty}.`);
            }
          }
        }
        await recomputeOrder(sql, ap.order_id);
        if (ord && ord.status === "approval_wait") await sql`UPDATE auto_orders SET status = 'repair', updated_at = now() WHERE id = ${ord.id}`;
        await addOrderEventA(sql, ap.order_id, actor, `Клиент согласовал: ${ap.title}`);
        if (ord && ord.master_id) await notifyStaffA(sql, bid, ord.master_id, "approval_done", `${ap.number}: клиент согласовал работу`, ap.title);
      } else {
        await addOrderEventA(sql, ap.order_id, actor, `Клиент отклонил: ${ap.title}`);
        if (ord && ord.status === "approval_wait") await sql`UPDATE auto_orders SET status = 'diagnosis', updated_at = now() WHERE id = ${ord.id}`;
        if (ord && ord.master_id) await notifyStaffA(sql, bid, ord.master_id, "approval_done", `${ap.number}: клиент отклонил работу`, ap.title);
      }
      return done({});
    }
    case "add_payment": {
      if (!perm(["admin"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || o.status === "cancelled") return bad("Заказ-наряд не найден.");
      const amount = Number(body.amount);
      if (!(amount > 0)) return bad("Укажите сумму больше нуля.");
      const bal = await orderBalance(sql, o);
      if (amount > bal.balance) return bad(`Сумма больше остатка к оплате (${fmt(bal.balance)} ₽).`);
      const method = ["cash", "card", "split"].includes(body.method) ? body.method : "card";
      await sql`INSERT INTO auto_payments (business_id, order_id, client_id, amount, method, type) VALUES (${bid}, ${o.id}, ${o.client_id}, ${amount}, ${method}, 'payment')`;
      await addOrderEventA(sql, o.id, actor, `Оплата принята: ${fmt(amount)} ₽ (${method === "cash" ? "наличные" : "карта"})`);
      await notifyClientA(sql, bid, o.client_id, "payment_done", `${o.number}: оплата ${fmt(amount)} ₽`, "Спасибо! Остаток к оплате смотрите в приложении.");
      await addActivityA(sql, bid, actor, `${o.number}: оплата ${fmt(amount)} ₽`);
      return done({});
    }
    case "issue_order": {
      if (!perm(["admin", "master"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || o.status !== "ready") return bad("Выдать можно только автомобиль со статусом «Готов к выдаче».");
      const bal = await orderBalance(sql, o);
      if (bal.balance > 0 && !body.forceDebt) return bad(`К оплате осталось ${fmt(bal.balance)} ₽. Примите оплату или подтвердите выдачу в долг.`);
      await sql`UPDATE auto_orders SET status = 'issued', updated_at = now() WHERE id = ${o.id}`;
      await addOrderEventA(sql, o.id, actor, bal.balance > 0 ? `Автомобиль выдан, задолженность ${fmt(bal.balance)} ₽` : "Автомобиль выдан клиенту");
      await notifyClientA(sql, bid, o.client_id, "car_ready", `${o.number}: автомобиль готов`, "Можете забирать автомобиль. Спасибо, что выбрали АвтоФорсаж!");
      await addActivityA(sql, bid, actor, `${o.number}: выдан клиенту`);
      return done({});
    }
    case "set_order_diagnosis": {
      if (!perm(["master", "mechanic"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || ["issued", "cancelled"].includes(o.status)) return bad("Заказ не найден или уже закрыт.");
      await sql`UPDATE auto_orders SET diagnosis = ${String(body.diagnosis || "").slice(0, 1200)}, updated_at = now() WHERE id = ${o.id}`;
      await addOrderEventA(sql, o.id, actor, "Мастер добавил результаты диагностики");
      return done({});
    }
    case "receive_part": {
      if (!perm(["warehouse"])) return deny();
      const qty = Number(body.qty);
      if (!(qty > 0)) return bad("Укажите количество больше нуля.");
      const p = await getPart(body.partId); if (!p) return bad("Запчасть не найдена.");
      await sql`UPDATE auto_parts SET qty = qty + ${qty} WHERE id = ${p.id}`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${p.id}, 'receive', ${qty}, ${String(body.note || "Приёмка").slice(0, 200)}, ${actor.name})`;
      return done({});
    }
    case "writeoff_part": {
      if (!perm(["warehouse"])) return deny();
      const qty = Number(body.qty);
      if (!(qty > 0)) return bad("Укажите количество больше нуля.");
      const p = await getPart(body.partId); if (!p) return bad("Запчасть не найдена.");
      if (qty > num(p.qty) - num(p.reserved) + num(p.reserved)) return bad("Нельзя списать больше остатка.");
      if (qty > num(p.qty)) return bad(`Нельзя списать больше остатка (${p.qty} шт).`);
      await sql`UPDATE auto_parts SET qty = qty - ${qty} WHERE id = ${p.id}`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${p.id}, 'writeoff', ${-qty}, ${String(body.reason || "Списание").slice(0, 200)}, ${actor.name})`;
      return done({});
    }
    case "adjust_part": {
      if (!perm(["warehouse"])) return deny();
      const actual = Number(body.actualQty);
      if (!(actual >= 0)) return bad("Укажите фактическое количество.");
      const p = await getPart(body.partId); if (!p) return bad("Запчасть не найдена.");
      const delta = actual - num(p.qty);
      await sql`UPDATE auto_parts SET qty = ${actual} WHERE id = ${p.id}`;
      await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${p.id}, 'adjust', ${delta}, ${String(body.note || "Инвентаризация").slice(0, 200)}, ${actor.name})`;
      return done({});
    }
    case "create_purchase": {
      if (!perm(["warehouse"])) return deny();
      const [sup] = await sql`SELECT * FROM auto_suppliers WHERE id = ${body.supplierId} AND business_id = ${bid}`;
      if (!sup) return bad("Выберите поставщика.");
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return bad("Добавьте позиции в закупку.");
      const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM auto_purchase_orders WHERE business_id = ${bid}`;
      const number = "ZP-" + (309 + (cnt ? cnt.c : 0));
      const [po] = await sql`INSERT INTO auto_purchase_orders (business_id, supplier_id, number, status, created_by, expected_at) VALUES (${bid}, ${sup.id}, ${number}, 'draft', ${actor.id}, ${body.expectedAt ? new Date(body.expectedAt).toISOString() : null}) RETURNING id`;
      let total = 0;
      for (const raw of items) {
        const p = await getPart(raw.partId);
        if (!p) continue;
        const qty = Math.max(1, Number(raw.qty) || 1);
        const price = Number(raw.price) > 0 ? Number(raw.price) : num(p.purchase_price);
        total += price * qty;
        await sql`INSERT INTO auto_purchase_items (purchase_order_id, part_id, qty, price) VALUES (${po.id}, ${p.id}, ${qty}, ${price})`;
      }
      await sql`UPDATE auto_purchase_orders SET total = ${Math.round(total)} WHERE id = ${po.id}`;
      await addActivityA(sql, bid, actor, `${number}: закупка сформирована (${sup.name})`);
      return done({ purchaseId: po.id, number });
    }
    case "set_purchase_status": {
      if (!perm(["warehouse"])) return deny();
      const [po] = await sql`SELECT * FROM auto_purchase_orders WHERE id = ${body.purchaseId} AND business_id = ${bid}`;
      if (!po) return bad("Закупка не найдена.");
      const flow = { draft: ["sent", "cancelled"], sent: ["confirmed", "cancelled"], confirmed: ["transit", "cancelled"], transit: ["received"], received: [], cancelled: [] };
      const to = String(body.status || "");
      if (!(flow[po.status] || []).includes(to)) return bad(`Нельзя перевести закупку из «${po.status}» в «${to}».`);
      if (to === "received") {
        const items = await sql`SELECT * FROM auto_purchase_items WHERE purchase_order_id = ${po.id}`;
        for (const it of items) {
          await sql`UPDATE auto_parts SET qty = qty + ${it.qty}, purchase_price = ${it.price} WHERE id = ${it.part_id}`;
          await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${it.part_id}, 'receive', ${num(it.qty)}, ${"Поставка " + po.number}, ${actor.name})`;
        }
        await addActivityA(sql, bid, actor, `${po.number}: поставка принята на склад`);
      }
      await sql`UPDATE auto_purchase_orders SET status = ${to} WHERE id = ${po.id}`;
      return done({});
    }
    case "mark_notifications_read": {
      if (role === "client" && profile) await sql`UPDATE auto_notifications SET is_read = true WHERE client_id = ${profile.client_id} AND is_read = false`;
      else if (profile) await sql`UPDATE auto_notifications SET is_read = true WHERE staff_id = ${profile.id} AND is_read = false`;
      return done({});
    }
    default:
      return bad("Неизвестное действие.", 400);
  }
}

// BEAUTY operations: role-sliced state + appointments lifecycle, POS, stock, purchases.
import {
  BEAUTY_ROLES, BEAUTY_ROLE_LABELS, APPT_STATUSES,
  getStaffForRoleB, addActivityB, notifyStaffB, notifyClientB, resetBeauty,
} from "./_beauty.js";
import { track } from "./_db.js";

const num = (v) => Number(v || 0);
const minsAgo = (ts) => (ts ? Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)) : 0);
const FIN_ROLES = ["owner", "manager", "admin", "cashier"];

function bad(msg, status = 400) { return { status, payload: { ok: false, error: msg } }; }
function done(payload = {}) { return { status: 200, payload: { ok: true, ...payload } }; }

async function consumeMaterials(sql, bid, appt, actorName) {
  const existing = await sql`SELECT COUNT(*)::int AS c FROM bty_appt_materials WHERE appointment_id = ${appt.id}`;
  if (existing[0] && existing[0].c > 0) return false; // already consumed — double write-off impossible
  const [svc] = await sql`SELECT * FROM bty_services WHERE id = ${appt.service_id}`;
  if (!svc) return false;
  let mats = [];
  try { mats = JSON.parse(svc.materials || "[]"); } catch { mats = []; }
  for (const [sku, qty] of mats) {
    const [part] = await sql`SELECT * FROM bty_parts WHERE business_id = ${bid} AND sku = ${sku}`;
    if (!part) continue;
    const deduct = Math.min(num(qty), num(part.qty));
    if (deduct <= 0) continue;
    await sql`UPDATE bty_parts SET qty = qty - ${deduct} WHERE id = ${part.id}`;
    await sql`INSERT INTO bty_appt_materials (appointment_id, part_id, name, qty) VALUES (${appt.id}, ${part.id}, ${part.name}, ${deduct})`;
    await sql`INSERT INTO bty_movements (business_id, part_id, appointment_id, type, qty, note, actor)
      VALUES (${bid}, ${part.id}, ${appt.id}, 'consume', ${-deduct}, ${"Услуга: " + svc.name}, ${actorName})`;
  }
  return true;
}

async function slotConflict(sql, bid, masterId, startsAt, durationMin, excludeId) {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + durationMin * 60000);
  const rows = await sql`SELECT id FROM bty_appointments
    WHERE business_id = ${bid} AND master_id = ${masterId}
      AND status NOT IN ('cancelled', 'no_show')
      AND starts_at < ${end.toISOString()}
      AND (starts_at + make_interval(mins => duration_min)) > ${start.toISOString()}
    LIMIT 1`;
  const hit = rows[0] && (!excludeId || String(rows[0].id) !== String(excludeId));
  return !!hit;
}

export async function buildBeautyState(sql, biz, role, user) {
  const bid = biz.id;
  const profileStaff = await getStaffForRoleB(sql, bid, role);
  const isClient = role === "client";
  const myClientId = isClient ? (profileStaff ? profileStaff.client_id : null) : null;

  const FIN = FIN_ROLES.includes(role);
  const [clientsAll, staffRows, servicesRows, suppliers, apptRows, paymentsRows, partsRows, moveRowsPre, notifRowsPre, actRowsPre, poRowsPre, allApptsPre] = await Promise.all([
    sql`SELECT * FROM bty_clients WHERE business_id = ${bid} ORDER BY name`,
    sql`SELECT * FROM bty_staff WHERE business_id = ${bid} ORDER BY role, name`,
    sql`SELECT * FROM bty_services WHERE business_id = ${bid} AND active = true ORDER BY category, name`,
    sql`SELECT * FROM bty_suppliers WHERE business_id = ${bid} ORDER BY name`,
    isClient
      ? sql`SELECT * FROM bty_appointments WHERE business_id = ${bid} AND client_id = ${myClientId} ORDER BY starts_at DESC`
      : role === "master"
        ? sql`SELECT * FROM bty_appointments WHERE business_id = ${bid} AND master_id = ${profileStaff ? profileStaff.id : 0} ORDER BY starts_at`
        : role === "warehouse"
          ? Promise.resolve([])
          : sql`SELECT * FROM bty_appointments WHERE business_id = ${bid} ORDER BY starts_at`,
    FIN
      ? sql`SELECT * FROM bty_payments WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 300`
      : isClient
        ? sql`SELECT * FROM bty_payments WHERE business_id = ${bid} AND client_id = ${myClientId} ORDER BY created_at DESC LIMIT 100`
        : Promise.resolve([]),
    isClient ? Promise.resolve([]) : sql`SELECT * FROM bty_parts WHERE business_id = ${bid} ORDER BY category, name`,
    !isClient && role !== "cashier" ? sql`SELECT * FROM bty_movements WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 120` : Promise.resolve([]),
    isClient
      ? sql`SELECT * FROM bty_notifications WHERE business_id = ${bid} AND client_id = ${myClientId} ORDER BY created_at DESC LIMIT 60`
      : sql`SELECT * FROM bty_notifications WHERE business_id = ${bid} AND staff_id = ${profileStaff ? profileStaff.id : 0} ORDER BY created_at DESC LIMIT 60`,
    role === "client" || role === "warehouse" ? Promise.resolve([]) : sql`SELECT * FROM bty_activity WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 25`,
    ["owner", "manager", "warehouse"].includes(role) ? sql`SELECT * FROM bty_purchase_orders WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 30` : Promise.resolve([]),
    FIN ? sql`SELECT * FROM bty_appointments WHERE business_id = ${bid}` : Promise.resolve([]),
  ]);
  const clientById = Object.fromEntries(clientsAll.map((c) => [String(c.id), c]));
  const staffById = Object.fromEntries(staffRows.map((s2) => [String(s2.id), s2]));
  const serviceById = Object.fromEntries(servicesRows.map((s) => [String(s.id), s]));
  const paidByAppt = {};
  const tipsByAppt = {};
  for (const p of paymentsRows) {
    const key = String(p.appointment_id);
    if (p.type === "tip") tipsByAppt[key] = (tipsByAppt[key] || 0) + num(p.amount);
    else if (p.appointment_id) paidByAppt[key] = (paidByAppt[key] || 0) + num(p.amount);
  }
  const appointments = apptRows.map((a) => {
    const svc = serviceById[String(a.service_id)];
    const paid = paidByAppt[String(a.id)] || 0;
    return {
      id: a.id, clientId: a.client_id, clientName: clientById[String(a.client_id)]?.name || "—",
      serviceId: a.service_id, serviceName: svc ? svc.name : "—", serviceCategory: svc ? svc.category : "",
      masterId: a.master_id, masterName: staffById[String(a.master_id)]?.name || "—",
      masterColor: staffById[String(a.master_id)]?.color || "#8C6D5A",
      startsAt: a.starts_at, duration: a.duration_min, price: num(a.price), status: a.status,
      comment: a.comment || "", prepayment: num(a.prepayment),
      paid: Math.round(paid * 100) / 100, balance: Math.max(0, Math.round((num(a.price) - paid) * 100) / 100),
      tip: tipsByAppt[String(a.id)] || 0, mins: minsAgo(a.starts_at),
    };
  });
  const supplierById = Object.fromEntries(suppliers.map((s) => [String(s.id), s]));
  const parts = partsRows.map((p) => ({
    id: p.id, sku: p.sku, barcode: p.barcode, name: p.name, category: p.category, brand: p.brand, unit: p.unit,
    qty: num(p.qty), minQty: num(p.min_qty), low: num(p.qty) < num(p.min_qty),
    purchasePrice: role === "master" ? null : num(p.purchase_price), salePrice: num(p.sale_price),
    supplierId: p.supplier_id, supplierName: supplierById[String(p.supplier_id)]?.name || "—", location: p.location,
  }));
  const partById = Object.fromEntries(parts.map((p) => [String(p.id), p]));

  let purchases = [];
  if (["owner", "manager", "warehouse"].includes(role)) {
    const poRows = poRowsPre;
    const itemRows = poRows.length ? await sql`SELECT * FROM bty_purchase_items WHERE purchase_order_id = ANY(${poRows.map((x) => x.id)}::bigint[])` : [];
    const itemsByPo = {};
    for (const it of itemRows) (itemsByPo[String(it.purchase_order_id)] ||= []).push(it);
    purchases = poRows.map((po) => ({
      id: po.id, number: po.number, status: po.status, total: num(po.total), expectedAt: po.expected_at,
      supplierName: supplierById[String(po.supplier_id)]?.name || "—", mins: minsAgo(po.created_at),
      items: (itemsByPo[String(po.id)] || []).map((it) => ({
        name: partById[String(it.part_id)]?.name || "—", qty: num(it.qty), price: num(it.price),
      })),
    }));
  }

  let movements = [];
  if (!isClient && role !== "cashier") {
    movements = moveRowsPre.map((m) => ({
      id: m.id, partId: m.part_id, name: partById[String(m.part_id)]?.name || "—", type: m.type,
      qty: num(m.qty), note: m.note, actor: m.actor, mins: minsAgo(m.created_at),
    }));
    if (role === "master") {
      const ownApptIds = new Set(apptRows.map((a) => String(a.id)));
      movements = movements.filter((m) => !m.appointment_id || ownApptIds.has(String(m.appointment_id)));
    }
  }

  let clients = clientsAll.map((c) => ({
    id: c.id, name: c.name, phone: c.phone, email: c.email, birthday: c.birthday,
    discount: c.discount_pct, bonuses: c.bonus_balance, notes: c.notes, mins: minsAgo(c.created_at), createdAt: c.created_at,
  }));
  if (isClient) clients = clients.filter((c) => String(c.id) === String(myClientId));
  if (role === "master") {
    const ownClientIds = new Set(apptRows.map((a) => String(a.client_id)));
    clients = clients.filter((c) => ownClientIds.has(String(c.id)));
  }
  if (role === "warehouse") clients = [];

  const staff = staffRows
    .filter((s) => !isClient || s.role === "master")
    .map((s) => ({
      id: s.id, role: s.role, roleLabel: BEAUTY_ROLE_LABELS[s.role] || s.role, name: s.name, color: s.color,
      clientId: s.client_id, specialization: s.specialization, commissionPct: num(s.commission_pct),
      cats: (s.cats || "").split(",").filter(Boolean),
    }));

  const services = servicesRows.map((s) => {
    let mats = [];
    try { mats = JSON.parse(s.materials || "[]"); } catch { mats = []; }
    return {
      id: s.id, name: s.name, category: s.category, price: num(s.price), duration: s.duration_min,
      description: s.description, materials: mats.map(([sku, qty]) => ({ sku, qty, name: partBySkuName(parts, sku) })),
      masters: staff.filter((m) => m.role === "master" && m.cats.includes(s.category)).map((m) => m.name),
    };
  });
  function partBySkuName(list, sku) { const p = list.find((x) => x.sku === sku); return p ? p.name : sku; }

  const notifRows = notifRowsPre;
  const notifications = notifRows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, isRead: n.is_read, mins: minsAgo(n.created_at) }));

  const payments = paymentsRows.map((p) => ({
    id: p.id, appointmentId: p.appointment_id, partId: p.part_id, clientId: p.client_id,
    clientName: clientById[String(p.client_id)]?.name || "—",
    label: p.part_id ? (partById[String(p.part_id)]?.name || "Товар") : (appointments.find((a) => String(a.id) === String(p.appointment_id))?.serviceName || "Услуга"),
    amount: num(p.amount), method: p.method, type: p.type, mins: minsAgo(p.created_at),
  }));

  const activity = (role === "client" || role === "warehouse")
    ? []
    : actRowsPre.map((a) => ({
        actor: a.actor_name, role: a.actor_role, text: a.text, mins: minsAgo(a.created_at),
      }));

  let stats = null;
  if (FIN_ROLES.includes(role)) {
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const revToday = paymentsRows.filter((p) => p.type !== "refund" && new Date(p.created_at).getTime() >= dayStart).reduce((a, p) => a + num(p.amount), 0);
    const monthPays = paymentsRows.filter((p) => p.type !== "refund" && new Date(p.created_at).getTime() >= monthStart);
    const revenueMonth = monthPays.reduce((a, p) => a + num(p.amount), 0);
    const allAppts = allApptsPre;
    const completed = allAppts.filter((a) => a.status === "done");
    const todayAppts = allAppts.filter((a) => new Date(a.starts_at).getTime() >= dayStart && new Date(a.starts_at).getTime() < dayStart + 86400000);
    const newClients30 = clientsAll.filter((c) => new Date(c.created_at).getTime() >= Date.now() - 30 * 86400000).length;
    const visitsByClient = {};
    completed.forEach((a) => { visitsByClient[String(a.client_id)] = (visitsByClient[String(a.client_id)] || 0) + 1; });
    const withVisits = Object.keys(visitsByClient).length;
    const repeatCount = Object.values(visitsByClient).filter((v) => v > 1).length;
    const salesByDay = [];
    for (let i = 6; i >= 0; i--) {
      const d0 = new Date(dayStart - i * 86400000);
      const sum = paymentsRows.filter((p) => p.type !== "refund" && new Date(p.created_at).getTime() >= d0.getTime() && new Date(p.created_at).getTime() < d0.getTime() + 86400000).reduce((a, p) => a + num(p.amount), 0);
      salesByDay.push({ label: d0.toLocaleDateString("ru-RU", { weekday: "short" }), sum: Math.round(sum) });
    }
    const hoursLoad = [];
    for (let h = 9; h <= 20; h++) hoursLoad.push({ hour: h, count: allAppts.filter((a) => a.status !== "cancelled" && new Date(a.starts_at).getHours() === h).length });
    const svcCount = {};
    completed.forEach((a) => { const sname = serviceById[String(a.service_id)]?.name || "—"; svcCount[sname] = (svcCount[sname] || 0) + 1; });
    const popularServices = Object.entries(svcCount).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([name, count]) => ({ name, count }));
    const mastersStats = staffRows.filter((s) => s.role === "master").map((m) => {
      const mine = completed.filter((a) => String(a.master_id) === String(m.id));
      const revenue = mine.reduce((a, x) => a + num(x.price), 0);
      const tips = paymentsRows.filter((p) => p.type === "tip" && String(p.master_id) === String(m.id)).reduce((a, p) => a + num(p.amount), 0);
      return {
        id: m.id, name: m.name, color: m.color, specialization: m.specialization,
        todayAppts: todayAppts.filter((a) => String(a.master_id) === String(m.id)).length,
        doneCount: mine.length, revenue: Math.round(revenue),
        commission: Math.round(revenue * num(m.commission_pct) / 100), tips: Math.round(tips),
        busy: todayAppts.some((a) => String(a.master_id) === String(m.id) && ["arrived", "in_progress"].includes(a.status)),
      };
    });
    const byType = (t) => Math.round(paymentsRows.filter((p) => p.type === t).reduce((a, p) => a + num(p.amount), 0));
    stats = {
      revenueToday: Math.round(revToday), revenueMonth: Math.round(revenueMonth),
      bookingsToday: todayAppts.length, completedToday: todayAppts.filter((a) => a.status === "done").length,
      completedTotal: completed.length, avgCheck: completed.length ? Math.round(revenueMonth / Math.max(1, monthPays.filter((p) => p.type === "service").length || completed.length)) : 0,
      newClients30, cancelledTotal: allAppts.filter((a) => a.status === "cancelled").length,
      repeatShare: withVisits ? Math.round(repeatCount / withVisits * 100) : 0,
      salesByDay, hoursLoad, popularServices, masters: mastersStats,
      servicesRevenue: byType("service"), productsRevenue: byType("product"), tipsTotal: byType("tip"), prepaymentsTotal: byType("prepayment"),
      debtCount: completed.filter((a) => {
        const paid = paymentsRows.filter((p) => String(p.appointment_id) === String(a.id) && ["service", "prepayment"].includes(p.type)).reduce((x, p) => x + num(p.amount), 0);
        return paid < num(a.price);
      }).length,
      lowParts: parts.filter((p) => p.low).length,
      stockValue: Math.round(parts.reduce((a, p) => a + p.qty * (p.purchasePrice || 0), 0)),
      freeMastersToday: mastersStats.filter((m) => m.todayAppts === 0).length, mastersTotal: mastersStats.length,
    };
  }

  const profile = isClient
    ? { id: null, role: "client", name: profileStaff ? profileStaff.name : "Клиент", color: profileStaff ? profileStaff.color : "#C08A5C", clientId: myClientId }
    : profileStaff
      ? { id: profileStaff.id, role: profileStaff.role, name: profileStaff.name, color: profileStaff.color, clientId: profileStaff.client_id, specialization: profileStaff.specialization, commissionPct: num(profileStaff.commission_pct) }
      : null;

  return {
    ok: true,
    user: { id: user.id, email: user.email, isGuest: !!user.is_guest, demoRole: role },
    business: { id: biz.id, name: biz.name },
    profile, clients, staff, services, appointments, payments, parts,
    suppliers: ["owner", "manager", "warehouse"].includes(role) ? suppliers.map((s) => ({ id: s.id, name: s.name, contact: s.contact_person, phone: s.phone, deliveryDays: s.delivery_days })) : [],
    purchases, movements, notifications,
    unread: notifications.filter((n) => !n.isRead).length,
    activity, stats,
    categories: [...new Set(servicesRows.map((s) => s.category))],
  };
}

export async function handleBeautyAction(sql, { biz, role, profile, user, workspaceId, body }) {
  const bid = biz.id;
  const actor = profile || { name: "Клиент", role };
  const can = (roles) => roles.includes(role) || role === "owner" || role === "manager";
  const getAppt = async (id) => (await sql`SELECT * FROM bty_appointments WHERE id = ${id} AND business_id = ${bid}`)[0];
  const getPart = async (id) => (await sql`SELECT * FROM bty_parts WHERE id = ${id} AND business_id = ${bid}`)[0];

  try {
    switch (body.action) {
      case "set_role": {
        if (!BEAUTY_ROLES.includes(body.role)) return bad("Неизвестная роль.");
        await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${user.id}`;
        await track(sql, user.id, workspaceId, "role_switch", "beauty", { role: body.role }).catch(() => {});
        return done({ role: body.role });
      }
      case "reset_beauty": {
        const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${workspaceId}`;
        if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
        await resetBeauty(sql, workspaceId);
        await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${workspaceId}`;
        return done({});
      }
      case "create_client": {
        if (!can(["admin", "cashier"])) return bad("Недостаточно прав для создания клиента.", 403);
        const name = String(body.name || "").trim();
        if (!name) return bad("Укажите имя клиента.");
        const [row] = await sql`INSERT INTO bty_clients (business_id, name, phone, email, birthday, discount_pct, notes)
          VALUES (${bid}, ${name}, ${String(body.phone || "")}, ${String(body.email || "")}, ${String(body.birthday || "")}, ${Math.min(30, Math.max(0, parseInt(body.discountPct || 0) || 0))}, ${String(body.notes || "")}) RETURNING id`;
        await addActivityB(sql, bid, actor, "Добавлен клиент: " + name);
        return done({ clientId: row.id });
      }
      case "create_appointment": {
        const isClient = role === "client";
        if (!isClient && !can(["admin"])) return bad("Недостаточно прав для записи.", 403);
        const clientId = isClient ? (profile.client_id || profile.clientId) : body.clientId;
        const [svc] = await sql`SELECT * FROM bty_services WHERE id = ${body.serviceId} AND business_id = ${bid}`;
        if (!svc) return bad("Услуга не найдена.");
        const [client] = await sql`SELECT * FROM bty_clients WHERE id = ${clientId} AND business_id = ${bid}`;
        if (!client) return bad("Клиент не найден.");
        let masterId = body.masterId;
        if (!masterId) {
          const pool = await sql`SELECT * FROM bty_staff WHERE business_id = ${bid} AND role = 'master' AND cats LIKE ${"%" + svc.category + "%"} ORDER BY id`;
          masterId = pool[0] ? pool[0].id : null;
        }
        if (!masterId) return bad("Нет мастера для этой услуги.");
        const master = (await sql`SELECT * FROM bty_staff WHERE id = ${masterId} AND business_id = ${bid}`)[0];
        if (!master) return bad("Мастер не найден.");
        if ((master.cats || "").split(",").filter(Boolean).length && !(master.cats || "").split(",").includes(svc.category)) {
          return bad(master.name + " не выполняет услугу «" + svc.category + "». Выберите другого мастера.");
        }
        const startsAt = new Date(body.startsAt);
        if (isNaN(startsAt)) return bad("Укажите корректные дату и время.");
        if (await slotConflict(sql, bid, masterId, startsAt, svc.duration_min, null)) {
          return bad("Мастер занят в это время. Выберите другое время или мастера.");
        }
        const price = Math.round(num(svc.price) * (1 - num(client.discount_pct) / 100));
        const [row] = await sql`INSERT INTO bty_appointments (business_id, client_id, service_id, master_id, starts_at, duration_min, price, status, comment, prepayment)
          VALUES (${bid}, ${clientId}, ${svc.id}, ${masterId}, ${startsAt.toISOString()}, ${svc.duration_min}, ${price}, 'new', ${String(body.comment || "")}, ${Math.max(0, num(body.prepayment || 0))}) RETURNING id`;
        await notifyStaffB(sql, bid, "admin", "appt_new", "Новая запись", client.name + " · " + svc.name + " · " + startsAt.toLocaleString("ru-RU"));
        await sql`INSERT INTO bty_notifications (business_id, staff_id, type, title, body) VALUES (${bid}, ${masterId}, 'appt_new', 'Новая запись', ${client.name + " · " + svc.name + " · " + startsAt.toLocaleString("ru-RU")})`;
        await addActivityB(sql, bid, actor, "Создана запись: " + client.name + " · " + svc.name);
        return done({ appointmentId: row.id });
      }
      case "set_appointment_status": {
        const appt = await getAppt(body.appointmentId);
        if (!appt) return bad("Запись не найдена.");
        const isOwnMaster = role === "master" && profile && String(appt.master_id) === String(profile.id);
        if (!can(["admin", "cashier"]) && !isOwnMaster) return bad("Недостаточно прав для изменения записи.", 403);
        const allowed = {
          new: ["confirmed", "cancelled"],
          confirmed: ["arrived", "cancelled", "no_show"],
          arrived: ["in_progress", "cancelled"],
          in_progress: ["done"],
          done: [], cancelled: [], no_show: [],
        };
        if (!(allowed[appt.status] || []).includes(body.status)) return bad("Нельзя перевести запись из статуса «" + appt.status + "» в «" + body.status + "».");
        await sql`UPDATE bty_appointments SET status = ${body.status}, updated_at = now() WHERE id = ${appt.id}`;
        const [svc] = await sql`SELECT name FROM bty_services WHERE id = ${appt.service_id}`;
        const labels = { confirmed: "подтверждена", arrived: "клиент пришёл", in_progress: "процедура началась", done: "завершена", cancelled: "отменена", no_show: "отмечена неявка" };
        if (body.status === "arrived" && appt.master_id) {
          await sql`INSERT INTO bty_notifications (business_id, staff_id, type, title, body) VALUES (${bid}, ${appt.master_id}, 'appt_arrived', 'Клиент пришёл', ${svc ? svc.name : ""})`;
        }
        if (body.status === "done") {
          await consumeMaterials(sql, bid, appt, actor.name);
          await notifyClientB(sql, bid, appt.client_id, "appt_done", "Спасибо за визит!", "Услуга «" + (svc ? svc.name : "") + "» завершена. Будем рады видеть вас снова — запись на следующий визит доступна в приложении.");
        }
        if (body.status === "cancelled") {
          if (appt.master_id) await sql`INSERT INTO bty_notifications (business_id, staff_id, type, title, body) VALUES (${bid}, ${appt.master_id}, 'appt_cancelled', 'Запись отменена', ${svc ? svc.name : ""})`;
          await notifyClientB(sql, bid, appt.client_id, "appt_cancelled", "Запись отменена", "Ваша запись «" + (svc ? svc.name : "") + "» отменена. Выберите другое время в приложении.");
        }
        await addActivityB(sql, bid, actor, "Запись: " + (labels[body.status] || body.status) + " (" + (svc ? svc.name : "") + ")");
        return done({ status: body.status });
      }
      case "reschedule_appointment": {
        const appt = await getAppt(body.appointmentId);
        if (!appt) return bad("Запись не найдена.");
        if (role === "client" && String(appt.client_id) !== String(profile.client_id || profile.clientId)) return bad("Это не ваша запись.", 403);
        if (!can(["admin"]) && role !== "client") return bad("Недостаточно прав для переноса.", 403);
        if (["done", "cancelled", "no_show"].includes(appt.status)) return bad("Завершённую запись перенести нельзя.");
        const startsAt = new Date(body.startsAt);
        if (isNaN(startsAt)) return bad("Укажите корректные дату и время.");
        if (await slotConflict(sql, bid, appt.master_id, startsAt, appt.duration_min, appt.id)) return bad("Мастер занят в это время. Выберите другое время.");
        await sql`UPDATE bty_appointments SET starts_at = ${startsAt.toISOString()}, updated_at = now() WHERE id = ${appt.id}`;
        await addActivityB(sql, bid, actor, "Запись перенесена на " + startsAt.toLocaleString("ru-RU"));
        return done({});
      }
      case "set_appointment_comment": {
        const appt = await getAppt(body.appointmentId);
        if (!appt) return bad("Запись не найдена.");
        const isOwnMaster = role === "master" && profile && String(appt.master_id) === String(profile.id);
        if (!can(["admin"]) && !isOwnMaster) return bad("Недостаточно прав.", 403);
        await sql`UPDATE bty_appointments SET comment = ${String(body.comment || "").slice(0, 1000)}, updated_at = now() WHERE id = ${appt.id}`;
        return done({});
      }
      case "add_payment": {
        if (!can(["cashier", "admin"])) return bad("Оплату принимает кассир или администратор.", 403);
        const appt = await getAppt(body.appointmentId);
        if (!appt) return bad("Запись не найдена.");
        if (appt.status === "cancelled" || appt.status === "no_show") return bad("По отменённой записи оплата не принимается.");
        const amount = num(body.amount);
        const tip = Math.max(0, num(body.tip || 0));
        if (!(amount > 0)) return bad("Укажите сумму больше нуля.");
        const paidRows = await sql`SELECT COALESCE(SUM(amount),0) AS s FROM bty_payments WHERE appointment_id = ${appt.id} AND type IN ('service','prepayment')`;
        const due = Math.round((num(appt.price) - num(paidRows[0].s)) * 100) / 100;
        if (amount > due + 0.001) return bad("К оплате осталось " + due.toLocaleString("ru-RU") + " ₽. Сумма превышает остаток.");
        const prevCount = (await sql`SELECT COUNT(*)::int AS c FROM bty_payments WHERE appointment_id = ${appt.id} AND type = 'service'`)[0].c;
        await sql`INSERT INTO bty_payments (business_id, appointment_id, client_id, master_id, amount, method, type)
          VALUES (${bid}, ${appt.id}, ${appt.client_id}, ${appt.master_id}, ${amount}, ${["cash", "card", "split"].includes(body.method) ? body.method : "card"}, 'service')`;
        if (tip > 0) {
          await sql`INSERT INTO bty_payments (business_id, appointment_id, client_id, master_id, amount, method, type)
            VALUES (${bid}, ${appt.id}, ${appt.client_id}, ${appt.master_id}, ${tip}, ${["cash", "card", "split"].includes(body.method) ? body.method : "card"}, 'tip')`;
        }
        if (prevCount === 0 && amount >= due - 0.001) {
          await sql`UPDATE bty_clients SET bonus_balance = bonus_balance + ${Math.floor(num(appt.price) * 0.05)} WHERE id = ${appt.client_id}`;
        }
        await notifyClientB(sql, bid, appt.client_id, "payment_done", "Оплата принята", "Спасибо! Ваша запись полностью оплачена.");
        await addActivityB(sql, bid, actor, "Принята оплата " + amount.toLocaleString("ru-RU") + " ₽" + (tip ? " + чаевые " + tip.toLocaleString("ru-RU") + " ₽" : ""));
        return done({});
      }
      case "pos_sale": {
        if (!can(["cashier", "admin"])) return bad("Продажи оформляет кассир или администратор.", 403);
        const part = await getPart(body.partId);
        if (!part) return bad("Товар не найден.");
        const qty = num(body.qty || 1);
        if (!(qty > 0)) return bad("Укажите количество больше нуля.");
        if (qty > num(part.qty)) return bad("На складе только " + num(part.qty) + " шт. Отрицательные остатки запрещены.");
        await sql`UPDATE bty_parts SET qty = qty - ${qty} WHERE id = ${part.id}`;
        await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${part.id}, 'sale', ${-qty}, 'Продажа в кассе', ${actor.name})`;
        const [pay] = await sql`INSERT INTO bty_payments (business_id, part_id, client_id, amount, method, type)
          VALUES (${bid}, ${part.id}, ${body.clientId || null}, ${num(part.sale_price) * qty}, ${["cash", "card", "split"].includes(body.method) ? body.method : "card"}, 'product') RETURNING id`;
        return done({ paymentId: pay.id, total: num(part.sale_price) * qty });
      }
      case "receive_part": {
        if (!can(["warehouse"])) return bad("Недостаточно прав.", 403);
        const part = await getPart(body.partId);
        if (!part) return bad("Товар не найден.");
        const qty = num(body.qty);
        if (!(qty > 0)) return bad("Укажите количество больше нуля.");
        await sql`UPDATE bty_parts SET qty = qty + ${qty} WHERE id = ${part.id}`;
        await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${part.id}, 'receive', ${qty}, ${String(body.note || "Приёмка")}, ${actor.name})`;
        return done({});
      }
      case "writeoff_part": {
        if (!can(["warehouse"])) return bad("Недостаточно прав.", 403);
        const part = await getPart(body.partId);
        if (!part) return bad("Товар не найден.");
        const qty = num(body.qty);
        if (!(qty > 0)) return bad("Укажите количество больше нуля.");
        if (qty > num(part.qty)) return bad("Нельзя списать больше, чем на складе (" + num(part.qty) + " шт).");
        await sql`UPDATE bty_parts SET qty = qty - ${qty} WHERE id = ${part.id}`;
        await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${part.id}, 'writeoff', ${-qty}, ${String(body.reason || "Списание")}, ${actor.name})`;
        return done({});
      }
      case "adjust_part": {
        if (!can(["warehouse"])) return bad("Недостаточно прав.", 403);
        const part = await getPart(body.partId);
        if (!part) return bad("Товар не найден.");
        const actual = num(body.actualQty);
        if (actual < 0) return bad("Количество не может быть отрицательным.");
        const delta = actual - num(part.qty);
        await sql`UPDATE bty_parts SET qty = ${actual} WHERE id = ${part.id}`;
        await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${part.id}, 'adjust', ${delta}, ${String(body.note || "Инвентаризация")}, ${actor.name})`;
        return done({});
      }
      case "create_purchase": {
        if (!can(["warehouse"])) return bad("Недостаточно прав.", 403);
        const items = Array.isArray(body.items) ? body.items : [];
        if (!items.length) return bad("Добавьте хотя бы одну позицию.");
        const [po] = await sql`INSERT INTO bty_purchase_orders (business_id, supplier_id, number, status, total, created_by)
          VALUES (${bid}, ${body.supplierId}, ${"ZP-B" + (400 + Math.floor(Math.random() * 400))}, 'draft', 0, ${profile ? profile.id : null}) RETURNING id, number`;
        let total = 0;
        await Promise.all(items.map(async (it) => {
          const part = await getPart(it.partId);
          if (!part) return;
          total += num(it.qty) * num(it.price);
          await sql`INSERT INTO bty_purchase_items (purchase_order_id, part_id, qty, price) VALUES (${po.id}, ${part.id}, ${num(it.qty)}, ${num(it.price)})`;
        }));
        await sql`UPDATE bty_purchase_orders SET total = ${Math.round(total)} WHERE id = ${po.id}`;
        return done({ purchaseId: po.id, number: po.number });
      }
      case "set_purchase_status": {
        if (!can(["warehouse"])) return bad("Недостаточно прав.", 403);
        const [po] = await sql`SELECT * FROM bty_purchase_orders WHERE id = ${body.purchaseId} AND business_id = ${bid}`;
        if (!po) return bad("Закупка не найдена.");
        const allowed = { draft: ["sent", "cancelled"], sent: ["confirmed", "cancelled"], confirmed: ["transit", "cancelled"], transit: ["received"], received: [], cancelled: [] };
        if (!(allowed[po.status] || []).includes(body.status)) return bad("Нельзя перевести закупку из статуса «" + po.status + "» в «" + body.status + "».");
        await sql`UPDATE bty_purchase_orders SET status = ${body.status} WHERE id = ${po.id}`;
        if (body.status === "received") {
          const items = await sql`SELECT * FROM bty_purchase_items WHERE purchase_order_id = ${po.id}`;
          await Promise.all(items.map(async (it) => {
            if (!it.part_id) return;
            await sql`UPDATE bty_parts SET qty = qty + ${num(it.qty)} WHERE id = ${it.part_id}`;
            await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor) VALUES (${bid}, ${it.part_id}, 'receive', ${num(it.qty)}, ${"Поставка " + po.number}, ${actor.name})`;
          }));
        }
        return done({});
      }
      case "mark_notifications_read": {
        if (role === "client") await sql`UPDATE bty_notifications SET is_read = true WHERE business_id = ${bid} AND client_id = ${profile.client_id || profile.clientId}`;
        else if (profile) await sql`UPDATE bty_notifications SET is_read = true WHERE business_id = ${bid} AND staff_id = ${profile.id}`;
        return done({});
      }
      default:
        return bad("Неизвестное действие.", 400);
    }
  } catch (e) {
    console.error("beauty action failed:", body && body.action, e.message);
    return bad("Не удалось выполнить действие. Попробуйте ещё раз.", 500);
  }
}

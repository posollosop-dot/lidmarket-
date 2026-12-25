// RESTO FLOW demo state: everything the six role interfaces need, in one
// server-side role slice. Auth + workspace isolation come from _db.js.
import {
  getSql, sendJson, getAuthUser,
} from "../lib/_db.js";
import {
  ensureResto, getStaffForRole, RESTO_ROLES, ROLE_LABELS_R,
} from "../lib/_resto.js";

const LEGACY_MAP = { owner: "manager", admin: "host", teacher: "waiter", student: "cashier", sales: "waiter", warehouse: "storekeeper", purchaser: "storekeeper", picker: "cook", mechanic: "cook", master: "storekeeper", admin: "manager", client: "cashier" };
const minsAgo = (ts) => (ts ? Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)) : 0);
const num = (v) => Number(v || 0);

export default async function handler(req, res) {
  if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    if (new URL(req.url, "http://x").searchParams.get("warm")) { await sql`SELECT 1`; return sendJson(res, 200, { ok: true, warm: true }); }
    const auth = await getAuthUser(req);
    if (!auth) return sendJson(res, 401, { ok: false, error: "Вы не вошли." });
    const role = RESTO_ROLES.includes(auth.user.demo_role)
      ? auth.user.demo_role
      : (LEGACY_MAP[auth.user.demo_role] || "manager");
    const restaurant = await ensureResto(sql, auth.workspace.id);
    const rid = restaurant.id;
    const profile = await getStaffForRole(sql, rid, role);

    // Month-end accounting export: payments + sold items for ?export=1&month=YYYY-MM
    const url = new URL(req.url, "http://x");
    if (url.searchParams.get("export")) {
      const monthRaw = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthRaw) ? monthRaw : new Date().toISOString().slice(0, 7);
      const start = month + "-01";
      const [yy, mm] = month.split("-").map(Number);
      const next = new Date(Date.UTC(yy, mm, 1)).toISOString().slice(0, 10);
      const [payRows, itemRows] = await Promise.all([
        sql`SELECT p.created_at, p.amount, p.method, o.number AS order_number, t.label AS table_label, s.name AS waiter_name
            FROM resto_payments p
            LEFT JOIN resto_orders o ON o.id = p.order_id
            LEFT JOIN resto_tables t ON t.id = o.table_id
            LEFT JOIN resto_staff s ON s.id = o.waiter_id
            WHERE p.restaurant_id = ${rid} AND p.created_at >= ${start} AND p.created_at < ${next}
            ORDER BY p.created_at`,
        sql`SELECT oi.created_at, o.number AS order_number, t.label AS table_label, s.name AS waiter_name,
                   oi.name, oi.qty, oi.price, oi.station, mi.category
            FROM resto_order_items oi
            JOIN resto_orders o ON o.id = oi.order_id
            LEFT JOIN resto_tables t ON t.id = o.table_id
            LEFT JOIN resto_staff s ON s.id = o.waiter_id
            LEFT JOIN resto_menu_items mi ON mi.id = oi.menu_item_id
            WHERE o.restaurant_id = ${rid} AND oi.created_at >= ${start} AND oi.created_at < ${next}
            ORDER BY oi.created_at`,
      ]);
      return sendJson(res, 200, {
        ok: true, month,
        payments: payRows.map((x) => ({ date: String(x.created_at), amount: num(x.amount), method: x.method, order: x.order_number || "", table: x.table_label || "", waiter: x.waiter_name || "" })),
        items: itemRows.map((x) => ({ date: String(x.created_at), order: x.order_number || "", table: x.table_label || "", waiter: x.waiter_name || "", dish: x.name, qty: num(x.qty), price: num(x.price), station: x.station || "", category: x.category || "" })),
      });
    }

    const todayText = new Date().toISOString().slice(0, 10);
    const [staffRows, orderRows, itemRows, tableRows, menuRows, recipeRows, ingRows, movementRows, chatRows, annRows, payRows, bookingRows, shiftRows, activityRows, notifRowsRaw, ordersTodayRows, closedTodayRows, popRows] = await Promise.all([
      sql`SELECT * FROM resto_staff WHERE restaurant_id = ${rid} ORDER BY id`,
      sql`SELECT * FROM resto_orders WHERE restaurant_id = ${rid} AND status != 'closed' ORDER BY created_at DESC`,
      sql`SELECT oi.* FROM resto_order_items oi JOIN resto_orders o ON o.id = oi.order_id WHERE o.restaurant_id = ${rid} ORDER BY oi.created_at`,
      sql`SELECT * FROM resto_tables WHERE restaurant_id = ${rid} ORDER BY CAST(label AS INT)`,
      sql`SELECT * FROM resto_menu_items WHERE restaurant_id = ${rid} ORDER BY category, name`,
      sql`SELECT r.menu_item_id, r.qty, i.name AS ing_name, i.unit FROM resto_recipe_lines r JOIN resto_ingredients i ON i.id = r.ingredient_id WHERE i.restaurant_id = ${rid}`,
      sql`SELECT * FROM resto_ingredients WHERE restaurant_id = ${rid} ORDER BY name`,
      sql`SELECT mv.*, i.name AS ing_name FROM resto_movements mv JOIN resto_ingredients i ON i.id = mv.ingredient_id WHERE mv.restaurant_id = ${rid} ORDER BY mv.created_at DESC LIMIT 18`,
      sql`SELECT * FROM resto_chat WHERE restaurant_id = ${rid} ORDER BY created_at ASC`,
      sql`SELECT * FROM resto_announcements WHERE restaurant_id = ${rid} ORDER BY created_at DESC LIMIT 10`,
      sql`SELECT * FROM resto_payments WHERE restaurant_id = ${rid} AND created_at >= CURRENT_DATE ORDER BY created_at DESC`,
      sql`SELECT * FROM resto_bookings WHERE restaurant_id = ${rid} ORDER BY time_text`,
      sql`SELECT * FROM resto_shifts WHERE restaurant_id = ${rid} AND date_text = ${todayText} ORDER BY id`,
      sql`SELECT * FROM resto_activity WHERE restaurant_id = ${rid} ORDER BY created_at DESC LIMIT 25`,
      profile ? sql`SELECT * FROM resto_notifications WHERE staff_id = ${profile.id} ORDER BY created_at DESC LIMIT 50` : Promise.resolve([]),
      sql`SELECT COUNT(*)::int AS c FROM resto_orders WHERE restaurant_id = ${rid} AND created_at >= CURRENT_DATE`,
      sql`SELECT COUNT(*)::int AS c FROM resto_orders WHERE restaurant_id = ${rid} AND status = 'closed' AND closed_at >= CURRENT_DATE`,
      sql`SELECT name, SUM(qty)::int AS q, SUM(qty * price)::int AS rev FROM resto_order_items WHERE order_id IN (SELECT id FROM resto_orders WHERE restaurant_id = ${rid}) GROUP BY name ORDER BY q DESC LIMIT 5`,
    ]);
    const staffById = Object.fromEntries(staffRows.map((s) => [String(s.id), s]));
    const itemsByOrder = {};
    for (const it of itemRows) {
      (itemsByOrder[o_idKey(it)] ||= []).push({
        id: it.id, menuItemId: it.menu_item_id, name: it.name, price: it.price, qty: it.qty,
        comment: it.comment, station: it.station, status: it.status,
        mins: minsAgo(it.created_at), readyMins: minsAgo(it.ready_at),
      });
    }
    function o_idKey(it) { return String(it.order_id); }
    const orders = orderRows.map((o) => {
      const items = itemsByOrder[String(o.id)] || [];
      return {
        id: o.id, number: o.number, tableId: o.table_id, status: o.status, guests: o.guests,
        comment: o.comment, waiterId: o.waiter_id,
        waiterName: o.waiter_id ? (staffById[String(o.waiter_id)] || {}).name || "" : "",
        mins: minsAgo(o.created_at),
        total: items.reduce((a, i) => a + i.price * i.qty, 0),
        items,
      };
    });
    const activeByTable = Object.fromEntries(orders.map((o) => [String(o.tableId), o]));
    const tables = tableRows.map((t) => {
      const ord = activeByTable[String(t.id)];
      return {
        id: t.id, label: t.label, zone: t.zone, seats: t.seats, status: t.status, guests: t.guests,
        waiterId: t.waiter_id, waiterName: t.waiter_id ? (staffById[String(t.waiter_id)] || {}).name || "" : "",
        mins: t.opened_at ? minsAgo(t.opened_at) : 0,
        orderId: ord ? ord.id : null, total: ord ? ord.total : 0,
        itemsCount: ord ? ord.items.reduce((a, i) => a + i.qty, 0) : 0,
      };
    });
    const recipeByMenu = {};
    for (const r of recipeRows) {
      (recipeByMenu[String(r.menu_item_id)] ||= []).push({ name: r.ing_name, qty: num(r.qty), unit: r.unit });
    }
    const menu = menuRows.map((m) => ({
      id: m.id, name: m.name, category: m.category, price: m.price, description: m.description,
      station: m.station, prepMinutes: m.prep_minutes, allergens: m.allergens, available: m.available,
      recipe: recipeByMenu[String(m.id)] || [],
    }));
    const ingredients = ingRows.map((i) => ({
      id: i.id, name: i.name, category: i.category, unit: i.unit, qty: num(i.qty), minQty: num(i.min_qty),
      price: num(i.price), supplier: i.supplier, expiry: i.expiry ? String(i.expiry).slice(0, 10) : "",
      storage: i.storage, low: num(i.qty) < num(i.min_qty),
    }));
    const movements = movementRows.map((m) => ({ id: m.id, name: m.ing_name, type: m.type, qty: num(m.qty), note: m.note, actor: m.actor, mins: minsAgo(m.created_at) }));
    const notifications = notifRowsRaw.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, isRead: n.is_read, mins: minsAgo(n.created_at) }));
    const unread = notifications.filter((n) => !n.isRead).length;
    const chats = { general: [], kitchen: [], waiters: [], admins: [] };
    for (const c of chatRows) {
      if (chats[c.channel]) chats[c.channel].push({ id: c.id, authorName: c.author_name, authorRole: c.author_role, authorId: c.author_staff_id, text: c.text, mins: minsAgo(c.created_at), mine: profile && String(c.author_staff_id) === String(profile.id) });
    }
    for (const k of Object.keys(chats)) chats[k] = chats[k].slice(-60);
    const announcements = annRows.map((a) => ({ id: a.id, author: a.author_name, text: a.text, mins: minsAgo(a.created_at) }));
    const payments = payRows.map((p) => ({ id: p.id, orderId: p.order_id, amount: p.amount, method: p.method, mins: minsAgo(p.created_at) }));
    const bookings = bookingRows.map((b) => ({ id: b.id, name: b.name, phone: b.phone, time: b.time_text, guests: b.guests, mins: minsAgo(b.created_at) }));
    const shifts = shiftRows.map((s) => {
      const st = staffById[String(s.staff_id)] || {};
      return { id: s.id, staffId: s.staff_id, name: st.name || "", role: st.role || "", roleLabel: ROLE_LABELS_R[st.role] || st.role || "", status: s.status, start: s.start_text, end: s.end_text, mine: profile && String(s.staff_id) === String(profile.id) };
    });
    const activity = activityRows.map((a) => ({ id: a.id, actor: a.actor_name, role: a.actor_role, text: a.text, mins: minsAgo(a.created_at) }));
    const revenueToday = payRows.reduce((a, p) => a + p.amount, 0);
    const ordersTodayRow = ordersTodayRows[0];
    const closedTodayRow = closedTodayRows[0];
    const allItems = orderRows.flatMap((o) => itemsByOrder[String(o.id)] || []);
    const popularAgg = {};
    for (const r of popRows) popularAgg[r.name] = { name: r.name, qty: (r.qty != null ? r.qty : (r.q || 0)), revenue: r.rev };
    const waiterStats = await Promise.all(staffRows.filter((x) => x.role === "waiter").map(async (s) => {
      const [cRow] = await sql`SELECT COUNT(*)::int AS c FROM resto_orders WHERE restaurant_id = ${rid} AND waiter_id = ${s.id} AND status = 'closed' AND closed_at >= CURRENT_DATE`;
      const [rRow] = await sql`SELECT COALESCE(SUM(p.amount),0)::int AS rev FROM resto_payments p JOIN resto_orders o ON o.id = p.order_id WHERE p.restaurant_id = ${rid} AND o.waiter_id = ${s.id} AND p.created_at >= CURRENT_DATE`;
      return { id: s.id, name: s.name, color: s.color, closed: cRow ? cRow.c : 0, revenue: rRow ? rRow.rev : 0 };
    }));
    const byHour = {};
    for (const p of payRows) {
      const h = new Date(p.created_at).getHours();
      byHour[h] = (byHour[h] || 0) + p.amount;
    }
    const stats = {
      revenueToday,
      ordersToday: ordersTodayRow ? ordersTodayRow.c : 0,
      avgCheck: closedTodayRow && closedTodayRow.c > 0 ? Math.round(revenueToday / closedTodayRow.c) : 0,
      occupiedTables: tableRows.filter((t) => t.status !== "free").length,
      kitchenNew: allItems.filter((i) => i.status === "new").length,
      kitchenCooking: allItems.filter((i) => i.status === "cooking").length,
      kitchenReady: allItems.filter((i) => i.status === "ready").length,
      lowStock: ingredients.filter((i) => i.low).length,
      popular: Object.values(popularAgg),
      waiters: waiterStats,
      byHour,
    };

    return sendJson(res, 200, {
      ok: true,
      user: { email: auth.user.email, isGuest: Boolean(auth.user.is_guest), demoRole: role },
      restaurant: { id: restaurant.id, name: restaurant.name },
      profile: profile ? { id: profile.id, role: profile.role, name: profile.name, color: profile.color, station: profile.station } : null,
      staff: staffRows.map((s) => ({ id: s.id, role: s.role, roleLabel: ROLE_LABELS_R[s.role] || s.role, name: s.name, color: s.color, station: s.station })),
      tables, orders, menu, ingredients, movements, notifications, unread,
      chats, announcements, payments, bookings, shifts, activity, stats,
    });
  } catch (e) {
    console.error("resto-state failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Ошибка сервера." });
  }
}

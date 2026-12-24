// FASTENER PRO operations: state assembly + all server-side actions
// (order lifecycle, reservations, picking, payments, shipments, purchases).
import { track } from "./_db.js";
import {
  FST_ROLE_LABELS, FST_ORDER_STATUSES, priceForCustomer,
  getStaffForRoleF, addActivityF, notifyStaffF, notifyCustomerF, addOrderEvent, resetFastener,
} from "./_fastener.js";

const num = (v) => Number(v || 0);
const minsAgo = (ts) => (ts ? Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)) : 0);
const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");

export async function buildFastenerState(sql, biz, role, user) {
  const bid = biz.id;
  const profile = await getStaffForRoleF(sql, bid, role);
  const ownCustomerId = role === "client" && profile ? profile.customer_id : null;

  const staffRows = await sql`SELECT * FROM fst_staff WHERE business_id = ${bid} ORDER BY id`;
  const staffById = Object.fromEntries(staffRows.map((s) => [String(s.id), s]));

  const supplierRows = await sql`SELECT * FROM fst_suppliers WHERE business_id = ${bid} ORDER BY id`;
  const supplierById = Object.fromEntries(supplierRows.map((s) => [String(s.id), s]));

  let customerRows = await sql`SELECT * FROM fst_customers WHERE business_id = ${bid} ORDER BY id`;
  if (role === "client") customerRows = customerRows.filter((c) => String(c.id) === String(ownCustomerId));
  const customers = customerRows.map((c) => ({
    id: c.id, name: c.name, contact: c.contact_person, phone: c.phone, email: c.email,
    type: c.type, priceType: c.price_type, discount: num(c.discount_pct),
    creditLimit: num(c.credit_limit), debt: num(c.debt), terms: c.payment_terms,
  }));
  const customerById = Object.fromEntries(customers.map((c) => [String(c.id), c]));

  const expRows = await sql`SELECT pi.product_id, SUM(pi.qty)::float8 AS q FROM fst_purchase_items pi JOIN fst_purchase_orders po ON po.id = pi.purchase_order_id WHERE po.business_id = ${bid} AND po.status = 'approved' GROUP BY pi.product_id`;
  const expectedByProduct = Object.fromEntries(expRows.map((r) => [String(r.product_id), num(r.q)]));

  const prodRows = await sql`SELECT * FROM fst_products WHERE business_id = ${bid} ORDER BY category, name`;
  const products = prodRows.map((p) => {
    let specs = {};
    try { specs = JSON.parse(p.specs || "{}"); } catch { specs = {}; }
    const stock = num(p.stock), reserved = num(p.reserved);
    return {
      id: p.id, sku: p.sku, barcode: p.barcode, name: p.name, category: p.category, subcategory: p.subcategory,
      brand: p.brand, material: p.material, coating: p.coating,
      diameter: p.diameter != null ? num(p.diameter) : null, length: p.length != null ? num(p.length) : null,
      threadStep: p.thread_step, threadType: p.thread_type, strength: p.strength_class, standard: p.standard,
      unit: p.unit, weight: num(p.weight_kg), packQty: p.pack_qty,
      purchasePrice: num(p.purchase_price), retailPrice: num(p.retail_price), wholesalePrice: num(p.wholesale_price),
      minStock: num(p.min_stock), stock, reserved, available: Math.max(0, stock - reserved),
      expected: expectedByProduct[String(p.id)] || 0,
      location: p.location, supplierId: p.supplier_id,
      supplierName: p.supplier_id ? (supplierById[String(p.supplier_id)] || {}).name || "" : "",
      specs, low: stock < num(p.min_stock), active: p.active,
    };
  });

  let orderRows = await sql`SELECT * FROM fst_orders WHERE business_id = ${bid} ORDER BY created_at DESC`;
  const allOrderRows = orderRows;
  if (role === "client") orderRows = orderRows.filter((o) => String(o.customer_id) === String(ownCustomerId));
  if (role === "picker") orderRows = orderRows.filter((o) => ["reserved", "picking", "picked"].includes(o.status));
  const visibleIds = orderRows.map((o) => o.id);
  const itemRows = visibleIds.length
    ? await sql`SELECT oi.* FROM fst_order_items oi JOIN fst_orders o ON o.id = oi.order_id WHERE o.business_id = ${bid} ORDER BY oi.created_at`
    : [];
  const eventRows = visibleIds.length
    ? await sql`SELECT e.* FROM fst_order_events e JOIN fst_orders o ON o.id = e.order_id WHERE o.business_id = ${bid} ORDER BY e.created_at`
    : [];
  const itemsByOrder = {}, eventsByOrder = {};
  for (const it of itemRows) {
    (itemsByOrder[String(it.order_id)] ||= []).push({
      id: it.id, productId: it.product_id, name: it.name, sku: it.sku, price: num(it.price),
      costPrice: num(it.cost_price), qty: num(it.qty), pickedQty: num(it.picked_qty),
      returnedQty: num(it.returned_qty), location: it.location,
    });
  }
  for (const ev of eventRows) {
    (eventsByOrder[String(ev.order_id)] ||= []).push({ text: ev.text, actor: ev.actor_name, role: ev.actor_role, mins: minsAgo(ev.created_at) });
  }
  // full customer names even when client-filtered
  const allCustomers = role === "client" ? await sql`SELECT id, name FROM fst_customers WHERE business_id = ${bid}` : customerRows;
  const custNameById = Object.fromEntries(allCustomers.map((c) => [String(c.id), c.name]));
  const orders = orderRows.map((o) => ({
    id: o.id, number: o.number, customerId: o.customer_id, customerName: custNameById[String(o.customer_id)] || "—",
    managerId: o.manager_id, managerName: o.manager_id ? (staffById[String(o.manager_id)] || {}).name || "" : "",
    status: o.status, statusLabel: FST_ORDER_STATUSES[o.status] || o.status,
    paymentStatus: o.payment_status, source: o.source, reservedFlag: o.reserved_flag,
    discount: num(o.discount_pct), total: o.total, comment: o.comment, mins: minsAgo(o.created_at),
    items: itemsByOrder[String(o.id)] || [], events: eventsByOrder[String(o.id)] || [],
  }));

  const poRows = await sql`SELECT * FROM fst_purchase_orders WHERE business_id = ${bid} ORDER BY created_at DESC`;
  const poItems = poRows.length ? await sql`SELECT pi.* FROM fst_purchase_items pi JOIN fst_purchase_orders po ON po.id = pi.purchase_order_id WHERE po.business_id = ${bid}` : [];
  const poItemsByPo = {};
  const prodNameById = Object.fromEntries(prodRows.map((p) => [String(p.id), p]));
  for (const it of poItems) {
    const pr = prodNameById[String(it.product_id)] || {};
    (poItemsByPo[String(it.purchase_order_id)] ||= []).push({ productId: it.product_id, name: pr.name || "", sku: pr.sku || "", qty: num(it.qty), price: num(it.price) });
  }
  const purchases = poRows.map((po) => ({
    id: po.id, number: po.number, supplierId: po.supplier_id,
    supplierName: po.supplier_id ? (supplierById[String(po.supplier_id)] || {}).name || "" : "—",
    status: po.status, total: po.total, mins: minsAgo(po.created_at), items: poItemsByPo[String(po.id)] || [],
  }));

  const soldByProduct = {};
  const soldRows = await sql`SELECT oi.product_id, oi.name, SUM(oi.qty - oi.returned_qty)::float8 AS q, SUM((oi.qty - oi.returned_qty) * oi.price)::float8 AS rev FROM fst_order_items oi JOIN fst_orders o ON o.id = oi.order_id WHERE o.business_id = ${bid} AND o.status IN ('shipped','completed') GROUP BY oi.product_id, oi.name`;
  for (const r of soldRows) if (r.product_id) soldByProduct[String(r.product_id)] = { qty: num(r.q), revenue: num(r.rev), name: r.name };

  const recommendations = products
    .filter((p) => p.active && p.stock <= p.minStock * 1.5)
    .map((p) => ({ productId: p.id, name: p.name, sku: p.sku, stock: p.stock, minStock: p.minStock, unit: p.unit, soldQty: (soldByProduct[String(p.id)] || {}).qty || 0, suggestQty: Math.max(10, Math.ceil(p.minStock * 3 - p.stock)), supplierName: p.supplierName }))
    .sort((a, b) => b.soldQty - a.soldQty || a.stock - b.stock)
    .slice(0, 12);

  let notifications = [], unread = 0;
  if (role === "client" && ownCustomerId) {
    const rows = await sql`SELECT * FROM fst_notifications WHERE customer_id = ${ownCustomerId} ORDER BY created_at DESC LIMIT 50`;
    notifications = rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, isRead: n.is_read, mins: minsAgo(n.created_at) }));
  } else if (profile) {
    const rows = await sql`SELECT * FROM fst_notifications WHERE staff_id = ${profile.id} ORDER BY created_at DESC LIMIT 50`;
    notifications = rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, isRead: n.is_read, mins: minsAgo(n.created_at) }));
  }
  unread = notifications.filter((n) => !n.isRead).length;

  const chatRows = await sql`SELECT * FROM fst_chat WHERE business_id = ${bid} ORDER BY created_at ASC`;
  const chats = { general: [], sales: [], warehouse: [], purchases: [], admins: [] };
  const clientThreadMap = new Map();
  for (const c of chatRows) {
    const mine = role === "client" ? c.author_role === "Клиент" : !!(profile && c.author_staff_id != null && String(c.author_staff_id) === String(profile.id));
    const msg = { id: c.id, authorName: c.author_name, authorRole: c.author_role, authorId: c.author_staff_id, text: c.text, mins: minsAgo(c.created_at), mine };
    const cm = String(c.channel || "").match(/^client:(\d+)$/);
    if (cm) {
      if (role === "client" && String(ownCustomerId) !== cm[1]) continue;
      if (!clientThreadMap.has(cm[1])) clientThreadMap.set(cm[1], { customerId: Number(cm[1]), customerName: custNameById[cm[1]] || "Клиент", messages: [] });
      clientThreadMap.get(cm[1]).messages.push(msg);
    } else if (role !== "client" && chats[c.channel]) {
      chats[c.channel].push(msg);
    }
  }
  for (const k of Object.keys(chats)) chats[k] = chats[k].slice(-60);
  const clientChats = Array.from(clientThreadMap.values()).map((t) => {
    t.messages = t.messages.slice(-80);
    let unread = 0;
    for (let i = t.messages.length - 1; i >= 0; i--) { if (t.messages[i].authorRole === "Клиент") { unread++; } else { break; } }
    const last = t.messages[t.messages.length - 1];
    t.unread = role === "client" ? 0 : unread;
    t.lastText = last ? last.text : "";
    t.lastMins = last ? last.mins : null;
    t.lastFromClient = last ? last.authorRole === "Клиент" : false;
    return t;
  }).sort((a, b) => (a.lastMins == null ? 1e9 : a.lastMins) - (b.lastMins == null ? 1e9 : b.lastMins));

  const annRows = await sql`SELECT * FROM fst_announcements WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 10`;
  const announcements = annRows.map((a) => ({ id: a.id, author: a.author_name, text: a.text, mins: minsAgo(a.created_at) }));

  const moveRows = await sql`SELECT mv.*, p.name AS pname FROM fst_movements mv JOIN fst_products p ON p.id = mv.product_id WHERE mv.business_id = ${bid} ORDER BY mv.created_at DESC LIMIT 200`;
  const movements = moveRows.map((m) => ({ id: m.id, productId: m.product_id, name: m.pname, type: m.type, qty: num(m.qty), reservedDelta: num(m.reserved_delta), note: m.note, actor: m.actor, mins: minsAgo(m.created_at) }));

  const actRows = await sql`SELECT * FROM fst_activity WHERE business_id = ${bid} ORDER BY created_at DESC LIMIT 25`;
  const activity = actRows.map((a) => ({ id: a.id, actor: a.actor_name, role: a.actor_role, text: a.text, mins: minsAgo(a.created_at) }));

  const payRows = await sql`SELECT * FROM fst_payments WHERE business_id = ${bid} AND created_at >= CURRENT_DATE ORDER BY created_at DESC`;
  const payments = payRows.map((p) => ({ id: p.id, orderId: p.order_id, customerId: p.customer_id, amount: num(p.amount), method: p.method, mins: minsAgo(p.created_at) }));

  // ---- analytics (from all orders, not only visible slice) ----
  const finItems = await sql`SELECT oi.price, oi.cost_price, oi.qty, oi.returned_qty, o.created_at, o.status, o.customer_id, o.manager_id, p.category FROM fst_order_items oi JOIN fst_orders o ON o.id = oi.order_id JOIN fst_products p ON p.id = oi.product_id WHERE o.business_id = ${bid} AND o.status IN ('shipped','completed')`;
  let revenue = 0, cost = 0;
  const byDay = {}, byCategory = {}, byManager = {};
  for (const it of finItems) {
    const q = num(it.qty) - num(it.returned_qty);
    const rev = num(it.price) * q, cst = num(it.cost_price) * q;
    revenue += rev; cost += cst;
    const day = new Date(it.created_at).toISOString().slice(0, 10);
    byDay[day] = (byDay[day] || 0) + rev;
    byCategory[it.category] = (byCategory[it.category] || 0) + rev;
    if (it.manager_id) {
      const m = (byManager[String(it.manager_id)] ||= { revenue: 0, cost: 0, orders: new Set() });
      m.revenue += rev; m.cost += cst;
    }
  }
  // orders per manager (distinct)
  const mgrOrderRows = await sql`SELECT manager_id, COUNT(*)::int AS c FROM fst_orders WHERE business_id = ${bid} AND manager_id IS NOT NULL AND status IN ('shipped','completed') GROUP BY manager_id`;
  const salesByDay = [];
  for (let d = 6; d >= 0; d--) {
    const day = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    salesByDay.push({ date: day, label: new Date(Date.now() - d * 86400000).toLocaleDateString("ru-RU", { weekday: "short" }), sum: Math.round(byDay[day] || 0) });
  }
  const shippedOrders = allOrderRows.filter((o) => ["shipped", "completed"].includes(o.status));
  const stats = {
    revenue: Math.round(revenue),
    grossProfit: Math.round(revenue - cost),
    marginPct: revenue > 0 ? Math.round((revenue - cost) / revenue * 100) : 0,
    ordersCount: allOrderRows.filter((o) => o.status !== "cancelled").length,
    avgCheck: shippedOrders.length ? Math.round(revenue / shippedOrders.length) : 0,
    stockValue: Math.round(products.reduce((a, p) => a + p.stock * p.purchasePrice, 0)),
    lowCount: products.filter((p) => p.low).length,
    debtTotal: Math.round(customers.reduce((a, c) => a + c.debt, 0)),
    payablesTotal: Math.round(purchases.filter((p) => p.status === "approved").reduce((a, p) => a + p.total, 0)),
    activeClients: customers.filter((c) => c.type !== "retail").length,
    popular: Object.values(soldByProduct).sort((a, b) => b.qty - a.qty).slice(0, 5).map((x) => ({ name: x.name, qty: Math.round(x.qty), revenue: Math.round(x.revenue) })),
    categories: Object.entries(byCategory).map(([name, rev]) => ({ name, revenue: Math.round(rev) })).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    salesByDay,
    managers: staffRows.filter((s) => s.role === "sales").map((s) => {
      const agg = byManager[String(s.id)] || { revenue: 0 };
      const oc = mgrOrderRows.find((r) => String(r.manager_id) === String(s.id));
      return { id: s.id, name: s.name, color: s.color, orders: oc ? oc.c : 0, revenue: Math.round(agg.revenue) };
    }),
    noMovementTotal: products.filter((p) => p.active && p.stock > 0 && !soldByProduct[String(p.id)]).length,
    noMovement: products.filter((p) => p.active && p.stock > 0 && !soldByProduct[String(p.id)]).slice(0, 8).map((p) => ({ id: p.id, name: p.name, sku: p.sku, stock: p.stock, unit: p.unit })),
  };

  return {
    ok: true,
    user: { email: user.email, isGuest: Boolean(user.is_guest), demoRole: role },
    business: { id: biz.id, name: biz.name },
    profile: profile ? { id: profile.id, role: profile.role, name: profile.name, color: profile.color, customerId: profile.customer_id } : null,
    staff: staffRows.map((s) => ({ id: s.id, role: s.role, roleLabel: FST_ROLE_LABELS[s.role] || s.role, name: s.name, color: s.color, customerId: s.customer_id })),
    products, customers, suppliers: supplierRows.map((s) => ({ id: s.id, name: s.name, contact: s.contact_person, phone: s.phone, email: s.email, deliveryDays: s.delivery_days })),
    orders, purchases, recommendations,
    notifications, unread, chats, clientChats, announcements, movements, activity, payments, stats,
  };
}

/* ---------- actions ---------- */
export async function handleFastenerAction(sql, ctx) {
  const { biz, role, profile, user, workspaceId, body } = ctx;
  const bid = biz.id;
  const actor = profile || { id: null, name: "Сотрудник", role };
  const done = (extra = {}) => ({ status: 200, payload: Object.assign({ ok: true }, extra) });
  const bad = (msg, status = 400) => ({ status, payload: { ok: false, error: msg } });
  const perm = (roles) => roles.includes(role) || role === "owner";
  const deny = () => bad("Нет прав на это действие для роли «" + (FST_ROLE_LABELS[role] || role) + "».", 403);

  const getProduct = async (id) => {
    const [p] = await sql`SELECT * FROM fst_products WHERE id = ${id} AND business_id = ${bid}`;
    return p || null;
  };
  const getCustomer = async (id) => {
    const [c] = await sql`SELECT * FROM fst_customers WHERE id = ${id} AND business_id = ${bid}`;
    return c || null;
  };
  const getOrder = async (id) => {
    const [o] = await sql`SELECT * FROM fst_orders WHERE id = ${id} AND business_id = ${bid}`;
    return o || null;
  };
  const firstStaff = async (r) => {
    const [s] = await sql`SELECT * FROM fst_staff WHERE business_id = ${bid} AND role = ${r} ORDER BY id LIMIT 1`;
    return s || null;
  };
  const notifyRole = async (r, type, title, text) => {
    const s = await firstStaff(r);
    if (s) await notifyStaffF(sql, bid, s.id, type, title, text);
  };
  const lowCheck = async (productIds) => {
    for (const pid of [...new Set(productIds.map(String))]) {
      const p = await getProduct(pid);
      if (p && num(p.stock) < num(p.min_stock)) {
        const msg = `Остаток «${p.name}»: ${p.stock} ${p.unit} при минимуме ${p.min_stock}.`;
        await notifyRole("purchaser", "stock_low", "Низкий остаток на складе", msg);
        await notifyRole("warehouse", "stock_low", "Низкий остаток на складе", msg);
        await notifyRole("owner", "stock_low", "Низкий остаток на складе", msg);
      }
    }
  };
  const orderNumber = async () => {
    const [c] = await sql`SELECT COUNT(*)::int AS c FROM fst_orders WHERE business_id = ${bid}`;
    return "ORD-" + (2405 + (c ? c.c : 0));
  };
  async function insertOrderItems(orderId, customer, items, extraDiscountPct = 0) {
    const inserted = [];
    for (const raw of items) {
      const qty = Number(raw.qty);
      if (!(qty > 0)) throw new Error("Укажите количество больше нуля.");
      const p = await getProduct(raw.productId);
      if (!p) throw new Error("Товар не найден в каталоге.");
      if (!p.active) throw new Error(`Товар «${p.name}» недоступен`);
      let price = priceForCustomer(p, customer);
      if (extraDiscountPct > 0) price = Math.max(1, Math.round(price * (1 - extraDiscountPct / 100)));
      const [row] = await sql`INSERT INTO fst_order_items (order_id, product_id, name, sku, price, cost_price, qty, location)
        VALUES (${orderId}, ${p.id}, ${p.name}, ${p.sku}, ${price}, ${p.purchase_price}, ${qty}, ${p.location}) RETURNING id`;
      inserted.push({ id: row.id, productId: p.id, qty, price });
    }
    return inserted;
  }
  const orderTotal = async (orderId) => {
    const rows = await sql`SELECT price, qty FROM fst_order_items WHERE order_id = ${orderId}`;
    return Math.round(rows.reduce((a, i) => a + num(i.price) * num(i.qty), 0));
  };
  async function checkAvailability(items) {
    const need = {};
    for (const it of items) need[String(it.productId)] = (need[String(it.productId)] || 0) + Number(it.qty || 0);
    for (const [pid, qty] of Object.entries(need)) {
      const p = await getProduct(pid);
      if (!p) throw new Error("Товар не найден в каталоге.");
      const avail = num(p.stock) - num(p.reserved);
      if (avail < qty) throw new Error(`Недостаточно товара «${p.name}»: доступно ${avail} ${p.unit}, нужно ${qty}.`);
    }
    return need;
  }

  switch (body.action) {
    case "set_role": {
      if (!["owner", "sales", "warehouse", "purchaser", "cashier", "picker", "client"].includes(body.role)) return bad("Неизвестная роль.");
      await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${user.id}`;
      return done({ role: body.role });
    }
    case "reset_fastener": {
      const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${workspaceId}`;
      if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
      await resetFastener(sql, workspaceId);
      await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${workspaceId}`;
      return done({ message: "FASTENER PRO сброшена." });
    }
    case "create_order": {
      if (!perm(["sales", "client"])) return deny();
      let customer = null;
      if (role === "client") customer = await getCustomer(profile.customer_id);
      else customer = await getCustomer(body.customerId);
      if (!customer) return bad("Выберите клиента.");
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return bad("Добавьте хотя бы одну позицию.");
      const number = await orderNumber();
      const manager = role === "sales" ? actor : await firstStaff("sales");
      const [ord] = await sql`INSERT INTO fst_orders (business_id, number, customer_id, manager_id, status, payment_status, source, discount_pct, comment)
        VALUES (${bid}, ${number}, ${customer.id}, ${manager ? manager.id : null}, 'new', 'unpaid', ${role === "client" ? "client" : "sales"}, ${customer.discount_pct}, ${String(body.comment || "").slice(0, 500)}) RETURNING id`;
      try { await insertOrderItems(ord.id, customer, items); }
      catch (e) { await sql`DELETE FROM fst_orders WHERE id = ${ord.id}`; return bad(e.message); }
      const total = await orderTotal(ord.id);
      await sql`UPDATE fst_orders SET total = ${total} WHERE id = ${ord.id}`;
      await addOrderEvent(sql, ord.id, actor, `Заказ создан (${role === "client" ? "из кабинета клиента" : "менеджером"})`);
      await addActivityF(sql, bid, actor, `${number}: новый заказ для «${customer.name}» — ${fmt(total)} ₽`);
      if (role === "client") { await notifyRole("sales", "order_new", `Новый заказ ${number} от клиента`, `${customer.name} оформил заказ на ${fmt(total)} ₽.`); await notifyRole("owner", "order_new", `Новый заказ ${number}`, `${customer.name} — ${fmt(total)} ₽.`); }
      track(sql, user.id, workspaceId, "fst_order_created", "", { source: role });
      return done({ orderId: ord.id, number, total });
    }
    case "confirm_order": {
      if (!perm(["sales"])) return deny();
      const o = await getOrder(body.orderId); if (!o || o.status !== "new") return bad("Заказ не найден или уже подтверждён.");
      await sql`UPDATE fst_orders SET status = 'confirmed', updated_at = now() WHERE id = ${o.id}`;
      await addOrderEvent(sql, o.id, actor, "Заказ подтверждён менеджером");
      return done({});
    }
    case "reserve_order": {
      if (!perm(["sales"])) return deny();
      const o = await getOrder(body.orderId); if (!o || !["new", "confirmed"].includes(o.status)) return bad("Заказ нельзя зарезервировать в текущем статусе.");
      const items = await sql`SELECT * FROM fst_order_items WHERE order_id = ${o.id}`;
      try { await checkAvailability(items.map((i) => ({ productId: i.product_id, qty: i.qty }))); }
      catch (e) { return bad(e.message); }
      for (const it of items) {
        await sql`UPDATE fst_products SET reserved = reserved + ${it.qty} WHERE id = ${it.product_id}`;
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.product_id}, 'reserve', 0, ${it.qty}, ${"Заказ " + o.number}, ${actor.name})`;
      }
      await sql`UPDATE fst_orders SET status = 'reserved', reserved_flag = true, updated_at = now() WHERE id = ${o.id}`;
      await addOrderEvent(sql, o.id, actor, "Товар зарезервирован на складе");
      await notifyRole("picker", "order_reserved", `${o.number}: новый заказ на комплектацию`, "Товар зарезервирован, можно начинать сборку.");
      await notifyRole("warehouse", "order_reserved", `${o.number}: новый заказ на комплектацию`, "Товар зарезервирован, можно начинать сборку.");
      await addActivityF(sql, bid, actor, `${o.number}: товары зарезервированы`);
      return done({});
    }
    case "start_picking": {
      if (!perm(["picker", "warehouse"])) return deny();
      const o = await getOrder(body.orderId); if (!o || o.status !== "reserved") return bad("Заказ не найден или уже в сборке.");
      await sql`UPDATE fst_orders SET status = 'picking', updated_at = now() WHERE id = ${o.id}`;
      await addOrderEvent(sql, o.id, actor, "Комплектовщик начал сборку");
      return done({});
    }
    case "pick_item": {
      if (!perm(["picker", "warehouse"])) return deny();
      const [it] = await sql`SELECT oi.*, o.status AS ostatus, o.number, o.manager_id FROM fst_order_items oi JOIN fst_orders o ON o.id = oi.order_id WHERE oi.id = ${body.itemId} AND o.business_id = ${bid}`;
      if (!it || !["reserved", "picking"].includes(it.ostatus)) return bad("Позиция не найдена или заказ не в сборке.");
      const picked = Math.max(0, Math.min(num(it.qty), Number(body.pickedQty) || 0));
      await sql`UPDATE fst_order_items SET picked_qty = ${picked} WHERE id = ${it.id}`;
      if (it.ostatus === "reserved") await sql`UPDATE fst_orders SET status = 'picking', updated_at = now() WHERE id = ${it.order_id}`;
      const all = await sql`SELECT qty, picked_qty FROM fst_order_items WHERE order_id = ${it.order_id}`;
      if (all.every((x) => num(x.picked_qty) >= num(x.qty))) {
        await sql`UPDATE fst_orders SET status = 'picked', updated_at = now() WHERE id = ${it.order_id}`;
        await addOrderEvent(sql, it.order_id, actor, "Комплектация завершена — заказ собран");
        if (it.manager_id) await notifyStaffF(sql, bid, it.manager_id, "order_picked", `${it.number} собран и готов к проверке`, "Комплектовщик завершил сборку всех позиций.");
        await notifyRole("owner", "order_picked", `${it.number} собран`, "Заказ готов к проверке, оплате и отгрузке.");
      }
      return done({});
    }
    case "complete_picking": {
      if (!perm(["picker", "warehouse"])) return deny();
      const o = await getOrder(body.orderId); if (!o || !["reserved", "picking"].includes(o.status)) return bad("Заказ не в сборке.");
      const items = await sql`SELECT * FROM fst_order_items WHERE order_id = ${o.id}`;
      const rest = items.filter((i) => num(i.picked_qty) < num(i.qty));
      if (rest.length) return bad(`Не все позиции собраны: осталось ${rest.length}. Отметьте количество по каждой позиции.`);
      await sql`UPDATE fst_orders SET status = 'picked', updated_at = now() WHERE id = ${o.id}`;
      await addOrderEvent(sql, o.id, actor, "Комплектация завершена — заказ собран");
      if (o.manager_id) await notifyStaffF(sql, bid, o.manager_id, "order_picked", `${o.number} собран и готов к проверке`, "Комплектовщик завершил сборку всех позиций.");
      return done({});
    }
    case "pay_order": {
      if (!perm(["cashier", "sales"])) return deny();
      const o = await getOrder(body.orderId); if (!o || o.payment_status === "paid") return bad("Заказ не найден или уже оплачен.");
      const method = ["cash", "card", "deferred"].includes(body.method) ? body.method : "card";
      const total = await orderTotal(o.id);
      const cust = await getCustomer(o.customer_id);
      if (method === "deferred") {
        if (cust && num(cust.credit_limit) > 0 && num(cust.debt) + total > num(cust.credit_limit)) return bad(`Превышен кредитный лимит клиента: доступно ${fmt(num(cust.credit_limit) - num(cust.debt))} из ${fmt(cust.credit_limit)}.`);
        await sql`UPDATE fst_orders SET payment_status = 'deferred', updated_at = now() WHERE id = ${o.id}`;
        await addOrderEvent(sql, o.id, actor, `Согласована отсрочка платежа (${fmt(total)} ₽)`);
      } else {
        await sql`INSERT INTO fst_payments (business_id, order_id, customer_id, amount, method) VALUES (${bid}, ${o.id}, ${o.customer_id}, ${total}, ${method})`;
        await sql`UPDATE fst_orders SET payment_status = 'paid', updated_at = now() WHERE id = ${o.id}`;
        await addOrderEvent(sql, o.id, actor, `Оплата принята: ${fmt(total)} ₽ (${method === "cash" ? "наличные" : "карта"})`);
      }
      await addActivityF(sql, bid, actor, `${o.number}: ${method === "deferred" ? "согласована отсрочка" : "оплата " + fmt(total) + " ₽"}`);
      if (o.manager_id) await notifyStaffF(sql, bid, o.manager_id, "order_paid", `${o.number} оплачен (${method === "deferred" ? "отсрочка" : fmt(total) + " ₽"})`, "Можно готовить отгрузку (при собранном заказе).");
      return done({ total });
    }
    case "ship_order": {
      if (!perm(["warehouse"])) return deny();
      const o = await getOrder(body.orderId);
      if (!o || o.status !== "picked") return bad("Отгрузить можно только собранный заказ.");
      if (!["paid", "deferred"].includes(o.payment_status)) return bad("Сначала примите оплату или согласуйте отсрочку.");
      const items = await sql`SELECT * FROM fst_order_items WHERE order_id = ${o.id}`;
      for (const it of items) {
        const resDelta = o.reserved_flag ? -num(it.qty) : 0;
        await sql`UPDATE fst_products SET stock = stock - ${it.qty}, reserved = GREATEST(reserved - ${o.reserved_flag ? it.qty : 0}, 0) WHERE id = ${it.product_id}`;
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.product_id}, 'sale', ${-num(it.qty)}, ${resDelta}, ${"Отгрузка " + o.number}, ${actor.name})`;
      }
      await sql`UPDATE fst_orders SET status = 'shipped', updated_at = now() WHERE id = ${o.id}`;
      if (o.payment_status === "deferred") await sql`UPDATE fst_customers SET debt = debt + ${o.total} WHERE id = ${o.customer_id}`;
      await addOrderEvent(sql, o.id, actor, "Заказ отгружен клиенту, склад списан");
      await notifyCustomerF(sql, bid, o.customer_id, "order_shipped", `Заказ ${o.number} отгружен`, "Товар передан на отгрузку. Статус обновлён в вашем кабинете.");
      if (o.manager_id) await notifyStaffF(sql, bid, o.manager_id, "order_shipped", `${o.number} отгружен`, "Склад подтвердил отгрузку.");
      await addActivityF(sql, bid, actor, `${o.number}: отгружен, остатки обновлены`);
      await lowCheck(items.map((i) => i.product_id));
      return done({});
    }
    case "complete_order": {
      if (!perm(["sales"])) return deny();
      const o = await getOrder(body.orderId); if (!o || o.status !== "shipped") return bad("Завершить можно только отгруженный заказ.");
      await sql`UPDATE fst_orders SET status = 'completed', updated_at = now() WHERE id = ${o.id}`;
      await addOrderEvent(sql, o.id, actor, "Заказ завершён");
      return done({});
    }
    case "cancel_order": {
      if (!perm(["sales"]) && !(role === "client")) return deny();
      const o = await getOrder(body.orderId);
      if (!o) return bad("Заказ не найден.");
      if (role === "client" && (String(o.customer_id) !== String(profile.customer_id) || !["new", "confirmed"].includes(o.status))) return bad("Клиент может отменить только новый заказ.");
      if (["shipped", "completed", "cancelled"].includes(o.status)) return bad("Заказ в этом статусе отменить нельзя.");
      if (o.reserved_flag && ["reserved", "picking", "picked"].includes(o.status)) {
        const items = await sql`SELECT * FROM fst_order_items WHERE order_id = ${o.id}`;
        for (const it of items) {
          await sql`UPDATE fst_products SET reserved = GREATEST(reserved - ${it.qty}, 0) WHERE id = ${it.product_id}`;
          await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.product_id}, 'unreserve', 0, ${-num(it.qty)}, ${"Отмена " + o.number}, ${actor.name})`;
        }
      }
      await sql`UPDATE fst_orders SET status = 'cancelled', reserved_flag = false, updated_at = now() WHERE id = ${o.id}`;
      await addOrderEvent(sql, o.id, actor, "Заказ отменён");
      if (role !== "client") await notifyCustomerF(sql, bid, o.customer_id, "order_cancelled", `Заказ ${o.number} отменён`, "Причины уточнит ваш менеджер.");
      return done({});
    }
    case "return_item": {
      if (!perm(["warehouse", "sales"])) return deny();
      const [it] = await sql`SELECT oi.*, o.number, o.status, o.payment_status, o.customer_id FROM fst_order_items oi JOIN fst_orders o ON o.id = oi.order_id WHERE oi.id = ${body.itemId} AND o.business_id = ${bid}`;
      if (!it || !["shipped", "completed"].includes(it.status)) return bad("Возврат возможен только по отгруженному заказу.");
      const qty = Number(body.qty);
      const maxR = num(it.qty) - num(it.returned_qty);
      if (!(qty > 0) || qty > maxR) return bad(`Можно вернуть не более ${maxR}.`);
      await sql`UPDATE fst_products SET stock = stock + ${qty} WHERE id = ${it.product_id}`;
      await sql`UPDATE fst_order_items SET returned_qty = returned_qty + ${qty} WHERE id = ${it.id}`;
      await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${it.product_id}, 'return', ${qty}, 0, ${"Возврат по заказу " + it.number}, ${actor.name})`;
      if (it.payment_status === "deferred") await sql`UPDATE fst_customers SET debt = GREATEST(debt - ${num(it.price) * qty}, 0) WHERE id = ${it.customer_id}`;
      await addOrderEvent(sql, it.order_id, actor, `Возврат: ${it.name} ×${qty}`);
      return done({});
    }
    case "pos_sale": {
      if (!perm(["cashier"])) return deny();
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return bad("Корзина пуста.");
      try { await checkAvailability(items); } catch (e) { return bad(e.message); }
      let customer = body.customerId ? await getCustomer(body.customerId) : null;
      if (!customer) {
        const [ret] = await sql`SELECT * FROM fst_customers WHERE business_id = ${bid} AND type = 'retail' ORDER BY id LIMIT 1`;
        customer = ret || null;
      }
      if (!customer) return bad("Не найден розничный клиент.");
      const method = ["cash", "card", "split"].includes(body.method) ? body.method : "card";
      const extraDisc = Math.max(0, Math.min(30, Number(body.discountPct) || 0));
      const number = await orderNumber();
      const [ord] = await sql`INSERT INTO fst_orders (business_id, number, customer_id, manager_id, status, payment_status, source, discount_pct, comment)
        VALUES (${bid}, ${number}, ${customer.id}, ${actor.id}, 'completed', 'paid', 'cashier', ${extraDisc}, '') RETURNING id`;
      const inserted = await insertOrderItems(ord.id, customer, items, extraDisc);
      const total = await orderTotal(ord.id);
      await sql`UPDATE fst_orders SET total = ${total}, updated_at = now() WHERE id = ${ord.id}`;
      for (const ins of inserted) {
        await sql`UPDATE fst_products SET stock = stock - ${ins.qty} WHERE id = ${ins.productId}`;
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor) VALUES (${bid}, ${ins.productId}, 'sale', ${-ins.qty}, 0, ${"Розничная продажа " + number}, ${actor.name})`;
      }
      await sql`INSERT INTO fst_payments (business_id, order_id, customer_id, amount, method) VALUES (${bid}, ${ord.id}, ${customer.id}, ${total}, ${method})`;
      await addOrderEvent(sql, ord.id, actor, `Розничная продажа завершена: ${fmt(total)} ₽`);
      await addActivityF(sql, bid, actor, `${number}: розничная продажа ${fmt(total)} ₽`);
      await lowCheck(inserted.map((i) => i.productId));
      return done({ orderId: ord.id, number, total });
    }
    case "receive_stock": {
      if (!perm(["warehouse"])) return deny();
      const qty = Number(body.qty);
      if (!(qty > 0)) return bad("Укажите количество больше нуля.");
      const p = await getProduct(body.productId); if (!p) return bad("Товар не найден.");
      await sql`UPDATE fst_products SET stock = stock + ${qty} WHERE id = ${p.id}`;
      await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, note, actor) VALUES (${bid}, ${p.id}, 'receive', ${qty}, ${String(body.note || "Приёмка").slice(0, 200)}, ${actor.name})`;
      await addActivityF(sql, bid, actor, `Склад: «${p.name}» +${qty} ${p.unit}`);
      return done({});
    }
    case "writeoff_stock": {
      if (!perm(["warehouse"])) return deny();
      const qty = Number(body.qty);
      if (!(qty > 0)) return bad("Укажите количество больше нуля.");
      const p = await getProduct(body.productId); if (!p) return bad("Товар не найден.");
      if (qty > num(p.stock)) return bad(`Нельзя списать больше остатка (${p.stock} ${p.unit}).`);
      await sql`UPDATE fst_products SET stock = stock - ${qty} WHERE id = ${p.id}`;
      await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, note, actor) VALUES (${bid}, ${p.id}, 'writeoff', ${-qty}, ${String(body.reason || "Списание").slice(0, 200)}, ${actor.name})`;
      await addActivityF(sql, bid, actor, `Склад: списание «${p.name}» −${qty} ${p.unit}`);
      return done({});
    }
    case "adjust_stock": {
      if (!perm(["warehouse"])) return deny();
      const actual = Number(body.actualQty);
      if (!(actual >= 0)) return bad("Укажите фактическое количество.");
      const p = await getProduct(body.productId); if (!p) return bad("Товар не найден.");
      const delta = actual - num(p.stock);
      await sql`UPDATE fst_products SET stock = ${actual} WHERE id = ${p.id}`;
      await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, note, actor) VALUES (${bid}, ${p.id}, 'adjust', ${delta}, ${String(body.note || "Инвентаризация").slice(0, 200)}, ${actor.name})`;
      await addActivityF(sql, bid, actor, `Инвентаризация: «${p.name}» факт ${actual} ${p.unit} (Δ ${delta >= 0 ? "+" : ""}${delta})`);
      await lowCheck([p.id]);
      return done({});
    }
    case "set_prices": {
      if (role !== "owner") return deny();
      const p = await getProduct(body.productId); if (!p) return bad("Товар не найден.");
      const rp = Number(body.retailPrice), wp = Number(body.wholesalePrice), pp = Number(body.purchasePrice);
      if (!(rp >= 0) || !(wp >= 0) || !(pp >= 0)) return bad("Проверьте цены.");
      await sql`UPDATE fst_products SET retail_price = ${rp}, wholesale_price = ${wp}, purchase_price = ${pp} WHERE id = ${p.id}`;
      await addActivityF(sql, bid, actor, `Цены обновлены: «${p.name}»`);
      return done({});
    }
    case "create_customer": {
      if (!perm(["sales"])) return deny();
      const name = String(body.name || "").trim().slice(0, 160);
      if (!name) return bad("Укажите название компании.");
      const [row] = await sql`INSERT INTO fst_customers (business_id, name, contact_person, phone, email, type, price_type, discount_pct, credit_limit, payment_terms)
        VALUES (${bid}, ${name}, ${String(body.contact || "").slice(0, 120)}, ${String(body.phone || "").slice(0, 40)}, ${String(body.email || "").slice(0, 120)}, ${body.type === "retail" ? "retail" : body.type === "contractor" ? "contractor" : "wholesale"}, ${body.priceType === "retail" ? "retail" : "wholesale"}, ${Math.max(0, Math.min(50, Number(body.discountPct) || 0))}, ${Math.max(0, Number(body.creditLimit) || 0)}, ${String(body.terms || "По оплате").slice(0, 120)}) RETURNING id`;
      await notifyRole("sales", "customer_new", "Новый корпоративный клиент", `${name} добавлен в базу.`);
      await addActivityF(sql, bid, actor, `Клиенты: добавлен «${name}»`);
      return done({ customerId: row.id });
    }
    case "update_customer_terms": {
      if (!perm(["sales"])) return deny();
      const c = await getCustomer(body.customerId); if (!c) return bad("Клиент не найден.");
      await sql`UPDATE fst_customers SET discount_pct = ${Math.max(0, Math.min(50, Number(body.discountPct) || 0))}, credit_limit = ${Math.max(0, Number(body.creditLimit) || 0)}, price_type = ${body.priceType === "retail" ? "retail" : "wholesale"} WHERE id = ${c.id}`;
      await addActivityF(sql, bid, actor, `Клиенты: условия «${c.name}» обновлены`);
      return done({});
    }
    case "pay_debt": {
      if (!perm(["cashier", "sales", "client"])) return deny();
      let customer = null;
      if (role === "client") customer = await getCustomer(profile.customer_id);
      else customer = await getCustomer(body.customerId);
      if (!customer) return bad("Клиент не найден.");
      const amount = Number(body.amount);
      if (!(amount > 0)) return bad("Укажите сумму больше нуля.");
      if (amount > num(customer.debt)) return bad(`Сумма больше задолженности (${fmt(customer.debt)} ₽).`);
      const method = ["cash", "card", "split"].includes(body.method) ? body.method : "card";
      await sql`UPDATE fst_customers SET debt = debt - ${amount} WHERE id = ${customer.id}`;
      await sql`INSERT INTO fst_payments (business_id, order_id, customer_id, amount, method) VALUES (${bid}, NULL, ${customer.id}, ${amount}, ${method})`;
      await addActivityF(sql, bid, actor, `Долг погашен: «${customer.name}» −${fmt(amount)} ₽`);
      return done({});
    }
    case "create_purchase": {
      if (!perm(["purchaser"])) return deny();
      const supplierId = body.supplierId;
      const [sup] = await sql`SELECT * FROM fst_suppliers WHERE id = ${supplierId} AND business_id = ${bid}`;
      if (!sup) return bad("Выберите поставщика.");
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return bad("Добавьте позиции в закупку.");
      const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM fst_purchase_orders WHERE business_id = ${bid}`;
      const number = "PO-" + (121 + (cnt ? cnt.c : 0));
      const [po] = await sql`INSERT INTO fst_purchase_orders (business_id, supplier_id, number, status, created_by) VALUES (${bid}, ${sup.id}, ${number}, 'draft', ${actor.id}) RETURNING id`;
      let total = 0;
      for (const raw of items) {
        const p = await getProduct(raw.productId);
        if (!p) continue;
        const qty = Math.max(1, Number(raw.qty) || 1);
        const price = Number(raw.price) > 0 ? Number(raw.price) : num(p.purchase_price);
        total += price * qty;
        await sql`INSERT INTO fst_purchase_items (purchase_order_id, product_id, qty, price) VALUES (${po.id}, ${p.id}, ${qty}, ${price})`;
      }
      await sql`UPDATE fst_purchase_orders SET total = ${Math.round(total)} WHERE id = ${po.id}`;
      await notifyRole("owner", "purchase_draft", `${number} ждёт согласования`, `Закупка у ${sup.name} на ${fmt(Math.round(total))} ₽.`);
      await addActivityF(sql, bid, actor, `${number}: закупка сформирована (${sup.name}, ${fmt(Math.round(total))} ₽)`);
      return done({ purchaseId: po.id, number });
    }
    case "approve_purchase": {
      if (role !== "owner") return deny();
      const [po] = await sql`SELECT * FROM fst_purchase_orders WHERE id = ${body.purchaseId} AND business_id = ${bid}`;
      if (!po || po.status !== "draft") return bad("Закупка не найдена или уже согласована.");
      await sql`UPDATE fst_purchase_orders SET status = 'approved' WHERE id = ${po.id}`;
      await notifyRole("purchaser", "purchase_approved", `${po.number} согласована`, "Ожидается поставка, товар придёт на склад.");
      await notifyRole("warehouse", "purchase_approved", `${po.number}: ожидается поставка`, "Согласована закупка — подготовьте приёмку.");
      await addActivityF(sql, bid, actor, `${po.number}: закупка согласована владельцем`);
      return done({});
    }
    case "reject_purchase": {
      if (role !== "owner") return deny();
      const [po] = await sql`SELECT * FROM fst_purchase_orders WHERE id = ${body.purchaseId} AND business_id = ${bid}`;
      if (!po || po.status !== "draft") return bad("Закупка не найдена или уже обработана.");
      await sql`UPDATE fst_purchase_orders SET status = 'rejected' WHERE id = ${po.id}`;
      await notifyRole("purchaser", "purchase_rejected", `${po.number} отклонена`, "Владелец отклонил закупку — уточните детали у владельца.");
      await addActivityF(sql, bid, actor, `${po.number}: закупка отклонена владельцем`);
      return done({});
    }
    case "receive_purchase": {
      if (!perm(["warehouse"])) return deny();
      const [po] = await sql`SELECT * FROM fst_purchase_orders WHERE id = ${body.purchaseId} AND business_id = ${bid}`;
      if (!po || po.status !== "approved") return bad("Принять можно только согласованную закупку.");
      const items = await sql`SELECT * FROM fst_purchase_items WHERE purchase_order_id = ${po.id}`;
      for (const it of items) {
        await sql`UPDATE fst_products SET stock = stock + ${it.qty}, purchase_price = ${it.price} WHERE id = ${it.product_id}`;
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, note, actor) VALUES (${bid}, ${it.product_id}, 'receive', ${num(it.qty)}, ${"Поставка " + po.number}, ${actor.name})`;
      }
      await sql`UPDATE fst_purchase_orders SET status = 'received' WHERE id = ${po.id}`;
      await notifyRole("purchaser", "purchase_received", `${po.number} принята на склад`, "Остатки обновлены.");
      await notifyRole("owner", "purchase_received", `${po.number} принята`, "Поставка оприходована на склад.");
      await addActivityF(sql, bid, actor, `${po.number}: поставка принята на склад`);
      return done({});
    }
    case "send_chat": {
      if (role === "client") return deny();
      const channel = String(body.channel || "");
      const cm = channel.match(/^client:(\d+)$/);
      if (!["general", "sales", "warehouse", "purchases", "admins"].includes(channel) && !cm) return bad("Неизвестный канал.");
      if (cm && !(role === "sales" || role === "owner")) return deny();
      const text = String(body.text || "").trim().slice(0, 1000);
      if (!text) return bad("Сообщение пустое.");
      await sql`INSERT INTO fst_chat (business_id, channel, author_staff_id, author_name, author_role, text) VALUES (${bid}, ${channel}, ${actor.id}, ${actor.name}, ${FST_ROLE_LABELS[role] || role}, ${text})`;
      if (cm) {
        await notifyCustomerF(sql, bid, Number(cm[1]), "client_reply", "Ответ менеджера", text);
        await addActivityF(sql, bid, actor, "Менеджер ответил клиенту: " + text.slice(0, 70));
      }
      return done({});
    }
    case "publish_announcement": {
      if (role !== "owner") return deny();
      const text = String(body.text || "").trim().slice(0, 600);
      if (!text) return bad("Текст объявления пустой.");
      await sql`INSERT INTO fst_announcements (business_id, author_name, text) VALUES (${bid}, ${actor.name + " · " + FST_ROLE_LABELS.owner}, ${text})`;
      await addActivityF(sql, bid, actor, "Объявление: " + text.slice(0, 80));
      return done({});
    }
    case "mark_notifications_read": {
      if (role === "client" && profile) await sql`UPDATE fst_notifications SET is_read = true WHERE customer_id = ${profile.customer_id} AND is_read = false`;
      else if (profile) await sql`UPDATE fst_notifications SET is_read = true WHERE staff_id = ${profile.id} AND is_read = false`;
      return done({});
    }
    case "client_message": {
      if (role !== "client") return deny();
      const text = String(body.text || "").trim().slice(0, 600);
      if (!text) return bad("Введите текст обращения.");
      const cid = profile ? profile.customer_id : null;
      if (cid) {
        const [cust] = await sql`SELECT name FROM fst_customers WHERE id = ${cid} AND business_id = ${bid}`;
        await sql`INSERT INTO fst_chat (business_id, channel, author_staff_id, author_name, author_role, text) VALUES (${bid}, ${"client:" + cid}, ${null}, ${cust ? cust.name : "Клиент"}, ${"Клиент"}, ${text})`;
      }
      await notifyRole("sales", "client_message", "Обращение клиента", text);
      await addActivityF(sql, bid, actor, "Клиент написал менеджеру: " + text.slice(0, 70));
      return done({});
    }
    case "close_shift": {
      if (!perm(["cashier"])) return deny();
      const rows = await sql`SELECT method, COALESCE(SUM(amount),0)::float8 AS s, COUNT(*)::int AS c FROM fst_payments WHERE business_id = ${bid} AND created_at >= CURRENT_DATE GROUP BY method`;
      const report = { cash: 0, card: 0, split: 0 };
      for (const r of rows) report[r.method] = Math.round(num(r.s));
      const total = Object.values(report).reduce((a, b) => a + b, 0);
      await addActivityF(sql, bid, actor, `Кассовая смена закрыта: ${fmt(total)} ₽ (наличные ${fmt(report.cash)}, карта ${fmt(report.card)})`);
      return done({ report, total });
    }
    default:
      return bad("Неизвестное действие.", 400);
  }
}

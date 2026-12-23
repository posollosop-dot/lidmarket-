// RESTO FLOW demo actions: every cross-role scenario runs here on the
// server (order -> kitchen -> ready -> stock deduction -> bill -> payment).
import {
  getSql, sendJson, readJson, clean, getAuthUser, track,
} from "../lib/_db.js";
import {
  ensureResto, getStaffForRole, notifyStaff, addActivity, recomputeTable,
  resetResto, RESTO_ROLES, ROLE_LABELS_R,
} from "../lib/_resto.js";

const LEGACY_MAP = { owner: "manager", admin: "host", teacher: "waiter", student: "cashier", sales: "waiter", warehouse: "storekeeper", purchaser: "storekeeper", picker: "cook", mechanic: "cook", master: "storekeeper", admin: "manager", client: "cashier" };
const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Метод не поддерживается." });
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { ok: false, error: "Некорректные данные." }); }
  const sql = getSql();
  if (!sql) return sendJson(res, 503, { ok: false, error: "База данных не настроена (нет DATABASE_URL)." });
  try {
    const auth = await getAuthUser(req);
    if (!auth) return sendJson(res, 401, { ok: false, error: "Вы не вошли." });
    const restaurant = await ensureResto(sql, auth.workspace.id);
    const rid = restaurant.id;
    const role = RESTO_ROLES.includes(auth.user.demo_role) ? auth.user.demo_role : (LEGACY_MAP[auth.user.demo_role] || "manager");
    const profile = await getStaffForRole(sql, rid, role);
    const actor = profile || { id: null, name: "Сотрудник", role };
    const action = clean(body.action, 60);

    const perm = (roles) => {
      if (roles.includes(role) || role === "manager") return true;
      sendJson(res, 403, { ok: false, error: "Нет прав на это действие для роли «" + (ROLE_LABELS_R[role] || role) + "»." });
      return false;
    };
    const done = (extra = {}) => sendJson(res, 200, Object.assign({ ok: true }, extra));
    const bad = (msg, status = 400) => sendJson(res, status, { ok: false, error: msg });

    const getTable = async (id) => {
      const [t] = await sql`SELECT * FROM resto_tables WHERE id = ${id} AND restaurant_id = ${rid}`;
      return t || null;
    };
    const getOrder = async (id) => {
      const [o] = await sql`SELECT * FROM resto_orders WHERE id = ${id} AND restaurant_id = ${rid}`;
      return o || null;
    };
    const staffName = async (id) => {
      if (!id) return "";
      const [s] = await sql`SELECT name FROM resto_staff WHERE id = ${id}`;
      return s ? s.name : "";
    };
    const notifyCooks = async (stations, tableLabel, orderNumber) => {
      const cooks = await sql`SELECT * FROM resto_staff WHERE restaurant_id = ${rid} AND role = 'cook'`;
      const targets = new Set();
      for (const st of stations) {
        const match = cooks.find((c) => c.station === st) || cooks[0];
        if (match) targets.add(String(match.id));
      }
      for (const cid of targets) {
        await notifyStaff(sql, rid, cid, "order_new", `Новый заказ, стол №${tableLabel}`, `Заказ ${orderNumber} поступил на вашу станцию.`);
      }
    };
    const insertItems = async (order, items) => {
      let inserted = 0;
      const stations = new Set();
      for (const raw of items) {
        const menuId = raw.menuItemId || raw.menu_item_id;
        const qty = Math.max(1, Math.min(20, parseInt(raw.qty, 10) || 1));
        const [m] = await sql`SELECT * FROM resto_menu_items WHERE id = ${menuId} AND restaurant_id = ${rid}`;
        if (!m) continue;
        if (!m.available) throw new Error(`Блюдо «${m.name}» сейчас недоступно`);
        await sql`INSERT INTO resto_order_items (order_id, menu_item_id, name, price, qty, comment, station, status)
          VALUES (${order.id}, ${m.id}, ${m.name}, ${m.price}, ${qty}, ${clean(raw.comment, 300)}, ${m.station}, 'new')`;
        stations.add(m.station); inserted++;
      }
      return { inserted, stations: [...stations] };
    };

    switch (action) {
      case "set_role": {
        if (!RESTO_ROLES.includes(body.role)) return bad("Неизвестная роль.");
        await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${auth.user.id}`;
        track(sql, auth.user.id, auth.workspace.id, "resto_set_role", body.role, {});
        return done({ role: body.role });
      }
      case "reset_resto": {
        const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${auth.workspace.id}`;
        if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) {
          return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
        }
        await resetResto(sql, auth.workspace.id);
        await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${auth.workspace.id}`;
        return done({ message: "Данные ресторана сброшены к исходному состоянию." });
      }
      case "seat_table": {
        if (!perm(["waiter", "host"])) return;
        const table = await getTable(body.tableId);
        if (!table) return bad("Стол не найден.");
        const guests = Math.max(1, Math.min(12, parseInt(body.guests, 10) || table.guests || 2));
        const waiterId = body.waiterId || (role === "waiter" ? actor.id : table.waiter_id);
        await sql`UPDATE resto_tables SET status = ${table.status === "free" ? "occupied" : table.status},
          guests = ${guests}, waiter_id = ${waiterId}, opened_at = COALESCE(opened_at, now()) WHERE id = ${table.id}`;
        await addActivity(sql, rid, actor, `Стол №${table.label}: размещено гостей — ${guests}`);
        return done({});
      }
      case "assign_waiter": {
        if (!perm(["host", "waiter"])) return;
        const table = await getTable(body.tableId);
        if (!table) return bad("Стол не найден.");
        const [w] = await sql`SELECT * FROM resto_staff WHERE id = ${body.waiterId} AND restaurant_id = ${rid} AND role = 'waiter'`;
        if (!w) return bad("Официант не найден.");
        await sql`UPDATE resto_tables SET waiter_id = ${w.id} WHERE id = ${table.id}`;
        await sql`UPDATE resto_orders SET waiter_id = ${w.id} WHERE table_id = ${table.id} AND status != 'closed'`;
        await notifyStaff(sql, rid, w.id, "table_assigned", `Стол №${table.label} закреплён за вами`, `${actor.name} назначил вас ответственным официантом.`);
        await addActivity(sql, rid, actor, `Стол №${table.label}: официант — ${w.name}`);
        return done({});
      }
      case "create_order": {
        if (!perm(["waiter", "host"])) return;
        const table = await getTable(body.tableId);
        if (!table) return bad("Стол не найден.");
        const items = Array.isArray(body.items) ? body.items : [];
        if (!items.length) return bad("Добавьте хотя бы одно блюдо.");
        const [active] = await sql`SELECT id FROM resto_orders WHERE table_id = ${table.id} AND status != 'closed' ORDER BY created_at DESC LIMIT 1`;
        if (active) return bad("У стола уже есть активный заказ. Добавьте блюда в него.", 409);
        const [firstWaiter] = await sql`SELECT id FROM resto_staff WHERE restaurant_id = ${rid} AND role = 'waiter' ORDER BY id LIMIT 1`;
        const waiterId = body.waiterId || (role === "waiter" ? actor.id : table.waiter_id) || (firstWaiter && firstWaiter.id);
        const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM resto_orders WHERE restaurant_id = ${rid}`;
        const number = "ORD-" + (1043 + (cnt ? cnt.c : 0));
        const guests = Math.max(1, Math.min(12, parseInt(body.guests, 10) || table.guests || 2));
        const [ord] = await sql`INSERT INTO resto_orders (restaurant_id, table_id, number, status, waiter_id, guests, comment)
          VALUES (${rid}, ${table.id}, ${number}, 'open', ${waiterId}, ${guests}, ${clean(body.comment, 500)}) RETURNING id`;
        let resItems;
        try { resItems = await insertItems({ id: ord.id }, items); }
        catch (e) { await sql`DELETE FROM resto_orders WHERE id = ${ord.id}`; return bad(e.message); }
        if (!resItems.inserted) { await sql`DELETE FROM resto_orders WHERE id = ${ord.id}`; return bad("Не удалось добавить блюда в заказ."); }
        await sql`UPDATE resto_tables SET guests = ${guests}, waiter_id = ${waiterId}, opened_at = COALESCE(opened_at, now()) WHERE id = ${table.id}`;
        await recomputeTable(sql, table.id);
        await notifyCooks(resItems.stations, table.label, number);
        await addActivity(sql, rid, actor, `Стол №${table.label}: заказ ${number} отправлен на кухню (${resItems.inserted} поз.)`);
        track(sql, auth.user.id, auth.workspace.id, "resto_order_created", "", { table: table.label });
        return done({ orderId: ord.id, number });
      }
      case "add_items": {
        if (!perm(["waiter", "host"])) return;
        const order = await getOrder(body.orderId);
        if (!order || order.status === "closed") return bad("Заказ не найден или уже закрыт.");
        if (order.status === "bill") return bad("Счёт уже запрошен — добавлять блюда нельзя.");
        const items = Array.isArray(body.items) ? body.items : [];
        if (!items.length) return bad("Добавьте хотя бы одно блюдо.");
        let resItems;
        try { resItems = await insertItems(order, items); }
        catch (e) { return bad(e.message); }
        const table = await getTable(order.table_id);
        if (table) await notifyCooks(resItems.stations, table.label, order.number);
        await recomputeTable(sql, order.table_id);
        await addActivity(sql, rid, actor, `Стол №${table ? table.label : "?"}: добавлены блюда (${resItems.inserted} поз.)`);
        return done({});
      }
      case "accept_item": {
        if (!perm(["cook"])) return;
        const [it] = await sql`SELECT * FROM resto_order_items WHERE id = ${body.itemId}`;
        if (!it || it.status !== "new") return bad("Позиция уже в работе или не найдена.");
        await sql`UPDATE resto_order_items SET status = 'cooking', started_at = now() WHERE id = ${it.id}`;
        return done({});
      }
      case "ready_item": {
        if (!perm(["cook"])) return;
        const [it] = await sql`SELECT oi.*, o.table_id, o.waiter_id, o.number FROM resto_order_items oi JOIN resto_orders o ON o.id = oi.order_id WHERE oi.id = ${body.itemId} AND o.restaurant_id = ${rid}`;
        if (!it || it.status === "ready" || it.status === "served") return bad("Позиция уже готова или не найдена.");
        await sql`UPDATE resto_order_items SET status = 'ready', ready_at = now() WHERE id = ${it.id}`;
        // one-time stock deduction by recipe
        if (!it.stock_deducted && it.menu_item_id) {
          const lines = await sql`SELECT ingredient_id, qty FROM resto_recipe_lines WHERE menu_item_id = ${it.menu_item_id}`;
          for (const line of lines) {
            const need = Number(line.qty) * it.qty;
            await sql`UPDATE resto_ingredients SET qty = qty - ${need} WHERE id = ${line.ingredient_id}`;
            await sql`INSERT INTO resto_movements (restaurant_id, ingredient_id, type, qty, note, actor) VALUES (${rid}, ${line.ingredient_id}, 'usage', ${-need}, ${`${it.name} ×${it.qty}`}, ${actor.name})`;
            const [ing] = await sql`SELECT * FROM resto_ingredients WHERE id = ${line.ingredient_id}`;
            if (ing && Number(ing.qty) < Number(ing.min_qty)) {
              const [mgr] = await sql`SELECT id FROM resto_staff WHERE restaurant_id = ${rid} AND role = 'manager' ORDER BY id LIMIT 1`;
              const [store] = await sql`SELECT id FROM resto_staff WHERE restaurant_id = ${rid} AND role = 'storekeeper' ORDER BY id LIMIT 1`;
              const msg = `Остаток «${ing.name}»: ${ing.qty} ${ing.unit} при минимуме ${ing.min_qty} ${ing.unit}.`;
              if (store) await notifyStaff(sql, rid, store.id, "stock_low", "Продукт ниже минимального остатка", msg);
              if (mgr) await notifyStaff(sql, rid, mgr.id, "stock_low", "Низкий остаток на складе", msg);
            }
          }
          await sql`UPDATE resto_order_items SET stock_deducted = true WHERE id = ${it.id}`;
        }
        const table = await getTable(it.table_id);
        if (it.waiter_id) await notifyStaff(sql, rid, it.waiter_id, "order_ready", `Стол №${table ? table.label : "?"}: блюдо готово`, `${it.name} ×${it.qty} можно подавать гостям.`);
        await recomputeTable(sql, it.table_id);
        await addActivity(sql, rid, actor, `Стол №${table ? table.label : "?"}: «${it.name}» готово, продукты списаны по рецептуре`);
        return done({});
      }
      case "serve_item": {
        if (!perm(["waiter", "host"])) return;
        const [it] = await sql`SELECT oi.*, o.table_id FROM resto_order_items oi JOIN resto_orders o ON o.id = oi.order_id WHERE oi.id = ${body.itemId} AND o.restaurant_id = ${rid}`;
        if (!it || it.status !== "ready") return bad("Позиция ещё не готова.");
        await sql`UPDATE resto_order_items SET status = 'served' WHERE id = ${it.id}`;
        await recomputeTable(sql, it.table_id);
        return done({});
      }
      case "call_admin": {
        if (!perm(["waiter"])) return;
        const table = await getTable(body.tableId);
        if (!table) return bad("Стол не найден.");
        const hosts = await sql`SELECT id FROM resto_staff WHERE restaurant_id = ${rid} AND role IN ('host','manager')`;
        for (const h of hosts) await notifyStaff(sql, rid, h.id, "call_admin", `Стол №${table.label} зовёт администратора`, `${actor.name} просит подойти к столу №${table.label}.`);
        await addActivity(sql, rid, actor, `Стол №${table.label}: вызван администратор`);
        return done({});
      }
      case "request_bill": {
        if (!perm(["waiter", "host"])) return;
        let order = body.orderId ? await getOrder(body.orderId) : null;
        if (!order && body.tableId) {
          const [o] = await sql`SELECT * FROM resto_orders WHERE table_id = ${body.tableId} AND status != 'closed' ORDER BY created_at DESC LIMIT 1`;
          order = o || null;
        }
        if (!order) return bad("У стола нет активного заказа.");
        await sql`UPDATE resto_orders SET status = 'bill' WHERE id = ${order.id}`;
        await recomputeTable(sql, order.table_id);
        const table = await getTable(order.table_id);
        const [cashier] = await sql`SELECT id FROM resto_staff WHERE restaurant_id = ${rid} AND role = 'cashier' ORDER BY id LIMIT 1`;
        if (cashier) await notifyStaff(sql, rid, cashier.id, "bill_requested", `Стол №${table ? table.label : "?"} запросил счёт`, "Счёт готов в разделе «Касса».");
        await addActivity(sql, rid, actor, `Стол №${table ? table.label : "?"}: запрошен счёт`);
        return done({});
      }
      case "pay_order": {
        if (!perm(["cashier", "host"])) return;
        const order = await getOrder(body.orderId);
        if (!order || order.status === "closed") return bad("Заказ не найден или уже оплачен.");
        const method = ["cash", "card", "split"].includes(body.method) ? body.method : "card";
        const items = await sql`SELECT price, qty FROM resto_order_items WHERE order_id = ${order.id}`;
        const total = items.reduce((a, i) => a + i.price * i.qty, 0);
        await sql`INSERT INTO resto_payments (restaurant_id, order_id, amount, method, cashier_id) VALUES (${rid}, ${order.id}, ${total}, ${method}, ${actor.id})`;
        await sql`UPDATE resto_orders SET status = 'closed', closed_at = now() WHERE id = ${order.id}`;
        const table = await getTable(order.table_id);
        await recomputeTable(sql, order.table_id);
        await addActivity(sql, rid, actor, `Стол №${table ? table.label : "?"}: оплачен заказ ${order.number} — ${fmt(total)} ₽ (${method === "cash" ? "наличные" : method === "card" ? "карта" : "разделённый счёт"})`);
        if (order.waiter_id) await notifyStaff(sql, rid, order.waiter_id, "table_paid", `Стол №${table ? table.label : "?"} оплачен и освобождён`, `Заказ ${order.number} — ${fmt(total)} ₽. Стол готов принять гостей.`);
        track(sql, auth.user.id, auth.workspace.id, "resto_paid", "", { method, total });
        return done({ total });
      }
      case "receive_stock": {
        if (!perm(["storekeeper"])) return;
        const qty = Number(body.qty);
        if (!(qty > 0)) return bad("Укажите количество больше нуля.");
        const [ing] = await sql`SELECT * FROM resto_ingredients WHERE id = ${body.ingredientId} AND restaurant_id = ${rid}`;
        if (!ing) return bad("Продукт не найден.");
        await sql`UPDATE resto_ingredients SET qty = qty + ${qty} WHERE id = ${ing.id}`;
        await sql`INSERT INTO resto_movements (restaurant_id, ingredient_id, type, qty, note, actor) VALUES (${rid}, ${ing.id}, 'receive', ${qty}, ${clean(body.note, 200) || "Приёмка поставки"}, ${actor.name})`;
        await addActivity(sql, rid, actor, `Склад: «${ing.name}» +${qty} ${ing.unit} (приёмка)`);
        return done({});
      }
      case "writeoff_stock": {
        if (!perm(["storekeeper"])) return;
        const qty = Number(body.qty);
        if (!(qty > 0)) return bad("Укажите количество больше нуля.");
        const [ing] = await sql`SELECT * FROM resto_ingredients WHERE id = ${body.ingredientId} AND restaurant_id = ${rid}`;
        if (!ing) return bad("Продукт не найден.");
        if (qty > Number(ing.qty)) return bad(`Нельзя списать больше остатка (${ing.qty} ${ing.unit}).`);
        await sql`UPDATE resto_ingredients SET qty = qty - ${qty} WHERE id = ${ing.id}`;
        await sql`INSERT INTO resto_movements (restaurant_id, ingredient_id, type, qty, note, actor) VALUES (${rid}, ${ing.id}, 'writeoff', ${-qty}, ${clean(body.reason, 200) || "Списание"}, ${actor.name})`;
        await addActivity(sql, rid, actor, `Склад: списание «${ing.name}» −${qty} ${ing.unit} (${clean(body.reason, 60) || "списание"})`);
        return done({});
      }
      case "add_ingredient": {
        if (!perm(["storekeeper"])) return;
        const name = clean(body.name, 120);
        if (!name) return bad("Укажите название продукта.");
        const qty = Math.max(0, Number(body.qty) || 0);
        const [row] = await sql`INSERT INTO resto_ingredients (restaurant_id, name, category, unit, qty, min_qty, price, supplier, expiry, storage)
          VALUES (${rid}, ${name}, ${clean(body.category, 80) || "Прочее"}, ${clean(body.unit, 20) || "кг"}, ${qty}, ${Math.max(0, Number(body.minQty) || 0)}, ${Math.max(0, Number(body.price) || 0)}, ${clean(body.supplier, 120)}, ${clean(body.expiry, 20) || null}, ${clean(body.storage, 80) || "Склад А"}) RETURNING id`;
        if (qty > 0) await sql`INSERT INTO resto_movements (restaurant_id, ingredient_id, type, qty, note, actor) VALUES (${rid}, ${row.id}, 'receive', ${qty}, 'Начальный остаток', ${actor.name})`;
        await addActivity(sql, rid, actor, `Склад: добавлен продукт «${name}»`);
        return done({});
      }
      case "toggle_availability": {
        if (!perm(["host"])) return;
        const [m] = await sql`SELECT * FROM resto_menu_items WHERE id = ${body.menuItemId} AND restaurant_id = ${rid}`;
        if (!m) return bad("Блюдо не найдено.");
        await sql`UPDATE resto_menu_items SET available = ${!m.available} WHERE id = ${m.id}`;
        await addActivity(sql, rid, actor, `Меню: «${m.name}» — ${m.available ? "временно недоступно" : "снова доступно"}`);
        return done({ available: !m.available });
      }
      case "send_chat": {
        const channel = clean(body.channel, 30);
        if (!["general", "kitchen", "waiters", "admins"].includes(channel)) return bad("Неизвестный канал.");
        const text = clean(body.text, 1000);
        if (!text) return bad("Сообщение пустое.");
        await sql`INSERT INTO resto_chat (restaurant_id, channel, author_staff_id, author_name, author_role, text)
          VALUES (${rid}, ${channel}, ${actor.id}, ${actor.name}, ${ROLE_LABELS_R[role] || role}, ${text})`;
        return done({});
      }
      case "publish_announcement": {
        if (!perm(["host"])) return;
        const text = clean(body.text, 600);
        if (!text) return bad("Текст объявления пустой.");
        await sql`INSERT INTO resto_announcements (restaurant_id, author_name, text) VALUES (${rid}, ${actor.name + " · " + (ROLE_LABELS_R[role] || role)}, ${text})`;
        await addActivity(sql, rid, actor, "Объявление: " + text.slice(0, 80));
        return done({});
      }
      case "mark_notifications_read": {
        if (profile) await sql`UPDATE resto_notifications SET is_read = true WHERE staff_id = ${profile.id} AND is_read = false`;
        return done({});
      }
      case "create_booking": {
        if (!perm(["host"])) return;
        const name = clean(body.name, 120), time = clean(body.time, 20);
        if (!name || !time) return bad("Укажите имя гостя и время.");
        await sql`INSERT INTO resto_bookings (restaurant_id, name, phone, time_text, guests) VALUES (${rid}, ${name}, ${clean(body.phone, 40)}, ${time}, ${Math.max(1, Math.min(20, parseInt(body.guests, 10) || 2))})`;
        await addActivity(sql, rid, actor, `Бронь: ${name}, ${time}`);
        return done({});
      }
      case "shift_toggle": {
        const targetId = body.staffId && role === "manager" ? body.staffId : actor.id;
        if (!targetId) return bad("Сотрудник не найден.");
        const today = new Date().toISOString().slice(0, 10);
        let [sh] = await sql`SELECT * FROM resto_shifts WHERE restaurant_id = ${rid} AND staff_id = ${targetId} AND date_text = ${today} LIMIT 1`;
        const nowHM = new Date().toTimeString().slice(0, 5);
        if (!sh) {
          [sh] = await sql`INSERT INTO resto_shifts (restaurant_id, staff_id, date_text, start_text, status) VALUES (${rid}, ${targetId}, ${today}, ${nowHM}, 'working') RETURNING id`;
        } else if (sh.status === "planned" || sh.status === "done") {
          await sql`UPDATE resto_shifts SET status = 'working', start_text = ${nowHM}, end_text = '' WHERE id = ${sh.id}`;
        } else {
          await sql`UPDATE resto_shifts SET status = 'done', end_text = ${nowHM} WHERE id = ${sh.id}`;
        }
        const nm = await staffName(targetId);
        await addActivity(sql, rid, actor, `Смена: ${nm} — ${sh && sh.status === "working" ? "завершил смену" : "начал смену"}`);
        return done({});
      }
      default:
        return bad("Неизвестное действие.", 400);
    }
  } catch (e) {
    console.error("resto-action failed:", e.message);
    return sendJson(res, 500, { ok: false, error: "Ошибка сервера." });
  }
}

// AUTO IMPORT PRO — state building + actions.
import {
  AUTOIMP_ROLES, AUTOIMP_ROLE_LABELS, CAR_STATUSES, CAR_STATUS_LABELS,
  COUNTRIES, RATES, MILESTONE_STAGES, STATUS_STAGE, PHOTO_SETS, DOC_TYPES,
  COMPANY, calcCost, fillMilestones,
  getAutoImpState, saveAutoImpState, resetAutoImp,
} from "./_autoimp.js";

function bad(msg, status = 400) { return { status, payload: { ok: false, error: msg } }; }
function done(payload = {}) { return { status: 200, payload: { ok: true, ...payload } }; }
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const CAPS = {
  owner: { dashboard: true, catalog: true, pipeline: true, auctions: true, logistics: true, calc: true, clients: true, finances: true, analytics: true, createCar: true, bid: true, reserve: true, sell: true, advance: true, docs: true },
  manager: { dashboard: true, catalog: true, pipeline: true, auctions: false, logistics: true, calc: true, clients: true, finances: false, analytics: false, createCar: false, bid: false, reserve: true, sell: true, advance: false, docs: true },
  buyer: { dashboard: false, catalog: true, pipeline: true, auctions: true, logistics: false, calc: true, clients: false, finances: false, analytics: false, createCar: true, bid: true, reserve: false, sell: false, advance: false, docs: true },
  logistics: { dashboard: false, catalog: true, pipeline: true, auctions: false, logistics: true, calc: false, clients: false, finances: false, analytics: false, createCar: false, bid: false, reserve: false, sell: false, advance: true, docs: true },
  accountant: { dashboard: true, catalog: true, pipeline: false, auctions: false, logistics: false, calc: true, clients: false, finances: true, analytics: false, createCar: false, bid: false, reserve: false, sell: true, advance: false, docs: true },
  client: { dashboard: false, catalog: true, pipeline: false, auctions: false, logistics: false, calc: false, clients: false, finances: false, analytics: false, createCar: false, bid: false, reserve: false, sell: false, advance: false, docs: true },
};

function enrichCar(state, c, role) {
  const country = COUNTRIES[c.country] || COUNTRIES.germany;
  const client = c.clientId ? state.clients.find((x) => x.id === c.clientId) : null;
  return {
    ...c,
    countryName: country.name,
    currency: c.currency,
    statusLabel: CAR_STATUS_LABELS[c.status] || c.status,
    totalRub: c.costs ? c.costs.totalRub : 0,
    clientName: client ? client.name : "",
    clientPhone: client ? client.phone : "",
    stageIdx: STATUS_STAGE[c.status] ?? -1,
    milestoneDone: (c.milestones || []).filter((m) => m.date).length,
  };
}

export async function buildAutoImpState(sql, biz, role, user) {
  const state = biz.state || (await getAutoImpState(sql, biz.workspaceId));
  const caps = CAPS[role] || CAPS.owner;
  const meClientId = state.settings.clientProfileId;
  const isClient = role === "client";

  let cars;
  if (isClient) {
    cars = state.cars.filter((c) => c.clientId === meClientId || c.status === "in_stock" || c.status === "auction").map((c) => {
      const e = enrichCar(state, c, role);
      if (c.clientId === meClientId) return e;
      return {
        id: e.id, name: e.name, year: e.year, color: e.color, countryName: e.countryName,
        currency: e.currency, status: e.status, statusLabel: e.statusLabel, photos: e.photos,
        engineCc: e.engineCc, powerHp: e.powerHp, mileageKm: e.mileageKm, grade: e.grade,
        salePriceRub: e.salePriceRub, totalRub: e.totalRub, drive: e.drive, transmission: e.transmission,
        priceForeign: e.priceForeign, milestones: [], clientName: "", clientId: null, costs: null, marginRub: null, own: false,
      };
    });
    cars.forEach((c) => { c.own = c.clientId === meClientId; });
  } else {
    cars = state.cars.map((c) => enrichCar(state, c, role));
  }

  const now = Date.now();
  const monthAgo = now - 30 * 86400e3;
  const inMonth = (f) => new Date(f.date).getTime() >= monthAgo;
  const byStatus = {};
  state.cars.forEach((c) => { byStatus[c.status] = (byStatus[c.status] || 0) + 1; });
  const byCountry = {};
  state.cars.forEach((c) => { byCountry[c.country] = (byCountry[c.country] || 0) + 1; });
  const profitByMonth = [];
  for (let i = 5; i >= 0; i--) {
    const d0 = new Date(now - i * 30 * 86400e3);
    const label = d0.toLocaleDateString("ru-RU", { month: "short" });
    const from = now - (i + 1) * 30 * 86400e3, to = now - i * 30 * 86400e3;
    let sum = 0;
    state.finances.forEach((f) => { const t = new Date(f.date).getTime(); if (t >= from && t < to) sum += f.type === "income" ? f.amount : -f.amount; });
    profitByMonth.push({ label, sum: Math.round(sum) });
  }
  const stats = {
    totalCars: state.cars.length,
    inStock: byStatus.in_stock || 0,
    inTransit: (byStatus.shipping || 0) + (byStatus.customs || 0) + (byStatus.bought || 0),
    onAuction: byStatus.auction || 0,
    reserved: byStatus.reserved || 0,
    sold: byStatus.sold || 0,
    stockValueRub: state.cars.filter((c) => c.status === "in_stock" || c.status === "reserved").reduce((a, c) => a + (c.costs ? c.costs.totalRub : 0), 0),
    revenueMonthRub: state.finances.filter((f) => f.type === "income" && inMonth(f)).reduce((a, f) => a + f.amount, 0),
    expenseMonthRub: state.finances.filter((f) => f.type === "expense" && inMonth(f)).reduce((a, f) => a + f.amount, 0),
    byStatus, byCountry, profitByMonth,
    endingSoon: state.cars.filter((c) => c.status === "auction" && c.endsAt && new Date(c.endsAt).getTime() - now < 48 * 3600e3).length,
  };

  const myClient = state.clients.find((c) => c.id === meClientId) || null;
  const myNotifs = state.notifications.filter((n) => n.toRole === role && (!n.toClientId || n.toClientId === meClientId));
  const docsByCar = {};
  state.documents.forEach((d) => { (docsByCar[d.carId] = docsByCar[d.carId] || []).push(d); });

  return {
    ok: true,
    role, roleLabel: AUTOIMP_ROLE_LABELS[role] || role, roles: AUTOIMP_ROLE_LABELS,
    caps,
    company: COMPANY,
    me: { clientId: meClientId, clientName: myClient ? myClient.name : "" },
    cars,
    clients: isClient ? (myClient ? [myClient] : []) : state.clients,
    staff: isClient ? state.staff.filter((s) => s.role === "manager") : state.staff,
    documents: isClient ? state.documents.filter((d) => { const c = state.cars.find((x) => x.id === d.carId); return c && c.clientId === meClientId; }) : state.documents,
    docsByCar: isClient ? Object.fromEntries(Object.entries(docsByCar).filter(([cid]) => { const c = state.cars.find((x) => x.id === Number(cid)); return c && c.clientId === meClientId; })) : docsByCar,
    finances: isClient ? [] : [...state.finances].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 120),
    notifications: myNotifs.slice(0, 30),
    unreadCount: myNotifs.filter((n) => !n.read).length,
    activity: [...state.activity].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 30),
    stats,
    settings: state.settings,
    canReset: role === "owner",
    dict: {
      statuses: CAR_STATUS_LABELS, countries: COUNTRIES, rates: RATES,
      milestoneStages: MILESTONE_STAGES, docTypes: DOC_TYPES,
      photoSets: Object.keys(PHOTO_SETS),
    },
  };
}

function notify(state, toRole, type, title, body, toClientId = null) {
  state.counters.notif++;
  state.notifications.push({ id: state.counters.notif, toRole, toClientId, type, title, body, at: new Date().toISOString(), read: false });
}
function logAct(state, actor, text) {
  state.counters.act++;
  state.activity.push({ id: state.counters.act, actor, text, at: new Date().toISOString() });
}
function actorName(state, role) {
  if (role === "client") { const c = state.clients.find((x) => x.id === state.settings.clientProfileId); return c ? c.name : "Клиент"; }
  if (role === "buyer") return "Байер";
  if (role === "logistics") return "Логист";
  if (role === "manager") return "Менеджер продаж";
  if (role === "accountant") return "Бухгалтер";
  return "Руководитель";
}
function fillUpTo(state, car, status) {
  const upto = STATUS_STAGE[status] ?? -1;
  if (!car.milestones) fillMilestones(car, -1, Date.now());
  const now = Date.now();
  car.milestones.forEach((m, i) => { if (i <= upto && !m.date) m.date = new Date(now - (upto - i) * 2 * 86400e3).toISOString(); });
}
const ADVANCE = { bought: "shipping", shipping: "customs", customs: "in_stock" };

export async function handleAutoImpAction(sql, { biz, role, user, body }) {
  const workspaceId = biz.workspaceId;
  let state = biz.state || (await getAutoImpState(sql, workspaceId));
  if (!state) return bad("Данные не найдены. Обновите страницу.", 404);
  const save = async (payload = {}) => { await saveAutoImpState(sql, workspaceId, state); return done(payload); };
  const actor = actorName(state, role);
  const can = (roles) => roles.includes(role) || role === "owner";
  const nowIso = () => new Date().toISOString();
  const getCar = (id) => state.cars.find((c) => c.id === Number(id));

  try {
    switch (body.action) {
      case "set_role": {
        if (!AUTOIMP_ROLES.includes(body.role)) return bad("Неизвестная роль.");
        await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${user.id}`;
        return done({ role: body.role });
      }
      case "reset_autoimp": {
        if (role !== "owner") return bad("Сброс доступен руководителю.", 403);
        const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${workspaceId}`;
        if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
        await resetAutoImp(sql, workspaceId);
        await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${workspaceId}`;
        return done({});
      }
      case "set_active_client": {
        const id = Number(body.clientId);
        if (!state.clients.find((c) => c.id === id)) return bad("Клиент не найден.");
        state.settings.clientProfileId = id;
        return save({ clientId: id });
      }
      case "create_car": {
        if (!can(["buyer", "manager"])) return bad("Недостаточно прав.", 403);
        const name = String(body.name || "").trim();
        if (!name) return bad("Укажите название автомобиля.");
        const set = PHOTO_SETS[body.photoSet] ? body.photoSet : "sonata";
        state.counters.car++;
        const car = {
          id: state.counters.car, name,
          year: Math.max(2010, num(body.year) || 2024),
          color: String(body.color || "—"),
          country: COUNTRIES[body.country] ? body.country : "korea",
          currency: (COUNTRIES[body.country] || {}).currency || "KRW",
          priceForeign: Math.max(0, num(body.priceForeign)),
          engineCc: Math.max(0, num(body.engineCc)),
          powerHp: Math.max(0, num(body.powerHp)),
          mileageKm: Math.max(0, num(body.mileageKm)),
          drive: String(body.drive || "Передний"),
          transmission: String(body.transmission || "АКПП"),
          grade: String(body.grade || "4.0 · B"),
          inspectorNote: String(body.inspectorNote || ""),
          status: "auction", clientId: null,
          photos: [...PHOTO_SETS[set]], photoSet: set,
          vin: String(body.vin || "—"), auctionName: String(body.auctionName || "Аукцион"),
          bidForeign: Math.round(Math.max(0, num(body.priceForeign)) * 0.92) || null,
          endsAt: new Date(Date.now() + 48 * 3600e3).toISOString(),
          createdAt: nowIso(),
        };
        car.costs = calcCost(car, new Date().getFullYear());
        car.salePriceRub = Math.round(car.costs.totalRub * 1.14 / 1000) * 1000;
        car.marginRub = car.salePriceRub - car.costs.totalRub;
        fillMilestones(car, -1, Date.now());
        state.cars.unshift(car);
        logAct(state, actor, "Добавил лот на аукцион: " + car.name);
        notify(state, "manager", "new_lot", "Новый лот: " + car.name, car.country ? COUNTRIES[car.country].name : "", null);
        return save({ carId: car.id });
      }
      case "place_bid": {
        if (!can(["buyer"])) return bad("Ставки делает байер.", 403);
        const car = getCar(body.carId);
        if (!car) return bad("Автомобиль не найден.");
        if (car.status !== "auction") return bad("Торги по этому автомобилю завершены.");
        const amt = num(body.amount);
        if (!(amt > 0)) return bad("Укажите сумму ставки.");
        if (car.bidForeign && amt <= car.bidForeign) return bad("Ставка должна быть выше текущей: " + fmtNum(car.bidForeign) + " " + car.currency + ".");
        car.bidForeign = amt;
        if (amt >= car.priceForeign) {
          car.status = "bought";
          fillUpTo(state, car, "bought");
          state.counters.fin++;
          state.finances.push({ id: state.counters.fin, date: nowIso(), type: "expense", category: "Покупка и импорт", amount: car.costs.totalRub, carId: car.id, description: "Выигран на аукционе: " + car.name, counterparty: COUNTRIES[car.country] ? COUNTRIES[car.country].name : "" });
          notify(state, "logistics", "bought", "Куплен автомобиль: " + car.name, "Готовьте отгрузку и документы", null);
          notify(state, "manager", "bought", "Выигран лот " + car.name, "Теперь в пути в Россию", null);
          logAct(state, actor, "Выиграл " + car.name + " за " + fmtNum(amt) + " " + car.currency);
        } else {
          logAct(state, actor, "Повысил ставку по " + car.name + ": " + fmtNum(amt) + " " + car.currency);
        }
        return save({ won: car.status === "bought" });
      }
      case "advance_car": {
        if (!can(["logistics", "manager"])) return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        if (!car) return bad("Автомобиль не найден.");
        const next = ADVANCE[car.status];
        if (!next) return bad("Дальше автомобиль ведёт менеджер: бронь и продажа.");
        car.status = next;
        fillUpTo(state, car, next);
        if (car.clientId) notify(state, "client", "progress", car.name + ": " + CAR_STATUS_LABELS[next], "Ваш автомобиль движется к выдаче", car.clientId);
        logAct(state, actor, car.name + " → " + CAR_STATUS_LABELS[next]);
        return save({});
      }
      case "reserve_car": {
        if (!can(["manager"])) return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        const client = state.clients.find((c) => c.id === Number(body.clientId));
        if (!car || !client) return bad("Автомобиль или клиент не найдены.");
        if (car.status === "reserved") return bad("Автомобиль уже забронирован.");
        if (!["in_stock", "shipping", "customs"].includes(car.status)) return bad("Бронировать можно автомобиль в наличии или в пути.");
        if (client.carId && client.carId !== car.id) return bad("У клиента уже есть автомобиль в работе.");
        car.status = "reserved"; car.clientId = client.id;
        car.salePriceRub = num(body.salePriceRub) > 0 ? num(body.salePriceRub) : (car.salePriceRub || Math.round(car.costs.totalRub * 1.14 / 1000) * 1000);
        car.marginRub = car.salePriceRub - car.costs.totalRub;
        client.carId = car.id; client.stage = "reserved";
        fillUpTo(state, car, "reserved");
        notify(state, "client", "reserved", "Автомобиль забронирован за вами", car.name + " ждёт оформления и выдачи", client.id);
        logAct(state, actor, "Забронировал " + car.name + " за " + client.name);
        return save({});
      }
      case "release_car": {
        if (!can(["manager"])) return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        if (!car || car.status !== "reserved") return bad("Автомобиль не в брони.");
        const client = state.clients.find((c) => c.id === car.clientId);
        if (client && client.stage === "reserved") client.stage = "in_work";
        car.status = car.milestones && car.milestones[6] && car.milestones[6].date ? "in_stock" : "in_stock";
        car.clientId = null;
        logAct(state, actor, "Снял бронь с " + car.name);
        return save({});
      }
      case "sell_car": {
        if (!can(["manager", "accountant"])) return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        if (!car) return bad("Автомобиль не найден.");
        if (!["reserved", "in_stock"].includes(car.status)) return bad("Продать можно автомобиль в наличии или в брони.");
        car.status = "sold";
        fillUpTo(state, car, "sold");
        const client = car.clientId ? state.clients.find((c) => c.id === car.clientId) : null;
        if (client) { client.stage = "done"; client.spentRub += car.salePriceRub; }
        state.counters.fin++;
        state.finances.push({ id: state.counters.fin, date: nowIso(), type: "income", category: "Продажа автомобиля", amount: car.salePriceRub, carId: car.id, description: "Продажа " + car.name, counterparty: client ? client.name : "" });
        if (client) notify(state, "client", "sold", "Ваш автомобиль готов к выдаче", car.name + " — можно забирать", client.id);
        logAct(state, actor, "Продал " + car.name + " за " + fmtNum(car.salePriceRub) + " ₽");
        return save({});
      }
      case "create_client": {
        if (!can(["manager"])) return bad("Недостаточно прав.", 403);
        const name = String(body.name || "").trim();
        if (!name) return bad("Укажите имя клиента.");
        state.counters.client++;
        const client = { id: state.counters.client, name, phone: String(body.phone || ""), email: String(body.email || ""), source: String(body.source || "Сайт"), wants: String(body.wants || ""), budgetRub: Math.max(0, num(body.budgetRub)), stage: "new", carId: null, managerId: (state.staff.find((s) => s.role === "manager") || {}).id || null, spentRub: 0, note: String(body.note || "") };
        state.clients.push(client);
        logAct(state, actor, "Добавил клиента: " + name);
        return save({ clientId: client.id });
      }
      case "add_document": {
        if (role === "client") return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        if (!car) return bad("Автомобиль не найден.");
        const type = DOC_TYPES[body.type] ? body.type : "inspection";
        state.counters.doc++;
        const pool = PHOTO_SETS[car.photoSet] || car.photos || [];
        const file = type === "inspection" || type === "photo_extra" ? pool[state.counters.doc % pool.length] : null;
        state.documents.push({ id: state.counters.doc, carId: car.id, type, name: file ? file.split("/").pop() : type + "-" + car.id + "-" + state.counters.doc + ".pdf", at: nowIso(), by: actor });
        logAct(state, actor, "Добавил документ к " + car.name + ": " + DOC_TYPES[type]);
        return save({});
      }
      case "add_photo": {
        if (role === "client") return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        if (!car) return bad("Автомобиль не найден.");
        const file = String(body.photo || "");
        const all = Object.values(PHOTO_SETS).flat();
        if (!all.includes(file)) return bad("Файл не из галереи.");
        if (!car.photos.includes(file)) car.photos.push(file);
        state.counters.doc++;
        state.documents.push({ id: state.counters.doc, carId: car.id, type: "photo_extra", name: file.split("/").pop(), at: nowIso(), by: actor });
        return save({});
      }
      case "update_car_price": {
        if (!can(["manager"])) return bad("Недостаточно прав.", 403);
        const car = getCar(body.carId);
        if (!car) return bad("Автомобиль не найден.");
        const price = Math.max(0, num(body.salePriceRub));
        if (!(price > 0)) return bad("Укажите цену.");
        car.salePriceRub = price;
        car.marginRub = price - (car.costs ? car.costs.totalRub : 0);
        return save({});
      }
      case "add_finance": {
        if (!can(["accountant"])) return bad("Недостаточно прав.", 403);
        const amount = num(body.amount);
        if (!(amount > 0)) return bad("Укажите сумму.");
        state.counters.fin++;
        state.finances.push({ id: state.counters.fin, date: nowIso(), type: body.type === "income" ? "income" : "expense", category: String(body.category || "Прочее"), amount, carId: body.carId ? Number(body.carId) : null, description: String(body.description || ""), counterparty: String(body.counterparty || "") });
        logAct(state, actor, "Внёс операцию: " + fmtNum(amount) + " ₽");
        return save({});
      }
      case "mark_notifications_read": {
        state.notifications.forEach((n) => { if (n.toRole === role && (!n.toClientId || n.toClientId === state.settings.clientProfileId)) n.read = true; });
        return save({});
      }
      default:
        return bad("Неизвестное действие.");
    }
  } catch (e) {
    console.error("[autoimp action]", body && body.action, e.message);
    return bad("Ошибка сервера.");
  }
}
function fmtNum(n) { return Math.round(n || 0).toLocaleString("ru-RU"); }

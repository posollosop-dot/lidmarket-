// PHUKET RENT FLOW — state building + actions.
import {
  PHUKET_ROLES, PHUKET_ROLE_LABELS, CATEGORIES, CATEGORY_ICONS,
  VEHICLE_STATUS_LABELS, RENTAL_STATUS_LABELS, PAYMENT_TYPES, PAY_METHODS,
  MAINT_TYPES, MAINT_STATUS_LABELS, EXTRAS, POINTS, COMPANY,
  calcPrice, extrasPrice, daysBetween,
  getPhuketState, savePhuketState, resetPhuket,
} from "./_phuket.js";

function bad(msg, status = 400) { return { status, payload: { ok: false, error: msg } }; }
function done(payload = {}) { return { status: 200, payload: { ok: true, ...payload } }; }
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const CAPS = {
  owner:     { dashboard: true, catalog: true, bookings: true, rentals: true, clients: true, delivery: true, finances: true, maintenance: true, prices: true, createBooking: true, issue: true, payments: true, maintAdd: true },
  manager:   { dashboard: true, catalog: true, bookings: true, rentals: true, clients: true, delivery: true, finances: true, maintenance: true, prices: true, createBooking: true, issue: true, payments: true, maintAdd: true },
  admin:     { dashboard: true, catalog: true, bookings: true, rentals: true, clients: true, delivery: true, finances: false, maintenance: true, prices: true, createBooking: true, issue: true, payments: true, maintAdd: true },
  booker:    { dashboard: true, catalog: true, bookings: true, rentals: true, clients: true, delivery: true, finances: false, maintenance: false, prices: true, createBooking: true, issue: true, payments: true, maintAdd: false },
  deliverer: { dashboard: true, catalog: true, bookings: false, rentals: true, clients: true, delivery: true, finances: false, maintenance: false, prices: false, createBooking: false, issue: true, payments: false, maintAdd: false },
  mechanic:  { dashboard: true, catalog: true, bookings: false, rentals: false, clients: false, delivery: false, finances: false, maintenance: true, prices: false, createBooking: false, issue: false, payments: false, maintAdd: true },
  accountant:{ dashboard: true, catalog: true, bookings: false, rentals: true, clients: true, delivery: false, finances: true, maintenance: false, prices: true, createBooking: false, issue: false, payments: true, maintAdd: false },
};

const D = 86400e3;
function pointName(id) { const p = POINTS.find((x) => x.id === id); return p ? p.name : "—"; }

function enrichVehicle(state, v) {
  const now = Date.now();
  const activeRental = state.rentals.find((r) => r.vehicleId === v.id && r.status === "active");
  const futureRes = state.rentals.filter((r) => r.vehicleId === v.id && r.status === "reserved").sort((a, b) => (a.startAt < b.startAt ? -1 : 1))[0];
  let status = v.status;
  if (status !== "maintenance") {
    if (activeRental) status = "rented";
    else if (futureRes) status = "reserved";
    else status = "available";
  }
  return {
    ...v, status,
    statusLabel: VEHICLE_STATUS_LABELS[status] || status,
    categoryLabel: CATEGORIES[v.category] || v.category,
    pointName: pointName(v.pointId),
    rentalNowId: activeRental ? activeRental.id : null,
    nextRentalAt: futureRes ? futureRes.startAt : null,
    serviceInDays: v.nextServiceAt ? Math.ceil((new Date(v.nextServiceAt).getTime() - now) / D) : null,
  };
}

function enrichRental(state, r) {
  const v = state.vehicles.find((x) => x.id === r.vehicleId);
  const c = state.clients.find((x) => x.id === r.clientId);
  const staffById = (id) => (state.staff.find((s) => s.id === id) || {}).name || "—";
  const pays = state.payments.filter((p) => p.rentalId === r.id);
  const paidRental = pays.filter((p) => ["rental", "extra"].includes(p.type)).reduce((a, p) => a + p.amount, 0);
  const depositHeld = pays.filter((p) => p.type === "deposit").reduce((a, p) => a + p.amount, 0)
    - pays.filter((p) => p.type === "refund").reduce((a, p) => a + p.amount, 0);
  const now = Date.now();
  const isOverdue = r.status === "active" && new Date(r.endAt).getTime() < now;
  const lateDays = isOverdue ? Math.ceil((now - new Date(r.endAt).getTime()) / D) : 0;
  return {
    ...r,
    vehicleName: v ? v.name : "—", vehiclePhoto: v ? v.photo : "", vehiclePlate: v ? v.number : "",
    vehicleCategory: v ? v.category : "",
    clientName: c ? c.name : "—", clientPhone: c ? c.phone : "",
    issuedByName: r.issuedById ? staffById(r.issuedById) : "—",
    deliveryStaffName: r.delivery && r.delivery.staffId ? staffById(r.delivery.staffId) : "—",
    pointName: pointName(r.delivery ? r.delivery.pointId : v?.pointId),
    paidRental, depositHeld, depositPaid: pays.some((p) => p.type === "deposit"),
    payments: pays.sort((a, b) => (a.at < b.at ? 1 : -1)),
    isOverdue, lateDays,
    displayStatus: r.status === "active" && isOverdue ? "overdue" : r.status,
  };
}

function overlapConflict(state, vehicleId, startMs, endMs, excludeId = null) {
  return state.rentals.find((r) =>
    r.vehicleId === vehicleId && r.id !== excludeId &&
    ["reserved", "active"].includes(r.status) &&
    new Date(r.startAt).getTime() < endMs && new Date(r.endAt).getTime() > startMs);
}

export async function buildPhuketState(sql, biz, role, user) {
  const state = biz.state || (await getPhuketState(sql, biz.workspaceId));
  const caps = CAPS[role] || CAPS.owner;
  const now = Date.now();
  const vehicles = state.vehicles.map((v) => enrichVehicle(state, v));
  const rentals = state.rentals.map((r) => enrichRental(state, r)).sort((a, b) => (a.startAt < b.startAt ? 1 : -1));
  const clients = state.clients.map((c) => {
    const mine = rentals.filter((r) => r.clientId === c.id);
    return {
      ...c,
      rentalsCount: mine.length,
      activeRentals: mine.filter((r) => r.status === "active").length,
      paidTotal: mine.reduce((a, r) => a + (r.paidRental || 0), 0),
    };
  }).sort((a, b) => b.paidTotal - a.paidTotal);

  const payIn = (ms) => state.payments.filter((p) => ["rental", "extra"].includes(p.type) && new Date(p.at).getTime() >= ms);
  const monthAgo = now - 30 * D;
  const revenueMonth = payIn(monthAgo).reduce((a, p) => a + p.amount, 0);
  const revenueToday = payIn(now - D).filter((p) => new Date(p.at).toDateString() === new Date().toDateString()).reduce((a, p) => a + p.amount, 0);
  const expenseMonth = state.maintenance.filter((m) => new Date(m.date).getTime() >= monthAgo).reduce((a, m) => a + m.cost, 0);
  const depositsHeld = rentals.filter((r) => ["reserved", "active"].includes(r.status)).reduce((a, r) => a + Math.max(0, r.depositHeld), 0);
  const refundsMonth = state.payments.filter((p) => p.type === "refund" && new Date(p.at).getTime() >= monthAgo).reduce((a, p) => a + p.amount, 0);

  const revenueByDay = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now - i * D);
    const sum = payIn(now - 7 * D).filter((p) => new Date(p.at).toDateString() === d.toDateString()).reduce((a, p) => a + p.amount, 0);
    revenueByDay.push({ label: d.toLocaleDateString("ru-RU", { weekday: "short" }), sum });
  }
  const byCategory = {};
  rentals.filter((r) => r.status === "completed").forEach((r) => {
    const cat = r.vehicleCategory || "scooter";
    byCategory[cat] = (byCategory[cat] || 0) + (r.paidRental || 0);
  });

  const activeRentals = rentals.filter((r) => r.status === "active");
  const overdue = activeRentals.filter((r) => r.isOverdue);
  const upcomingReturns = activeRentals.filter((r) => !r.isOverdue).sort((a, b) => (a.endAt < b.endAt ? -1 : 1)).slice(0, 6);
  const upcomingBookings = rentals.filter((r) => r.status === "reserved").sort((a, b) => (a.startAt < b.startAt ? -1 : 1)).slice(0, 6);
  const serviceSoon = vehicles.filter((v) => v.serviceInDays !== null && v.serviceInDays <= 7 && v.status !== "maintenance")
    .sort((a, b) => a.serviceInDays - b.serviceInDays).slice(0, 5);
  const alerts = [
    ...overdue.slice(0, 6).map((r) => ({ kind: "overdue", rentalId: r.id, text: "Просрочен возврат: " + r.vehicleName + " · " + r.clientName })),
    ...serviceSoon.slice(0, 4).map((v) => ({ kind: "service", vehicleId: v.id, text: "Скоро ТО: " + v.name + (v.serviceInDays < 0 ? " (просрочено)" : " через " + v.serviceInDays + " дн.") })),
  ];

  const stats = {
    vehiclesTotal: vehicles.length,
    vehiclesFree: vehicles.filter((v) => v.status === "available").length,
    vehiclesReserved: vehicles.filter((v) => v.status === "reserved").length,
    vehiclesRented: vehicles.filter((v) => v.status === "rented").length,
    vehiclesMaintenance: vehicles.filter((v) => v.status === "maintenance").length,
    occupancy: vehicles.length ? Math.round((vehicles.filter((v) => ["rented", "reserved"].includes(v.status)).length / vehicles.length) * 100) : 0,
    rentalsActive: activeRentals.length,
    rentalsOverdue: overdue.length,
    bookingsUpcoming: rentals.filter((r) => r.status === "reserved").length,
    revenueToday, revenueMonth, refundsMonth, expenseMonth,
    profitMonth: revenueMonth - expenseMonth,
    depositsHeld,
    completedMonth: rentals.filter((r) => r.status === "completed" && new Date(r.endAt).getTime() >= monthAgo).length,
    revenueByDay,
    byCategory: Object.keys(byCategory).map((k) => ({ category: k, label: CATEGORIES[k] || k, icon: CATEGORY_ICONS[k] || "", sum: byCategory[k] })).sort((a, b) => b.sum - a.sum),
    upcomingReturns, upcomingBookings, alerts,
  };

  const myNotifs = state.notifications.filter((n) => n.toRole === role);
  return {
    ok: true,
    role, roleLabel: PHUKET_ROLE_LABELS[role] || role, roles: PHUKET_ROLE_LABELS,
    caps, company: COMPANY,
    me: { name: (state.staff.find((s) => s.role === role) || {}).name || PHUKET_ROLE_LABELS[role] || "" },
    vehicles, rentals, clients, staff: state.staff,
    payments: [...state.payments].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 120),
    maintenance: [...state.maintenance].sort((a, b) => (a.date < b.date ? 1 : -1)),
    notifications: myNotifs.slice(0, 30),
    unreadCount: myNotifs.filter((n) => !n.read).length,
    activity: [...state.activity].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 30),
    stats,
    settings: state.settings,
    canReset: role === "owner",
    dict: {
      categories: CATEGORIES, categoryIcons: CATEGORY_ICONS,
      vehicleStatuses: VEHICLE_STATUS_LABELS, rentalStatuses: RENTAL_STATUS_LABELS,
      paymentTypes: PAYMENT_TYPES, payMethods: PAY_METHODS,
      maintTypes: MAINT_TYPES, maintStatuses: MAINT_STATUS_LABELS,
      extras: EXTRAS, points: POINTS,
    },
  };
}

function notify(state, toRole, type, title, body) {
  state.counters.notif++;
  state.notifications.push({ id: state.counters.notif, toRole, type, title, body, at: new Date().toISOString(), read: false });
}
function logAct(state, actor, text) {
  state.counters.act++;
  state.activity.push({ id: state.counters.act, actor, text, at: new Date().toISOString() });
}
function actorName(state, role) {
  const s = state.staff.find((x) => x.role === role);
  return s ? s.name : (PHUKET_ROLE_LABELS[role] || "Сотрудник");
}
function addPayment(state, rental, type, amount, method, byId) {
  if (!num(amount)) return null;
  state.counters.payment++;
  const p = { id: state.counters.payment, rentalId: rental.id, type, amount: Math.round(num(amount)), method: method || "cash", at: new Date().toISOString(), byId: byId || null };
  state.payments.push(p);
  return p;
}

export async function handlePhuketAction(sql, { biz, role, user, body }) {
  const workspaceId = biz.workspaceId;
  let state = biz.state || (await getPhuketState(sql, workspaceId));
  if (!state) return bad("Данные не найдены. Обновите страницу.", 404);
  const save = async (payload = {}) => { await savePhuketState(sql, workspaceId, state); return done(payload); };
  const actor = actorName(state, role);
  const can = (roles) => roles.includes(role) || role === "owner";
  const nowIso = () => new Date().toISOString();
  const D = 86400e3;

  try {
    switch (body.action) {
      case "set_role": {
        if (!PHUKET_ROLES.includes(body.role)) return bad("Неизвестная роль.");
        await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${user.id}`;
        state = await getPhuketState(sql, workspaceId);
        return done({ role: body.role });
      }
      case "reset_phuket": {
        if (role !== "owner") return bad("Сброс доступен собственнику.", 403);
        const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${workspaceId}`;
        if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
        await resetPhuket(sql, workspaceId);
        await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${workspaceId}`;
        return done({});
      }
      case "create_booking": {
        if (!can(["booker", "admin", "manager"])) return bad("Недостаточно прав для создания бронирования.", 403);
        const vehicle = state.vehicles.find((v) => v.id === Number(body.vehicleId));
        if (!vehicle) return bad("Техника не найдена.");
        if (vehicle.status === "maintenance") return bad("Техника на обслуживании и недоступна для бронирования.");
        let client = state.clients.find((c) => c.id === Number(body.clientId));
        if (!client && body.newClient && body.newClient.name) {
          state.counters.client++;
          client = {
            id: state.counters.client, name: String(body.newClient.name).slice(0, 80),
            phone: String(body.newClient.phone || "").slice(0, 40),
            passport: String(body.newClient.passport || "").slice(0, 30),
            passportExpiry: body.newClient.passportExpiry || nowIso(),
            nationality: String(body.newClient.nationality || "—").slice(0, 40), natFlag: "🌍",
            license: String(body.newClient.license || "A").slice(0, 10),
            rating: 5, problem: false, notes: "", createdAt: nowIso(),
          };
          state.clients.push(client);
        }
        if (!client) return bad("Выберите или создайте клиента.");
        const startMs = new Date(body.startAt).getTime();
        const endMs = new Date(body.endAt).getTime();
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return bad("Некорректные даты аренды.");
        const conflict = overlapConflict(state, vehicle.id, startMs, endMs);
        if (conflict) return bad("Техника уже занята на этот период (аренда " + conflict.number + ").", 409);
        const days = daysBetween(body.startAt, body.endAt);
        const extras = Array.isArray(body.extras) ? body.extras.filter((k) => EXTRAS.some((e) => e.key === k)) : [];
        const base = calcPrice(vehicle, days);
        const exTotal = extrasPrice(extras, days);
        state.counters.rental++; state.counters.contract++;
        const rental = {
          id: state.counters.rental,
          number: "PR-26-" + String(1000 + state.counters.rental),
          contractNo: "CT-" + String(100 + state.counters.contract),
          vehicleId: vehicle.id, clientId: client.id,
          startAt: new Date(startMs).toISOString(), endAt: new Date(endMs).toISOString(), actualReturnAt: null,
          days, priceTotal: base + exTotal, basePrice: base, extrasTotal: exTotal, extras,
          deposit: num(body.deposit) || vehicle.deposit, extraCharges: 0,
          status: "reserved", issuedById: null, issueFuel: null, returnFuel: null,
          issueNote: "", returnNote: "",
          delivery: {
            needed: !!body.deliveryNeeded, pointId: body.deliveryPointId || vehicle.pointId,
            address: String(body.deliveryAddress || "").slice(0, 160),
            staffId: Number(body.deliveryStaffId) || null, status: body.deliveryNeeded ? "pending" : "none", at: null,
          },
          comments: [], createdAt: nowIso(),
        };
        state.rentals.push(rental);
        if (body.depositPaid && rental.deposit > 0) addPayment(state, rental, "deposit", rental.deposit, body.depositMethod || "cash", null);
        if (body.prepaid) addPayment(state, rental, "rental", rental.priceTotal, body.payMethod || "card", null);
        logAct(state, actor, "создал бронирование " + rental.number + " (" + vehicle.name + ")");
        notify(state, "admin", "booking", "Новое бронирование", rental.number + " · " + vehicle.name + " · " + client.name);
        notify(state, "booker", "booking", "Новое бронирование", rental.number + " · " + vehicle.name);
        return save({ rentalId: rental.id, number: rental.number });
      }
      case "cancel_booking": {
        if (!can(["booker", "admin", "manager"])) return bad("Недостаточно прав.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r) return bad("Аренда не найдена.", 404);
        if (r.status !== "reserved") return bad("Отменить можно только активную бронь.");
        r.status = "cancelled"; r.cancelReason = String(body.reason || "Отменено клиентом").slice(0, 160);
        logAct(state, actor, "отменил бронирование " + r.number);
        return save({});
      }
      case "reschedule_booking": {
        if (!can(["booker", "admin", "manager"])) return bad("Недостаточно прав.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r || r.status !== "reserved") return bad("Перенести можно только запланированную аренду.");
        const vehicle = state.vehicles.find((v) => v.id === r.vehicleId);
        const startMs = new Date(body.startAt).getTime(), endMs = new Date(body.endAt).getTime();
        if (!Number.isFinite(startMs) || endMs <= startMs) return bad("Некорректные даты.");
        const conflict = overlapConflict(state, vehicle.id, startMs, endMs, r.id);
        if (conflict) return bad("Техника уже занята на этот период (" + conflict.number + ").", 409);
        const days = daysBetween(body.startAt, body.endAt);
        r.startAt = new Date(startMs).toISOString(); r.endAt = new Date(endMs).toISOString(); r.days = days;
        r.basePrice = calcPrice(vehicle, days);
        r.extrasTotal = extrasPrice(r.extras, days);
        r.priceTotal = r.basePrice + r.extrasTotal;
        logAct(state, actor, "перенёс аренду " + r.number);
        return save({});
      }
      case "issue_vehicle": {
        if (!can(["booker", "admin", "manager", "deliverer"])) return bad("Недостаточно прав для выдачи.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r || r.status !== "reserved") return bad("Выдать можно только забронированную аренду.");
        const vehicle = state.vehicles.find((v) => v.id === r.vehicleId);
        r.status = "active"; r.issuedAt = nowIso();
        r.issuedById = (state.staff.find((s) => s.role === role) || {}).id || Number(body.staffId) || null;
        r.issueFuel = num(body.fuelLevel) || null;
        r.issueNote = String(body.conditionNote || "").slice(0, 300);
        if (vehicle) vehicle.status = "rented";
        if (r.delivery && r.delivery.needed) { r.delivery.status = "delivered"; r.delivery.at = nowIso(); }
        if (num(body.depositCash) > 0) addPayment(state, r, "deposit", num(body.depositCash), "cash", r.issuedById);
        logAct(state, actor, "выдал " + (vehicle ? vehicle.name : "") + " по аренде " + r.number);
        notify(state, "admin", "issue", "Техника выдана", r.number + " · клиент получил технику");
        return save({});
      }
      case "return_vehicle": {
        if (!can(["booker", "admin", "manager", "deliverer"])) return bad("Недостаточно прав для возврата.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r || r.status !== "active") return bad("Вернуть можно только активную аренду.");
        const vehicle = state.vehicles.find((v) => v.id === r.vehicleId);
        const now = Date.now();
        r.status = "completed"; r.actualReturnAt = nowIso();
        r.returnFuel = num(body.fuelLevel) || null;
        r.returnNote = String(body.conditionNote || "").slice(0, 300);
        const endMs = new Date(r.endAt).getTime();
        const lateDays = now > endMs ? Math.ceil((now - endMs) / D) : 0;
        const lateFee = vehicle ? lateDays * vehicle.priceDay : 0;
        const damage = num(body.damageCost);
        const extra = lateFee + damage;
        if (extra > 0) {
          r.extraCharges = (r.extraCharges || 0) + extra;
          addPayment(state, r, "extra", extra, body.payMethod || "cash", r.issuedById);
        }
        const pays = state.payments.filter((p) => p.rentalId === r.id);
        const held = pays.filter((p) => p.type === "deposit").reduce((a, p) => a + p.amount, 0)
          - pays.filter((p) => p.type === "refund").reduce((a, p) => a + p.amount, 0);
        if (held > 0 && body.refundDeposit !== false) addPayment(state, r, "refund", held, body.payMethod || "cash", r.issuedById);
        if (r.delivery) { r.delivery.status = "returned"; r.delivery.at = nowIso(); }
        if (vehicle) {
          if (damage >= 6000) {
            vehicle.status = "maintenance";
            state.counters.maint++;
            state.maintenance.push({ id: state.counters.maint, vehicleId: vehicle.id, type: "Ремонт двигателя", cost: damage, date: nowIso(), mechanicId: (state.staff.find((s) => s.role === "mechanic") || {}).id || null, status: "in_progress", note: "Повреждение после аренды " + r.number, nextDueAt: new Date(now + 60 * D).toISOString() });
            notify(state, "mechanic", "repair", "Техника на ремонте", vehicle.name + " после аренды " + r.number);
          } else {
            vehicle.status = "available";
          }
        }
        logAct(state, actor, "принял возврат " + r.number + (lateFee ? " · просрочка " + lateDays + " дн. +" + lateFee + " ฿" : "") + (damage ? " · ущерб +" + damage + " ฿" : ""));
        return save({ lateFee, damage });
      }
      case "extend_rental": {
        if (!can(["booker", "admin", "manager", "deliverer"])) return bad("Недостаточно прав.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r || r.status !== "active") return bad("Продлить можно только активную аренду.");
        const vehicle = state.vehicles.find((v) => v.id === r.vehicleId);
        const addDays = Math.max(1, Math.round(num(body.days) || 1));
        const newEnd = new Date(r.endAt).getTime() + addDays * D;
        const conflict = overlapConflict(state, vehicle.id, new Date(r.endAt).getTime(), newEnd, r.id);
        if (conflict) return bad("На новые даты техника уже забронирована (" + conflict.number + ").", 409);
        const cost = addDays * (vehicle ? vehicle.priceDay : 0);
        r.endAt = new Date(newEnd).toISOString();
        r.days = daysBetween(r.startAt, r.endAt);
        r.priceTotal += cost; r.extraCharges = (r.extraCharges || 0) + cost;
        if (body.paidNow !== false) addPayment(state, r, "extra", cost, body.payMethod || "cash", r.issuedById);
        logAct(state, actor, "продлил аренду " + r.number + " на " + addDays + " дн. (+" + cost + " ฿)");
        return save({ cost });
      }
      case "add_payment": {
        if (!can(["admin", "manager", "accountant", "booker"])) return bad("Недостаточно прав для платежей.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.rentalId));
        if (!r) return bad("Аренда не найдена.", 404);
        if (!["rental", "deposit", "refund", "extra"].includes(body.type)) return bad("Неверный тип платежа.");
        if (num(body.amount) <= 0) return bad("Сумма должна быть больше нуля.");
        addPayment(state, r, body.type, num(body.amount), body.method || "cash", (state.staff.find((s) => s.role === role) || {}).id || null);
        logAct(state, actor, "добавил платёж " + num(body.amount) + " ฿ (" + (PAYMENT_TYPES[body.type] || body.type) + ") · " + r.number);
        return save({});
      }
      case "add_rental_comment": {
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r) return bad("Аренда не найдена.", 404);
        const text = String(body.text || "").trim().slice(0, 400);
        if (!text) return bad("Пустой комментарий.");
        r.comments = r.comments || [];
        r.comments.push({ by: actor, text, at: nowIso() });
        return save({});
      }
      case "assign_delivery": {
        if (!can(["booker", "admin", "manager", "deliverer"])) return bad("Недостаточно прав.", 403);
        const r = state.rentals.find((x) => x.id === Number(body.id));
        if (!r) return bad("Аренда не найдена.", 404);
        r.delivery = r.delivery || { needed: false, pointId: null, address: "", staffId: null, status: "none", at: null };
        if (body.staffId !== undefined) r.delivery.staffId = Number(body.staffId) || null;
        if (body.status) r.delivery.status = body.status;
        if (body.address !== undefined) r.delivery.address = String(body.address).slice(0, 200);
        if (body.pointId) r.delivery.pointId = body.pointId;
        logAct(state, actor, "обновил доставку по аренде " + r.number);
        return save({});
      }
      case "add_client": {
        if (!can(["booker", "admin", "manager", "accountant"])) return bad("Недостаточно прав.", 403);
        if (!String(body.name || "").trim()) return bad("Укажите имя клиента.");
        state.counters.client++;
        const c = {
          id: state.counters.client, name: String(body.name).slice(0, 80),
          phone: String(body.phone || "").slice(0, 40), passport: String(body.passport || "").slice(0, 30),
          passportExpiry: body.passportExpiry || nowIso(),
          nationality: String(body.nationality || "—").slice(0, 40), natFlag: String(body.natFlag || "🌍").slice(0, 4),
          license: String(body.license || "A").slice(0, 10), rating: 5, problem: false, notes: "",
          createdAt: nowIso(),
        };
        state.clients.push(c);
        logAct(state, actor, "добавил клиента " + c.name);
        return save({ clientId: c.id });
      }
      case "update_client": {
        if (!can(["booker", "admin", "manager", "accountant"])) return bad("Недостаточно прав.", 403);
        const c = state.clients.find((x) => x.id === Number(body.id));
        if (!c) return bad("Клиент не найден.", 404);
        if (body.problem !== undefined) c.problem = !!body.problem;
        if (body.notes !== undefined) c.notes = String(body.notes).slice(0, 400);
        if (body.rating !== undefined) c.rating = Math.min(5, Math.max(1, num(body.rating) || c.rating));
        if (body.phone) c.phone = String(body.phone).slice(0, 40);
        if (body.passport) c.passport = String(body.passport).slice(0, 30);
        return save({});
      }
      case "create_vehicle": {
        if (!can(["admin", "manager"])) return bad("Недостаточно прав.", 403);
        if (!String(body.name || "").trim()) return bad("Укажите название техники.");
        state.counters.vehicle++;
        const v = {
          id: state.counters.vehicle, name: String(body.name).slice(0, 80),
          category: CATEGORIES[body.category] ? body.category : "scooter",
          year: num(body.year) || 2024, plate: String(body.plate || "").slice(0, 20), number: String(body.plate || "").slice(0, 20),
          priceDay: num(body.priceDay) || 300, priceWeek: num(body.priceWeek) || (num(body.priceDay) || 300) * 6,
          priceMonth: num(body.priceMonth) || (num(body.priceDay) || 300) * 17,
          deposit: num(body.deposit) || 3000, status: "available",
          pointId: body.pointId || "patong", mileage: num(body.mileage),
          nextServiceAt: new Date(Date.now() + 30 * D).toISOString(),
          condition: String(body.condition || "Хорошее").slice(0, 80),
          photo: body.photo || "assets/phuket/scooter1.jpg",
        };
        state.vehicles.push(v);
        logAct(state, actor, "добавил технику " + v.name);
        return save({ vehicleId: v.id });
      }
      case "update_vehicle": {
        if (!can(["admin", "manager", "mechanic"])) return bad("Недостаточно прав.", 403);
        const v = state.vehicles.find((x) => x.id === Number(body.id));
        if (!v) return bad("Техника не найдена.", 404);
        if (body.status && VEHICLE_STATUS_LABELS[body.status]) v.status = body.status;
        if (body.pointId) v.pointId = body.pointId;
        if (body.condition) v.condition = String(body.condition).slice(0, 80);
        if (body.mileage !== undefined) v.mileage = num(body.mileage);
        if (body.priceDay !== undefined) v.priceDay = num(body.priceDay);
        if (body.priceWeek !== undefined) v.priceWeek = num(body.priceWeek);
        if (body.priceMonth !== undefined) v.priceMonth = num(body.priceMonth);
        if (body.deposit !== undefined) v.deposit = num(body.deposit);
        if (body.nextServiceAt) v.nextServiceAt = body.nextServiceAt;
        logAct(state, actor, "обновил технику " + v.name);
        return save({});
      }
      case "add_maintenance": {
        if (!can(["mechanic", "admin", "manager"])) return bad("Недостаточно прав.", 403);
        const v = state.vehicles.find((x) => x.id === Number(body.vehicleId));
        if (!v) return bad("Техника не найдена.", 404);
        state.counters.maint++;
        const rec = {
          id: state.counters.maint, vehicleId: v.id,
          type: MAINT_TYPES.includes(body.type) ? body.type : "Прочее",
          cost: num(body.cost), date: body.date || nowIso(),
          mechanicId: Number(body.mechanicId) || (state.staff.find((s) => s.role === "mechanic") || {}).id || null,
          status: body.status === "done" ? "done" : "in_progress",
          note: String(body.note || "").slice(0, 300),
          nextDueAt: new Date(Date.now() + (num(body.nextInDays) || 30) * D).toISOString(),
        };
        state.maintenance.push(rec);
        v.nextServiceAt = rec.nextDueAt;
        if (body.status !== "done") v.status = "maintenance";
        logAct(state, actor, "ТО: " + v.name + " · " + rec.type + " · " + rec.cost + " ฿");
        return save({ maintId: rec.id });
      }
      case "complete_maintenance": {
        if (!can(["mechanic", "admin", "manager"])) return bad("Недостаточно прав.", 403);
        const rec = state.maintenance.find((x) => x.id === Number(body.id));
        if (!rec) return bad("Запись не найдена.", 404);
        rec.status = "done";
        const v = state.vehicles.find((x) => x.id === rec.vehicleId);
        if (v && v.status === "maintenance") v.status = "available";
        logAct(state, actor, "завершил обслуживание " + (v ? v.name : ""));
        return save({});
      }
      case "mark_notifications_read": {
        state.notifications.forEach((n) => { if (n.toRole === role) n.read = true; });
        return save({});
      }
      default:
        return bad("Неизвестное действие.");
    }
  } catch (e) {
    return bad("Ошибка: " + (e && e.message ? e.message : "server"), 500);
  }
}

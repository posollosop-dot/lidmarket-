// GRAIN FLOW — state building + actions.
import {
  GRAIN_ROLES, GRAIN_ROLE_LABELS, TRIP_STATUSES, TRIP_STATUS_LABELS, TRIP_CHAIN,
  CROPS, VEHICLE_TYPES, VEHICLE_STATUS_LABELS, PAY_MODELS, DOC_TYPES,
  REPAIR_TYPES, REPAIR_STATUS_LABELS, COMPANY,
  getGrainState, saveGrainState, resetGrain, driverPay, tripWeights, deviationInfo,
} from "./_grain.js";

function bad(msg, status = 400) { return { status, payload: { ok: false, error: msg } }; }
function done(payload = {}) { return { status: 200, payload: { ok: true, ...payload } }; }
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const CAPS = {
  owner: { dashboard: true, trips: true, createTrip: true, fleet: true, drivers: true, fuel: true, addFuel: true, repairs: true, finances: true, addFinance: true, docs: true, directories: true, map: true, payEdit: true },
  dispatcher: { dashboard: false, trips: true, createTrip: true, fleet: true, drivers: true, fuel: true, addFuel: true, repairs: false, finances: false, addFinance: false, docs: true, directories: true, map: true, payEdit: false },
  driver: { dashboard: false, trips: true, createTrip: false, fleet: false, drivers: false, fuel: true, addFuel: true, repairs: false, finances: false, addFinance: false, docs: true, directories: false, map: true, payEdit: false },
  mechanic: { dashboard: false, trips: false, createTrip: false, fleet: true, drivers: false, fuel: true, addFuel: false, repairs: true, addRepair: true, finances: false, addFinance: false, docs: false, directories: false, map: false, payEdit: false },
  accountant: { dashboard: true, trips: true, createTrip: false, fleet: true, drivers: true, fuel: true, addFuel: false, repairs: false, finances: true, addFinance: true, docs: true, directories: false, map: false, payEdit: true },
};

function progOf(trip) {
  const m = { scheduled: 0, assigned: 0.05, accepted: 0.12, to_field: 0.3, loading: 0.42, loaded: 0.5, to_elevator: 0.72, unloading: 0.9, weighing: 0.96, completed: 1, problem: 0.45, delayed: 0.3 };
  return m[trip.status] ?? 0;
}

function enrichTrip(state, t) {
  const w = tripWeights(t);
  const dev = deviationInfo(state, t);
  const field = state.fields.find((f) => f.id === t.fieldId);
  const elev = state.elevators.find((e) => e.id === t.elevatorId);
  const vehicle = state.vehicles.find((v) => v.id === t.vehicleId);
  const driver = state.drivers.find((d) => d.id === t.driverId);
  const farm = state.farms.find((f) => f.id === t.farmId);
  const tons = w.unloadNet ? w.unloadNet / 1000 : (w.loadNet ? w.loadNet / 1000 : t.tonsPlanned);
  const revenue = t.revenue || Math.round(tons * (t.ratePerTon || 0));
  const pay = t.driverPay || (driver ? driverPay(driver, { ...t, revenue }, tons) : 0);
  // simulated GPS position along field -> elevator route
  let gps = null;
  if (field && elev) {
    const p = progOf(t);
    gps = { lat: +(field.lat + (elev.lat - field.lat) * p).toFixed(4), lng: +(field.lng + (elev.lng - field.lng) * p).toFixed(4), progress: p };
  }
  return {
    ...t,
    loadNetKg: w.loadNet, unloadNetKg: w.unloadNet, diffKg: w.diffKg,
    deviation: dev, revenueCalc: revenue, driverPayCalc: pay,
    fieldName: field ? field.name : "—", elevatorName: elev ? elev.name : "—",
    farmName: farm ? farm.name : "—", vehicleName: vehicle ? vehicle.name : "—",
    vehiclePlate: vehicle ? vehicle.plate : "", vehicleModel: vehicle ? vehicle.model : "",
    driverName: driver ? driver.name : "—",
    gps,
  };
}

export async function buildGrainState(sql, biz, role, user) {
  const state = biz.state || (await getGrainState(sql, biz.workspaceId));
  const caps = CAPS[role] || CAPS.owner;
  const meDriverId = state.activeDriverId;
  const allTrips = state.trips.map((t) => enrichTrip(state, t));
  const trips = role === "driver"
    ? allTrips.filter((t) => t.driverId === meDriverId)
    : allTrips;
  const tripsSorted = [...trips].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

  const monthAgo = Date.now() - 30 * 86400e3;
  const inMonth = (d) => new Date(d).getTime() >= monthAgo;
  const completed = allTrips.filter((t) => t.status === "completed");
  const stats = {
    vehiclesTotal: state.vehicles.length,
    vehiclesOnTrip: state.vehicles.filter((v) => v.status === "on_trip").length,
    vehiclesAvailable: state.vehicles.filter((v) => v.status === "available").length,
    vehiclesRepair: state.vehicles.filter((v) => v.status === "repair" || v.status === "maintenance").length,
    driversTotal: state.drivers.length,
    tripsActive: allTrips.filter((t) => !["scheduled", "completed"].includes(t.status)).length,
    tripsToday: allTrips.filter((t) => new Date(t.createdAt).toDateString() === new Date().toDateString()).length,
    tripsDelayed: allTrips.filter((t) => t.delayed || t.status === "delayed").length,
    tripsProblem: allTrips.filter((t) => t.problem || t.status === "problem").length,
    completedMonth: completed.filter((t) => inMonth(t.updatedAt)).length,
    tonsMonth: +completed.filter((t) => inMonth(t.updatedAt)).reduce((a, t) => a + (t.loadNetKg || 0), 0) / 1000,
    revenueMonth: state.finances.filter((f) => f.type === "income" && inMonth(f.date)).reduce((a, f) => a + f.amount, 0),
    fuelCostMonth: state.finances.filter((f) => f.category === "Топливо" && inMonth(f.date)).reduce((a, f) => a + f.amount, 0),
    expenseMonth: state.finances.filter((f) => f.type === "expense" && inMonth(f.date)).reduce((a, f) => a + f.amount, 0),
    deviations: allTrips.filter((t) => t.deviation && t.deviation.over).length,
    alerts: allTrips.filter((t) => (t.deviation && t.deviation.over) || t.status === "problem" || t.status === "delayed").slice(0, 12),
  };

  // tons per day, last 7 days (completed)
  const tonsByDay = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400e3);
    const label = d.toLocaleDateString("ru-RU", { weekday: "short" });
    const tons = completed.filter((t) => new Date(t.updatedAt).toDateString() === d.toDateString()).reduce((a, t) => a + (t.loadNetKg || 0), 0) / 1000;
    tonsByDay.push({ label, tons: Math.round(tons) });
  }
  const byCrop = {};
  completed.forEach((t) => { byCrop[t.crop] = (byCrop[t.crop] || 0) + (t.loadNetKg || 0) / 1000; });
  stats.tonsByDay = tonsByDay;
  stats.byCrop = Object.keys(byCrop).map((k) => ({ crop: k, tons: Math.round(byCrop[k]) })).sort((a, b) => b.tons - a.tons);

  const myNotifs = state.notifications.filter((n) => n.toRole === role && (!n.toDriverId || n.toDriverId === meDriverId));
  const msgByTrip = {};
  state.messages.forEach((m) => { (msgByTrip[m.tripId] = msgByTrip[m.tripId] || []).push(m); });
  const docsByTrip = {};
  state.documents.forEach((d) => { (docsByTrip[d.tripId] = docsByTrip[d.tripId] || []).push(d); });

  return {
    ok: true,
    role, roleLabel: GRAIN_ROLE_LABELS[role] || role, roles: GRAIN_ROLE_LABELS,
    caps,
    company: COMPANY,
    me: { driverId: meDriverId, driverName: (state.drivers.find((d) => d.id === meDriverId) || {}).name || "" },
    vehicles: state.vehicles, drivers: state.drivers, staff: state.staff,
    farms: state.farms, fields: state.fields, elevators: state.elevators,
    trips: tripsSorted,
    fuel: [...state.fuel].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 100),
    repairs: [...state.repairs].sort((a, b) => (a.date < b.date ? 1 : -1)),
    documents: [...state.documents].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 100),
    finances: [...state.finances].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 100),
    messages: msgByTrip, docsByTrip,
    notifications: myNotifs.slice(0, 30),
    unreadCount: myNotifs.filter((n) => !n.read).length,
    activity: [...state.activity].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 30),
    stats,
    settings: state.settings,
    canReset: role === "owner",
    dict: {
      tripStatuses: TRIP_STATUS_LABELS, crops: CROPS, vehicleTypes: VEHICLE_TYPES,
      vehicleStatuses: VEHICLE_STATUS_LABELS, payModels: PAY_MODELS,
      docTypes: DOC_TYPES, repairTypes: REPAIR_TYPES, repairStatuses: REPAIR_STATUS_LABELS,
    },
  };
}

function notify(state, toRole, type, title, body, toDriverId = null) {
  state.counters.notif++;
  state.notifications.push({ id: state.counters.notif, toRole, toDriverId, type, title, body, at: new Date().toISOString(), read: false });
}
function logAct(state, actor, text) {
  state.counters.act++;
  state.activity.push({ id: state.counters.act, actor, text, at: new Date().toISOString() });
}
function actorName(state, role, driverId) {
  if (role === "driver") { const d = state.drivers.find((x) => x.id === (driverId || state.activeDriverId)); return d ? d.name : "Водитель"; }
  if (role === "dispatcher") return "Диспетчер";
  if (role === "mechanic") return "Механик";
  if (role === "accountant") return "Бухгалтер";
  return "Руководитель";
}
function freeVehicleDriver(state, trip) {
  const v = state.vehicles.find((x) => x.id === trip.vehicleId);
  if (v && v.status === "on_trip") { v.status = "available"; v.driverId = null; }
  const d = state.drivers.find((x) => x.id === trip.driverId);
  if (d && d.status === "on_trip") d.status = "available";
}
function checkAssignable(state, vehicleId, driverId, tonsPlanned, excludeTripId = null) {
  const v = state.vehicles.find((x) => x.id === Number(vehicleId));
  const d = state.drivers.find((x) => x.id === Number(driverId));
  if (!v) return "Транспорт не найден.";
  if (!d) return "Водитель не найден.";
  if (v.status === "repair" || v.status === "maintenance") return "Транспорт недоступен: " + VEHICLE_STATUS_LABELS[v.status] + ".";
  if (v.capacityT < tonsPlanned) return "Грузоподъёмность " + v.capacityT + " т меньше запланированных " + tonsPlanned + " т.";
  const busyV = state.trips.find((t) => t.vehicleId === v.id && t.id !== excludeTripId && ["assigned", "accepted", "to_field", "loading", "loaded", "to_elevator", "unloading", "weighing", "problem", "delayed"].includes(t.status));
  if (busyV) return "Транспорт уже занят рейсом " + busyV.number + ".";
  const busyD = state.trips.find((t) => t.driverId === d.id && t.id !== excludeTripId && ["assigned", "accepted", "to_field", "loading", "loaded", "to_elevator", "unloading", "weighing", "problem", "delayed"].includes(t.status));
  if (busyD) return "Водитель уже занят рейсом " + busyD.number + ".";
  return null;
}

export async function handleGrainAction(sql, { biz, role, user, body }) {
  const workspaceId = biz.workspaceId;
  let state = biz.state || (await getGrainState(sql, workspaceId));
  if (!state) return bad("Данные не найдены. Обновите страницу.", 404);
  const save = async (payload = {}) => { await saveGrainState(sql, workspaceId, state); return done(payload); };
  const actor = actorName(state, role);
  const can = (roles) => roles.includes(role) || role === "owner";
  const nowIso = () => new Date().toISOString();

  try {
    switch (body.action) {
      case "set_role": {
        if (!GRAIN_ROLES.includes(body.role)) return bad("Неизвестная роль.");
        await sql`UPDATE users SET demo_role = ${body.role} WHERE id = ${user.id}`;
        state = await getGrainState(sql, workspaceId);
        return done({ role: body.role });
      }
      case "reset_grain": {
        if (role !== "owner") return bad("Сброс доступен руководителю.", 403);
        const [ws] = await sql`SELECT last_reset_at FROM workspaces WHERE id = ${workspaceId}`;
        if (ws && ws.last_reset_at && Date.now() - new Date(ws.last_reset_at).getTime() < 15000) return bad("Сброс уже выполнялся только что. Подождите 15 секунд.", 429);
        await resetGrain(sql, workspaceId);
        await sql`UPDATE workspaces SET last_reset_at = now() WHERE id = ${workspaceId}`;
        return done({});
      }
      case "set_active_driver": {
        const id = Number(body.driverId);
        if (!state.drivers.find((d) => d.id === id)) return bad("Водитель не найден.");
        state.activeDriverId = id;
        return save({ driverId: id });
      }
      case "create_trip": {
        if (!can(["dispatcher"])) return bad("Недостаточно прав для создания рейса.", 403);
        const field = state.fields.find((f) => f.id === Number(body.fieldId));
        const elevator = state.elevators.find((e) => e.id === Number(body.elevatorId));
        if (!field || !elevator) return bad("Выберите поле и элеватор.");
        const tons = num(body.tonsPlanned);
        if (!(tons > 0)) return bad("Укажите тоннаж рейса.");
        const vehicleId = body.vehicleId ? Number(body.vehicleId) : null;
        const driverId = body.driverId ? Number(body.driverId) : null;
        let status = "scheduled";
        if (vehicleId && driverId) {
          const err = checkAssignable(state, vehicleId, driverId, tons);
          if (err) return bad(err);
          status = "assigned";
        }
        state.counters.trip++;
        const trip = {
          id: state.counters.trip,
          number: "ГР-" + new Date().getFullYear().toString().slice(2) + "-" + (1000 + state.counters.trip),
          crop: body.crop && CROPS[body.crop] ? body.crop : field.crop,
          tonsPlanned: tons,
          ratePerTon: num(body.ratePerTon) > 0 ? num(body.ratePerTon) : 1800,
          distanceKm: num(body.distanceKm) > 0 ? num(body.distanceKm) : field.distanceKm,
          farmId: field.farmId, fieldId: field.id, elevatorId: elevator.id,
          vehicleId, driverId,
          dispatcherId: (state.staff.find((s) => s.role === "dispatcher") || {}).id || null,
          status, prevStatus: null, delayed: false, delayReason: "", problem: false, problemText: "",
          loadGrossKg: 0, loadTareKg: 0, unloadGrossKg: 0, unloadTareKg: 0,
          createdAt: nowIso(), updatedAt: nowIso(), etaAt: nowIso(),
          statusHistory: [{ status: "scheduled", at: nowIso(), by: actor }, ...(status === "assigned" ? [{ status: "assigned", at: nowIso(), by: actor }] : [])],
          notes: String(body.notes || ""),
        };
        if (status === "assigned") {
          const v = state.vehicles.find((x) => x.id === vehicleId);
          const d = state.drivers.find((x) => x.id === driverId);
          v.status = "on_trip"; v.driverId = driverId; d.status = "on_trip";
          notify(state, "driver", "trip_assigned", "Новый рейс " + trip.number, "Назначен рейс: " + CROPS[trip.crop] + ", " + tons + " т", driverId);
        }
        state.trips.push(trip);
        logAct(state, actor, "Создал рейс " + trip.number + ": " + tons + " т, " + CROPS[trip.crop]);
        return save({ tripId: trip.id, number: trip.number });
      }
      case "assign_trip": {
        if (!can(["dispatcher"])) return bad("Недостаточно прав.", 403);
        const trip = state.trips.find((t) => t.id === Number(body.tripId));
        if (!trip) return bad("Рейс не найден.");
        if (trip.status !== "scheduled") return bad("Рейс уже назначен или в работе.");
        const err = checkAssignable(state, body.vehicleId, body.driverId, trip.tonsPlanned, trip.id);
        if (err) return bad(err);
        trip.vehicleId = Number(body.vehicleId); trip.driverId = Number(body.driverId);
        trip.status = "assigned"; trip.updatedAt = nowIso();
        trip.statusHistory.push({ status: "assigned", at: nowIso(), by: actor });
        const v = state.vehicles.find((x) => x.id === trip.vehicleId);
        const d = state.drivers.find((x) => x.id === trip.driverId);
        v.status = "on_trip"; v.driverId = trip.driverId; d.status = "on_trip";
        notify(state, "driver", "trip_assigned", "Новый рейс " + trip.number, "Рейс назначен: " + CROPS[trip.crop] + ", " + trip.tonsPlanned + " т", trip.driverId);
        logAct(state, actor, "Назначил рейс " + trip.number + " на " + (d ? d.name : ""));
        return save({});
      }
      case "set_trip_status": {
        const trip = state.trips.find((t) => t.id === Number(body.tripId));
        if (!trip) return bad("Рейс не найден.");
        const to = String(body.status || "");
        if (!TRIP_STATUSES.includes(to)) return bad("Неизвестный статус.");
        if (role === "driver" && trip.driverId !== state.activeDriverId) return bad("Это не ваш рейс.", 403);
        if (!["driver", "dispatcher", "owner"].includes(role)) return bad("Недостаточно прав.", 403);
        const from = trip.status;
        const fromIdx = TRIP_CHAIN.indexOf(from);
        const toIdx = TRIP_CHAIN.indexOf(to);
        if (to === "problem" || to === "delayed") {
          trip.prevStatus = from; trip.status = to;
          if (to === "problem") { trip.problem = true; trip.problemText = String(body.note || "Проблема в рейсе"); }
          else { trip.delayed = true; trip.delayReason = String(body.note || "Задержка"); }
          trip.statusHistory.push({ status: to, at: nowIso(), by: actor });
          trip.updatedAt = nowIso();
          notify(state, "dispatcher", to, (to === "problem" ? "Проблема" : "Задержка") + " в рейсе " + trip.number, String(body.note || ""), null);
          logAct(state, actor, "Рейс " + trip.number + ": " + (to === "problem" ? "проблема — " : "задержка — ") + String(body.note || ""));
          return save({});
        }
        if (from === "problem" || from === "delayed") return bad("Сначала возобновите рейс (кнопка «Продолжить»).");
        if (toIdx < 0 || fromIdx < 0 || toIdx <= fromIdx) return bad("Статус можно двигать только вперёд по цепочке рейса.");
        if (to === "loaded") {
          const g = num(body.loadGrossKg), t = num(body.loadTareKg);
          if (!(g > 0 && t > 0)) return bad("Укажите вес брутто и тары при загрузке.");
          if (g <= t) return bad("Брутто должно быть больше тары.");
          trip.loadGrossKg = g; trip.loadTareKg = t;
        }
        if (to === "weighing") {
          const g = num(body.unloadGrossKg), t = num(body.unloadTareKg);
          if (!(g > 0 && t > 0)) return bad("Укажите вес брутто и тары при выгрузке.");
          if (g <= t) return bad("Брутто должно быть больше тары.");
          trip.unloadGrossKg = g; trip.unloadTareKg = t;
        }
        trip.status = to; trip.updatedAt = nowIso();
        trip.statusHistory.push({ status: to, at: nowIso(), by: actor });
        if (to === "assigned" && trip.vehicleId && trip.driverId) {
          const v = state.vehicles.find((x) => x.id === trip.vehicleId);
          const d = state.drivers.find((x) => x.id === trip.driverId);
          if (v && v.status === "available") { v.status = "on_trip"; v.driverId = trip.driverId; }
          if (d && d.status === "available") d.status = "on_trip";
        }
        if (to === "completed") {
          const w = tripWeights(trip);
          const tons = w.unloadNet / 1000;
          trip.revenue = Math.round(tons * trip.ratePerTon);
          const driver = state.drivers.find((d) => d.id === trip.driverId);
          trip.driverPay = driver ? driverPay(driver, trip, tons) : 0;
          const dev = deviationInfo(state, trip);
          if (driver) { driver.tripsDone++; driver.earningsMonth += trip.driverPay; driver.hoursMonth += Math.round(trip.distanceKm / 38 * 1.6 * 10) / 10; driver.status = "available"; }
          const v = state.vehicles.find((x) => x.id === trip.vehicleId);
          if (v) { v.odometerKm += trip.distanceKm * 2 + 8; if (v.status === "on_trip") { v.status = "available"; v.driverId = null; } }
          state.counters.fin++;
          state.finances.push({ id: state.counters.fin, date: nowIso(), type: "income", category: "Перевозка зерна", amount: trip.revenue, tripId: trip.id, vehicleId: trip.vehicleId, description: "Оплата за рейс " + trip.number, counterparty: (state.farms.find((f) => f.id === trip.farmId) || {}).name || "" });
          state.counters.fin++;
          state.finances.push({ id: state.counters.fin, date: nowIso(), type: "expense", category: "Оплата водителям", amount: trip.driverPay, tripId: trip.id, vehicleId: trip.vehicleId, description: "Оплата водителя за рейс " + trip.number, counterparty: driver ? driver.name : "" });
          if (dev && dev.over) notify(state, "owner", "deviation", "Отклонение веса в рейсе " + trip.number, "Расхождение " + dev.diffKg + " кг (" + dev.pct + "%). Требуется проверка данных взвешивания.", null);
          notify(state, "accountant", "trip_completed", "Рейс завершён " + trip.number, "Выручка " + trip.revenue + " ₽, оплата водителя " + trip.driverPay + " ₽", null);
          logAct(state, actor, "Завершил рейс " + trip.number + " (" + tons + " т)");
        } else {
          notify(state, "dispatcher", "status", "Рейс " + trip.number + ": " + TRIP_STATUS_LABELS[to], "", null);
        }
        return save({ deviation: deviationInfo(state, trip) });
      }
      case "resume_trip": {
        if (!can(["dispatcher", "driver"])) return bad("Недостаточно прав.", 403);
        const trip = state.trips.find((t) => t.id === Number(body.tripId));
        if (!trip) return bad("Рейс не найден.");
        if (role === "driver" && trip.driverId !== state.activeDriverId) return bad("Это не ваш рейс.", 403);
        if (!["problem", "delayed"].includes(trip.status)) return bad("Рейс не находится в паузе.");
        const back = trip.prevStatus && TRIP_CHAIN.includes(trip.prevStatus) ? trip.prevStatus : "accepted";
        if (trip.status === "problem") trip.problemText = "";
        if (trip.status === "delayed") trip.delayReason = "";
        trip.status = back; trip.prevStatus = null; trip.updatedAt = nowIso();
        trip.statusHistory.push({ status: back, at: nowIso(), by: actor });
        logAct(state, actor, "Возобновил рейс " + trip.number + " (" + TRIP_STATUS_LABELS[back] + ")");
        return save({});
      }
      case "add_fuel": {
        if (!can(["dispatcher", "driver"])) return bad("Недостаточно прав.", 403);
        const vehicleId = Number(body.vehicleId), driverId = Number(body.driverId || state.activeDriverId);
        const liters = num(body.liters), price = num(body.pricePerL);
        if (!state.vehicles.find((v) => v.id === vehicleId)) return bad("Транспорт не найден.");
        if (!(liters > 0) || !(price > 0)) return bad("Укажите литраж и цену.");
        state.counters.fuel++;
        state.fuel.push({ id: state.counters.fuel, date: nowIso(), vehicleId, driverId, tripId: body.tripId ? Number(body.tripId) : null, liters, pricePerL: price, cost: Math.round(liters * price), odometerKm: num(body.odometerKm) || 0, station: String(body.station || "АЗС") });
        const v = state.vehicles.find((x) => x.id === vehicleId);
        if (v && num(body.odometerKm) > v.odometerKm) v.odometerKm = num(body.odometerKm);
        logAct(state, actor, "Заправил " + (v ? v.name : "транспорт") + ": " + liters + " л");
        return save({});
      }
      case "create_repair": {
        if (!can(["mechanic"])) return bad("Недостаточно прав.", 403);
        const vehicleId = Number(body.vehicleId);
        if (!state.vehicles.find((v) => v.id === vehicleId)) return bad("Транспорт не найден.");
        state.counters.repair++;
        const mech = state.staff.find((s) => s.role === "mechanic");
        state.repairs.push({ id: state.counters.repair, date: nowIso(), vehicleId, type: REPAIR_TYPES.includes(body.type) ? body.type : "Прочее", description: String(body.description || ""), status: "planned", cost: 0, mileageKm: (state.vehicles.find((v) => v.id === vehicleId) || {}).odometerKm || 0, mechanicId: mech ? mech.id : null });
        notify(state, "mechanic", "repair", "Новая заявка на ремонт", String(body.description || body.type || ""), null);
        logAct(state, actor, "Создал заявку на ремонт");
        return save({});
      }
      case "update_repair": {
        if (!can(["mechanic"])) return bad("Недостаточно прав.", 403);
        const r = state.repairs.find((x) => x.id === Number(body.repairId));
        if (!r) return bad("Заявка не найдена.");
        if (body.status && ["planned", "in_progress", "done"].includes(body.status)) {
          r.status = body.status;
          const v = state.vehicles.find((x) => x.id === r.vehicleId);
          if (v) {
            if (body.status === "in_progress" && v.status === "available") v.status = "repair";
            if (body.status === "done" && v.status === "repair") v.status = "available";
          }
        }
        if (body.cost !== undefined) r.cost = Math.max(0, num(body.cost));
        if (body.description) r.description = String(body.description);
        logAct(state, actor, "Обновил ремонт №" + r.id + ": " + REPAIR_STATUS_LABELS[r.status]);
        return save({});
      }
      case "add_document": {
        const trip = state.trips.find((t) => t.id === Number(body.tripId));
        if (!trip) return bad("Рейс не найден.");
        if (role === "driver" && trip.driverId !== state.activeDriverId) return bad("Это не ваш рейс.", 403);
        if (!["driver", "dispatcher", "owner", "accountant"].includes(role)) return bad("Недостаточно прав.", 403);
        const type = DOC_TYPES[body.type] ? body.type : "photo_load";
        state.counters.doc++;
        state.documents.push({ id: state.counters.doc, tripId: trip.id, type, name: type.replace("_", "-") + "-" + trip.number + "-" + state.counters.doc + ".jpg", uploadedBy: actor, at: nowIso(), sizeKb: Math.round(300 + Math.random() * 2600) });
        logAct(state, actor, "Добавил документ к рейсу " + trip.number + ": " + DOC_TYPES[type]);
        return save({});
      }
      case "send_message": {
        const trip = state.trips.find((t) => t.id === Number(body.tripId));
        if (!trip) return bad("Рейс не найден.");
        if (role === "driver" && trip.driverId !== state.activeDriverId) return bad("Это не ваш рейс.", 403);
        const text = String(body.text || "").trim();
        if (!text) return bad("Пустое сообщение.");
        state.counters.msg++;
        state.messages.push({ id: state.counters.msg, tripId: trip.id, fromRole: role, fromName: actor, text: text.slice(0, 1000), at: nowIso() });
        return save({});
      }
      case "mark_notifications_read": {
        state.notifications.forEach((n) => { if (n.toRole === role && (!n.toDriverId || n.toDriverId === state.activeDriverId)) n.read = true; });
        return save({});
      }
      case "add_finance": {
        if (!can(["accountant"])) return bad("Недостаточно прав.", 403);
        const amount = num(body.amount);
        if (!(amount > 0)) return bad("Укажите сумму.");
        state.counters.fin++;
        state.finances.push({ id: state.counters.fin, date: nowIso(), type: body.type === "income" ? "income" : "expense", category: String(body.category || "Прочее"), amount, tripId: body.tripId ? Number(body.tripId) : null, vehicleId: body.vehicleId ? Number(body.vehicleId) : null, description: String(body.description || ""), counterparty: String(body.counterparty || "") });
        logAct(state, actor, "Внёс операцию: " + amount + " ₽");
        return save({});
      }
      case "update_driver_pay": {
        if (!can(["accountant"])) return bad("Недостаточно прав.", 403);
        const d = state.drivers.find((x) => x.id === Number(body.driverId));
        if (!d) return bad("Водитель не найден.");
        if (body.payModel && PAY_MODELS[body.payModel]) d.payModel = body.payModel;
        if (body.payRate !== undefined) d.payRate = Math.max(0, num(body.payRate));
        logAct(state, actor, "Изменил модель оплаты: " + d.name);
        return save({});
      }
      case "update_settings": {
        if (!can(["dispatcher"])) return bad("Недостаточно прав.", 403);
        if (body.deviationPct !== undefined) state.settings.deviationPct = Math.max(0, num(body.deviationPct));
        if (body.deviationKg !== undefined) state.settings.deviationKg = Math.max(0, num(body.deviationKg));
        return save({});
      }
      case "create_vehicle": {
        if (!can(["dispatcher"])) return bad("Недостаточно прав.", 403);
        const type = VEHICLE_TYPES[body.type] ? body.type : "kamaz";
        state.counters.vehicle++;
        state.vehicles.push({ id: state.counters.vehicle, name: String(body.name || VEHICLE_TYPES[type]), model: VEHICLE_TYPES[type], type, plate: String(body.plate || "—"), capacityT: Math.max(1, num(body.capacityT) || 25), year: num(body.year) || new Date().getFullYear(), status: "available", odometerKm: num(body.odometerKm) || 0, fuelLevelPct: 90, driverId: null, lat: 47.22, lng: 39.71 });
        logAct(state, actor, "Добавил транспорт в автопарк");
        return save({});
      }
      case "create_driver": {
        if (!can(["dispatcher"])) return bad("Недостаточно прав.", 403);
        const name = String(body.name || "").trim();
        if (!name) return bad("Укажите имя водителя.");
        state.counters.driver++;
        state.drivers.push({ id: state.counters.driver, name, phone: String(body.phone || ""), license: String(body.license || "CE"), payModel: PAY_MODELS[body.payModel] ? body.payModel : "per_ton", payRate: Math.max(0, num(body.payRate) || 450), status: "available", rating: 5, tripsDone: 0, earningsMonth: 0, hoursMonth: 0 });
        logAct(state, actor, "Добавил водителя: " + name);
        return save({});
      }
      case "create_directory": {
        if (!can(["dispatcher"])) return bad("Недостаточно прав.", 403);
        const kind = String(body.kind || "");
        const name = String(body.name || "").trim();
        if (!name) return bad("Укажите название.");
        if (kind === "farm") {
          state.counters.farm++;
          state.farms.push({ id: state.counters.farm, name, contact: String(body.contact || ""), phone: String(body.phone || ""), region: String(body.region || "") });
        } else if (kind === "field") {
          const farmId = Number(body.farmId);
          if (!state.farms.find((f) => f.id === farmId)) return bad("Выберите хозяйство.");
          state.counters.field++;
          state.fields.push({ id: state.counters.field, name, farmId, crop: CROPS[body.crop] ? body.crop : "wheat", areaHa: Math.max(1, num(body.areaHa) || 100), estYieldT: Math.max(1, num(body.estYieldT) || 300), distanceKm: Math.max(1, num(body.distanceKm) || 40), lat: +(47.22 + (Math.random() - 0.5)).toFixed(4), lng: +(39.71 + (Math.random() - 0.5)).toFixed(4) });
        } else if (kind === "elevator") {
          state.counters.elevator++;
          state.elevators.push({ id: state.counters.elevator, name, address: String(body.address || ""), capacityT: Math.max(1000, num(body.capacityT) || 50000), lat: +(47.22 + (Math.random() - 0.5)).toFixed(4), lng: +(39.71 + (Math.random() - 0.5)).toFixed(4) });
        } else return bad("Неизвестный справочник.");
        logAct(state, actor, "Добавил запись в справочник: " + name);
        return save({});
      }
      default:
        return bad("Неизвестное действие.");
    }
  } catch (e) {
    console.error("[grain action]", body && body.action, e.message);
    return bad("Ошибка сервера.");
  }
}

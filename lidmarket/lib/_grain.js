// GRAIN FLOW — core: roles, dictionaries, schema, deterministic demo seed.
// State is stored as one JSON document per workspace (table grain_state),
// mutated by lib/_grain_ops.js. Scale is demo-sized, so this stays fast.

export const GRAIN_ROLES = ["owner", "dispatcher", "driver", "mechanic", "accountant"];
export const GRAIN_ROLE_LABELS = {
  owner: "Руководитель",
  dispatcher: "Диспетчер",
  driver: "Водитель",
  mechanic: "Механик",
  accountant: "Бухгалтер",
};

export const TRIP_STATUSES = [
  "scheduled", "assigned", "accepted", "to_field", "loading", "loaded",
  "to_elevator", "unloading", "weighing", "completed", "problem", "delayed",
];
export const TRIP_STATUS_LABELS = {
  scheduled: "Запланирован",
  assigned: "Назначен",
  accepted: "Принят водителем",
  to_field: "В пути к полю",
  loading: "Погрузка",
  loaded: "Загружен",
  to_elevator: "В пути к элеватору",
  unloading: "Выгрузка",
  weighing: "Взвешивание",
  completed: "Завершён",
  problem: "Проблема",
  delayed: "Задержка",
};
// sequential working chain (problem/delayed are side states with resume)
export const TRIP_CHAIN = [
  "scheduled", "assigned", "accepted", "to_field", "loading", "loaded",
  "to_elevator", "unloading", "weighing", "completed",
];

export const CROPS = {
  wheat: "Пшеница", barley: "Ячмень", corn: "Кукуруза",
  rye: "Рожь", oats: "Овёс", sunflower: "Подсолнечник",
};

export const VEHICLE_TYPES = {
  kamaz: "КАМАЗ-65117 · зерновоз",
  kamaz_trailer: "КАМАЗ-45143 · с прицепом",
  dump: "КАМАЗ-6520 · самосвал",
};
export const VEHICLE_STATUSES = ["available", "on_trip", "maintenance", "repair"];
export const VEHICLE_STATUS_LABELS = {
  available: "Доступен", on_trip: "В рейсе", maintenance: "На ТО", repair: "В ремонте",
};

export const PAY_MODELS = {
  per_ton: "За тонну", per_trip: "За рейс", per_km: "За километр",
  hourly: "Почасовая", percent: "Процент от выручки",
};

export const DOC_TYPES = {
  load_weigh: "Весовая квитанция загрузки",
  unload_weigh: "Весовая квитанция выгрузки",
  waybill: "Транспортная накладная",
  photo_load: "Фото загрузки",
  photo_unload: "Фото выгрузки",
  invoice: "Счёт за перевозку",
};

export const REPAIR_TYPES = [
  "Плановое ТО", "Замена шин", "Ремонт двигателя", "Сцепление и КПП",
  "Кузов и платформа", "Электрика", "Тормозная система", "Подвеска", "Прочее",
];
export const REPAIR_STATUSES = ["planned", "in_progress", "done"];
export const REPAIR_STATUS_LABELS = { planned: "Запланирован", in_progress: "В работе", done: "Выполнен" };

export const COMPANY = { name: "GRAIN TRANS LOGISTICS", sub: "Перевозка зерна · автопарк · элеваторы" };

// ---------- deterministic RNG ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- schema ----------
export async function ensureGrainSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS grain_state (
      workspace_id BIGINT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
}

async function loadStateRow(sql, workspaceId) {
  const [row] = await sql`SELECT data FROM grain_state WHERE workspace_id = ${workspaceId}`;
  if (!row) return null;
  return typeof row.data === "string" ? JSON.parse(row.data) : row.data;
}

export async function saveGrainState(sql, workspaceId, state) {
  await sql`
    INSERT INTO grain_state (workspace_id, data, updated_at)
    VALUES (${workspaceId}, ${JSON.stringify(state)}::jsonb, now())
    ON CONFLICT (workspace_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
}

export async function ensureGrain(sql, workspaceId) {
  await ensureGrainSchema(sql);
  let state = await loadStateRow(sql, workspaceId);
  if (!state) {
    state = seedGrain();
    await saveGrainState(sql, workspaceId, state);
  }
  return { id: workspaceId, workspaceId, state };
}

export async function resetGrain(sql, workspaceId) {
  await saveGrainState(sql, workspaceId, seedGrain());
}

export function getGrainState(sql, workspaceId) {
  return loadStateRow(sql, workspaceId);
}

// ---------- seed ----------
const FIRST = ["Иван", "Сергей", "Алексей", "Дмитрий", "Михаил", "Александр", "Николай", "Андрей", "Владимир", "Павел", "Олег", "Евгений", "Виталий", "Роман", "Тимур", "Антон", "Григорий", "Юрий", "Вячеслав", "Максим", "Денис", "Игорь", "Артём", "Станислав", "Борис", "Леонид", "Фёдор", "Руслан", "Оскар", "Захар"];
const LAST = ["Савельев", "Ковалёв", "Морозов", "Петров", "Иванов", "Смирнов", "Козлов", "Волков", "Соловьёв", "Васильев", "Зайцев", "Борисов", "Яковлев", "Григорьев", "Орлов", "Макаров", "Никитин", "Захаров", "Фролов", "Беляев", "Тарасов", "Белов", "Комаров", "Орлов", "Киселев", "Макаров", "Андреев", "Ковалёв", "Ситников", "Галкин"];
const FARM_NAMES = ["Агро-Юг", "Зерно Дона", "Кубань-Агро", "Полесье", "Донские Нивы", "Ставрополье Зерно", "Агро-Волга", "Россия-Агро", "Нива Кубани", "Дон-Агро", "Золотой Колос", "Агро-Север", "Хлебороб Дона", "Юг-Зерно", "Агро-Ставрополь", "Ростов-Агро", "Донской Хлебороб", "Кубань Нива", "Агро-Дон", "Зерно Юга"];
const FIELD_NAMES = ["Северное", "Южное", "Центральное", "Заречное", "Степное", "Придорожное", "Восточное", "Западное", "Каменное", "Балка", "Луговая", "Высокая", "Низовка", "Красное", "Дальнее"];
const ELEV_NAMES = ["Элеватор «Дон»", "Элеватор «Кубань»", "Элеватор «Нива»", "Элеватор «Юг»", "Элеватор «Волга»", "Элеватор «Ставрополь»", "Элеватор «Хлеб»", "Элеватор «Зерно»"];
const TOWNS = ["Ростов-на-Дону", "Таганрог", "Шахты", "Новочеркасск", "Волгодонск", "Краснодар", "Ставрополь", "Воронеж", "Батайск", "Азов"];

export function seedGrain() {
  const rnd = mulberry32(20261222);
  const now = Date.now();
  const H = 3600e3, D = 24 * H;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const rf = (a, b) => a + rnd() * (b - a);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const ago = (ms) => new Date(now - ms).toISOString();
  const iso = (t) => new Date(t).toISOString();
  const lat0 = 47.22, lng0 = 39.71;
  const jitter = () => rf(-0.55, 0.55);

  // vehicles: 30
  const vehicles = [];
  const vTypes = [
    ...Array(18).fill("kamaz"), ...Array(7).fill("kamaz_trailer"), ...Array(5).fill("dump"),
  ];
  const capBy = { kamaz: 25, kamaz_trailer: 35, dump: 20 };
  for (let i = 0; i < 30; i++) {
    const type = vTypes[i];
    vehicles.push({
      id: i + 1,
      name: VEHICLE_TYPES[type].split("·")[0].trim() + " №" + (101 + i),
      model: VEHICLE_TYPES[type],
      type,
      plate: pick("АВЕНКМОРСТУХ0123456789".split("")).repeat(1) && "",
      capacityT: capBy[type],
      year: ri(2016, 2024),
      status: "available",
      odometerKm: ri(45000, 420000),
      fuelLevelPct: ri(35, 100),
      driverId: null,
      lat: +(lat0 + jitter() * 0.25).toFixed(4),
      lng: +(lng0 + jitter() * 0.25).toFixed(4),
    });
    const L = "АВЕКМНОРСТУХ";
    vehicles[i].plate = L[ri(0, 11)] + ri(100, 999) + L[ri(0, 11)] + L[ri(0, 11)] + " " + ri(61, 199);
  }

  // drivers: 30
  const payCycle = ["per_ton", "per_trip", "per_km", "hourly", "percent"];
  const payRateBy = {
    per_ton: () => ri(360, 540), per_trip: () => ri(2600, 4400),
    per_km: () => ri(38, 62), hourly: () => ri(360, 560), percent: () => ri(8, 12),
  };
  const drivers = FIRST.map((f, i) => {
    const model = payCycle[i % 5];
    return {
      id: i + 1,
      name: f + " " + LAST[i],
      phone: "+7 (9" + ri(10, 99) + ") " + ri(100, 999) + "-" + String(ri(10, 99)) + "-" + String(ri(10, 99)),
      license: "CE · " + ri(2012, 2023),
      payModel: model, payRate: payRateBy[model](),
      status: "available",
      rating: +(rf(4.2, 5.0)).toFixed(1),
      tripsDone: 0, earningsMonth: 0, hoursMonth: 0,
    };
  });

  // staff
  const staff = [];
  const dNames = ["Елена Миронова", "Павел Дорофеев", "Ольга Санина", "Игорь Власов", "Анна Ковалёва"];
  dNames.forEach((n, i) => staff.push({ id: 100 + i, name: n, role: "dispatcher", phone: "+7 (863) 240-10-" + String(10 + i) }));
  ["Сергей Ткаченко", "Виктор Лысенко"].forEach((n, i) => staff.push({ id: 200 + i, name: n, role: "mechanic", phone: "+7 (863) 240-20-" + String(10 + i) }));
  ["Марина Лебедева", "Татьяна Орлова"].forEach((n, i) => staff.push({ id: 300 + i, name: n, role: "accountant", phone: "+7 (863) 240-30-" + String(10 + i) }));

  // farms 20, fields 15, elevators 8
  const farms = FARM_NAMES.map((n, i) => ({
    id: i + 1, name: "ООО «" + n + "»",
    contact: pick(FIRST) + " " + pick(LAST),
    phone: "+7 (863) " + ri(200, 299) + "-" + String(ri(10, 99)) + "-" + String(ri(10, 99)),
    region: pick(TOWNS),
  }));
  const cropKeys = Object.keys(CROPS);
  const fields = FIELD_NAMES.map((n, i) => {
    const crop = cropKeys[ri(0, cropKeys.length - 1)];
    const area = ri(90, 900);
    return {
      id: i + 1, name: "Поле «" + n + "»",
      farmId: ri(1, 20), crop, areaHa: area,
      estYieldT: Math.round(area * rf(3.2, 6.4)),
      distanceKm: ri(12, 95),
      lat: +(lat0 + jitter()).toFixed(4), lng: +(lng0 + jitter()).toFixed(4),
    };
  });
  const elevators = ELEV_NAMES.map((n, i) => ({
    id: i + 1, name: n,
    address: pick(TOWNS) + ", элеваторный комплекс " + ri(1, 9),
    capacityT: ri(20, 150) * 1000,
    lat: +(lat0 + jitter()).toFixed(4), lng: +(lng0 + jitter()).toFixed(4),
  }));

  // trips 100
  const trips = [];
  const finances = [];
  const documents = [];
  const messages = [];
  let tripSeq = 0;
  const usedVehicles = new Set(); // simultaneous trips
  const usedDrivers = new Set();

  function makeTrip(bucket) {
    tripSeq++;
    const field = pick(fields);
    const elevator = pick(elevators);
    const crop = field.crop;
    let vehicle, driver;
    if (bucket === "completed" || bucket === "scheduled") {
      vehicle = pick(vehicles); driver = pick(drivers);
    } else {
      const free = vehicles.filter((v) => !usedVehicles.has(v.id) && v.status === "available");
      vehicle = free.length ? pick(free) : pick(vehicles);
      const freeD = drivers.filter((d) => !usedDrivers.has(d.id) && d.status === "available");
      driver = freeD.length ? pick(freeD) : pick(drivers);
      usedVehicles.add(vehicle.id); usedDrivers.add(driver.id);
      vehicle.status = "on_trip"; driver.status = "on_trip";
      vehicle.driverId = driver.id;
    }
    const cap = vehicle.capacityT;
    const tonsPlanned = Math.min(cap, Math.round(field.estYieldT * rf(0.35, 0.95)) || cap);
    const ratePerTon = ri(1450, 2150);
    const distanceKm = field.distanceKm;
    const t0 = bucket === "completed" ? now - ri(1, 30) * D : now - ri(1, 10) * H;
    const trip = {
      id: tripSeq, number: "ГР-" + now.toString().slice(2, 4) + "-" + String(1000 + tripSeq),
      crop, tonsPlanned, ratePerTon, distanceKm,
      farmId: field.farmId, fieldId: field.id, elevatorId: elevator.id,
      vehicleId: vehicle.id, driverId: driver.id,
      dispatcherId: pick(staff.filter((s) => s.role === "dispatcher")).id,
      status: "scheduled", prevStatus: null,
      delayed: false, delayReason: "", problem: false, problemText: "",
      loadGrossKg: 0, loadTareKg: 0, unloadGrossKg: 0, unloadTareKg: 0,
      createdAt: iso(t0), updatedAt: iso(t0 + 2 * H), etaAt: iso(t0 + ri(3, 9) * H),
      statusHistory: [], notes: "",
    };
    const hist = (st, at) => trip.statusHistory.push({ status: st, at: iso(at), by: "Система" });
    const setStatus = (st, at) => { trip.status = st; trip.updatedAt = iso(at); hist(st, at); };

    if (bucket === "completed") {
      const loadNet = Math.round(tonsPlanned * 1000 * rf(0.94, 1.0));
      const tare = ri(13500, 16200);
      const diffKg = Math.round(loadNet * rf(-0.004, 0.004));
      trip.loadTareKg = tare; trip.loadGrossKg = tare + loadNet;
      trip.unloadTareKg = tare + ri(-60, 60);
      trip.unloadNetKg = loadNet - diffKg;
      trip.unloadGrossKg = trip.unloadTareKg + trip.unloadNetKg;
      let at = t0;
      ["scheduled", "assigned", "accepted", "to_field", "loading", "loaded", "to_elevator", "unloading", "weighing", "completed"].forEach((st) => { at += ri(25, 110) * 60000; setStatus(st, at); });
      const tons = trip.unloadNetKg / 1000;
      trip.revenue = Math.round(tons * ratePerTon);
      trip.driverPay = driverPay(driver, trip, tons);
      driver.tripsDone++; driver.earningsMonth += trip.driverPay; driver.hoursMonth += ri(5, 9);
      vehicle.odometerKm += distanceKm * 2 + ri(2, 14);
      finances.push({ id: finances.length + 1, date: iso(at), type: "income", category: "Перевозка зерна", amount: trip.revenue, tripId: trip.id, vehicleId: vehicle.id, description: "Оплата за рейс " + trip.number, counterparty: farms[field.farmId - 1].name });
      documents.push({ id: documents.length + 1, tripId: trip.id, type: "load_weigh", name: "вес-загрузка-" + trip.number + ".jpg", uploadedBy: driver.name, at: iso(at - 3 * H), sizeKb: ri(180, 1400) });
      documents.push({ id: documents.length + 1, tripId: trip.id, type: "unload_weigh", name: "вес-выгрузка-" + trip.number + ".jpg", uploadedBy: driver.name, at: iso(at), sizeKb: ri(180, 1400) });
      if (tripSeq % 2 === 0) documents.push({ id: documents.length + 1, tripId: trip.id, type: "waybill", name: "ТТН-" + trip.number + ".jpg", uploadedBy: driver.name, at: iso(at), sizeKb: ri(300, 2200) });
    } else if (bucket === "active" || bucket === "delayed" || bucket === "problem") {
      const chain = ["assigned", "accepted", "to_field", "loading", "loaded", "to_elevator", "unloading", "weighing"];
      const depth = bucket === "active" ? ri(1, 8) : ri(2, 7);
      let at = t0;
      hist("scheduled", at);
      for (let k = 0; k < depth; k++) { at += ri(15, 80) * 60000; setStatus(chain[k], at); }
      if (trip.status === "loading" || trip.status === "loaded" || trip.status === "to_elevator" || trip.status === "unloading" || trip.status === "weighing") {
        const loadNet = Math.round(tonsPlanned * 1000 * rf(0.95, 1.0));
        const tare = ri(13500, 16200);
        trip.loadTareKg = tare; trip.loadGrossKg = tare + loadNet;
        documents.push({ id: documents.length + 1, tripId: trip.id, type: "load_weigh", name: "вес-загрузка-" + trip.number + ".jpg", uploadedBy: driver.name, at: iso(at), sizeKb: ri(180, 1200) });
        documents.push({ id: documents.length + 1, tripId: trip.id, type: "photo_load", name: "IMG_load_" + trip.number + ".jpg", uploadedBy: driver.name, at: iso(at), sizeKb: ri(900, 3200) });
      }
      if (bucket === "delayed") {
        trip.prevStatus = trip.status; trip.status = "delayed"; trip.delayed = true;
        trip.delayReason = pick(["Очередь на элеваторе", "Дождь в поле — загрузка задерживается", "Ожидание погрузки у хозяйства", "Пробки на подъезде к элеватору", "Перевес — пересортировка"]);
        hist("delayed", at + 20 * 60000);
      }
      if (bucket === "problem") {
        trip.prevStatus = trip.status; trip.status = "problem"; trip.problem = true;
        trip.problemText = pick(["Прокол колеса на маршруте", "Машина застряла в поле после дождя", "Датчик давления — нужна проверка механика", "Течь топлива, остановка для осмотра", "Поломка гидроцилиндра кузова"]);
        hist("problem", at + 20 * 60000);
      }
      if (rnd() > 0.55) {
        messages.push({ id: messages.length + 1, tripId: trip.id, fromRole: "dispatcher", fromName: "Елена Миронова", text: pick(["Поле «" + fields[trip.fieldId - 1].name.replace("Поле «", "").replace("»", "") + "» готово к загрузке, подъезжай к весовой.", "Элеватор подтверждает приёмку. Без очереди — окно в " + ri(10, 18) + ":00.", "Как дорога? Отпишись на погрузке.", "Влажность проверили — в норме. Грузимся как обычно."]), at: iso(at + 10 * 60000) });
        messages.push({ id: messages.length + 1, tripId: trip.id, fromRole: "driver", fromName: driver.name, text: pick(["Понял, еду.", "На месте, жду погрузчик.", "Дорога нормальная, иду по графику.", "Записал вес, фото отправил."]), at: iso(at + 18 * 60000) });
      }
    } else if (bucket === "assigned") {
      hist("scheduled", t0); setStatus("assigned", t0 + 30 * 60000);
    } else {
      hist("scheduled", t0);
      trip.createdAt = iso(now + ri(1, 3) * D); trip.etaAt = iso(now + ri(2, 5) * D);
    }
    trips.push(trip);
    return trip;
  }

  for (let i = 0; i < 40; i++) makeTrip("completed");
  for (let i = 0; i < 20; i++) makeTrip(i < 10 ? "delayed" : "problem");
  for (let i = 0; i < 4; i++) makeTrip("assigned");
  for (let i = 0; i < 36; i++) makeTrip("scheduled");

  // remaining vehicles: 1 maintenance, 1 repair (28 busy above)
  const freeV = vehicles.filter((v) => v.status === "available");
  if (freeV[0]) freeV[0].status = "maintenance";
  if (freeV[1]) freeV[1].status = "repair";

  // fuel 100
  const fuel = [];
  for (let i = 0; i < 100; i++) {
    const v = pick(vehicles), d = pick(drivers);
    const liters = ri(70, 340), price = rf(57.5, 64.5);
    fuel.push({
      id: i + 1, date: iso(now - ri(0, 30) * D - ri(0, 20) * H),
      vehicleId: v.id, driverId: d.id, tripId: rnd() > 0.6 ? ri(1, 40) : null,
      liters, pricePerL: +price.toFixed(2), cost: Math.round(liters * price),
      odometerKm: v.odometerKm - ri(0, 9000),
      station: pick(["АЗС «Роснефть»", "АЗС «Лукойл»", "АЗС «Газпромнефть»", "База ГСМ"]),
    });
  }
  fuel.sort((a, b) => (a.date < b.date ? 1 : -1));

  // repairs 30
  const repairs = [];
  for (let i = 0; i < 30; i++) {
    const v = pick(vehicles);
    const st = i < 20 ? "done" : i < 26 ? "in_progress" : "planned";
    repairs.push({
      id: i + 1, date: iso(now - ri(1, 35) * D),
      vehicleId: v.id, type: pick(REPAIR_TYPES),
      description: pick(["Замена масла и фильтров", "Комплект шин передняя ось", "Ревизия тормозной системы", "Ремонт кузова, замена борта", "Диагностика двигателя", "Замена сцепления", "Плановое ТО-2", "Ремонт электрики, генератор"]),
      status: st, cost: st === "planned" ? 0 : ri(4500, 120000),
      mileageKm: Math.max(1000, v.odometerKm - ri(0, 20000)),
      mechanicId: pick(staff.filter((s) => s.role === "mechanic")).id,
    });
  }

  // docs to reach 100
  while (documents.length < 100) {
    const t = pick(trips.filter((x) => x.status === "completed"));
    const type = pick(["photo_load", "photo_unload", "invoice", "waybill"]);
    documents.push({ id: documents.length + 1, tripId: t.id, type, name: type.replace("_", "-") + "-" + t.number + "-" + documents.length + ".jpg", uploadedBy: pick(drivers).name, at: t.updatedAt, sizeKb: ri(200, 3000) });
  }
  if (documents.length > 100) documents.length = 100;

  // finances to 80
  const finCats = [
    ["expense", "Топливо", () => ri(8000, 40000), "Заправка автопарка"],
    ["expense", "Оплата водителям", () => ri(18000, 90000), "Начисления по рейсам"],
    ["expense", "Ремонт и ТО", () => ri(6000, 85000), "Ремонт техники"],
    ["expense", "Прочее", () => ri(1500, 12000), "Расходные материалы"],
  ];
  while (finances.length < 80) {
    const [type, cat, gen, desc] = pick(finCats);
    finances.push({ id: finances.length + 1, date: iso(now - ri(0, 30) * D), type, category: cat, amount: gen(), tripId: null, vehicleId: null, description: desc, counterparty: pick(TOWNS) });
  }
  finances.sort((a, b) => (a.date < b.date ? 1 : -1));

  const notifications = [
    { id: 1, toRole: "owner", toDriverId: null, type: "deviation", title: "Отклонение веса по рейсу", body: "Требуется проверка данных взвешивания", at: ago(3 * H), read: false },
    { id: 2, toRole: "dispatcher", toDriverId: null, type: "problem", title: "Проблема в рейсе", body: "Водитель сообщил о неисправности на маршруте", at: ago(40 * 60000), read: false },
  ];

  const activity = [
    { id: 1, actor: "Елена Миронова", text: "Создал рейс ГР-26-1041: поле → элеватор, 24 т пшеницы", at: ago(2 * H) },
    { id: 2, actor: "Сергей Ткаченко", text: "Поставил КАМАЗ №107 на плановое ТО", at: ago(5 * H) },
    { id: 3, actor: "Марина Лебедева", text: "Провёл оплату по счетам элеваторов", at: ago(9 * H) },
  ];

  const driverWithTrips = drivers.find((d) => d.status === "on_trip") || drivers[0];

  return {
    version: 1,
    company: COMPANY,
    vehicles, drivers, staff, farms, fields, elevators,
    trips, fuel, repairs, documents, finances, messages, notifications, activity,
    settings: { deviationPct: 0.5, deviationKg: 200 },
    activeDriverId: driverWithTrips.id,
    counters: { trip: 100, fuel: 100, repair: 30, doc: documents.length, fin: finances.length, msg: messages.length, notif: notifications.length, act: activity.length, vehicle: 30, driver: 30, farm: 20, field: 15, elevator: 8 },
  };
}

export function driverPay(driver, trip, tonsDelivered) {
  const t = trip || {};
  switch (driver.payModel) {
    case "per_ton": return Math.round(tonsDelivered * driver.payRate);
    case "per_trip": return driver.payRate;
    case "per_km": return Math.round((t.distanceKm || 0) * 2 * driver.payRate);
    case "hourly": return Math.round((t.distanceKm || 30) / 38 * driver.payRate * 1.6);
    case "percent": return Math.round((t.revenue || tonsDelivered * (t.ratePerTon || 1800)) * driver.payRate / 100);
    default: return 0;
  }
}

export function tripWeights(trip) {
  const loadNet = trip.loadGrossKg && trip.loadTareKg ? trip.loadGrossKg - trip.loadTareKg : 0;
  const unloadNet = trip.unloadGrossKg && trip.unloadTareKg ? trip.unloadGrossKg - trip.unloadTareKg : 0;
  const diffKg = loadNet && unloadNet ? loadNet - unloadNet : 0;
  return { loadNet, unloadNet, diffKg };
}

export function deviationInfo(state, trip) {
  const { loadNet, diffKg } = tripWeights(trip);
  if (!loadNet || !diffKg) return null;
  const pct = Math.abs(diffKg) / loadNet * 100;
  const over = Math.abs(diffKg) > state.settings.deviationKg && pct > state.settings.deviationPct;
  return { diffKg, pct: +pct.toFixed(2), over };
}

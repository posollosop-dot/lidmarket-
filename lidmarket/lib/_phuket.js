// PHUKET RENT FLOW — core: roles, dictionaries, schema, deterministic seed.
// State is stored as one JSON document per workspace (table phuket_state),
// mutated by lib/_phuket_ops.js. Prices are in Thai baht (THB).

export const PHUKET_ROLES = ["owner", "manager", "admin", "booker", "deliverer", "mechanic", "accountant"];
export const PHUKET_ROLE_LABELS = {
  owner: "Собственник",
  manager: "Управляющий",
  admin: "Администратор",
  booker: "Менеджер бронирований",
  deliverer: "Выдача и возврат",
  mechanic: "Механик",
  accountant: "Финансовый менеджер",
};

export const CATEGORIES = { scooter: "Скутеры", motorbike: "Мотоциклы", jetski: "Гидроциклы" };
export const CATEGORY_ICONS = { scooter: "🛵", motorbike: "🏍", jetski: "🌊" };

export const VEHICLE_STATUSES = ["available", "reserved", "rented", "maintenance"];
export const VEHICLE_STATUS_LABELS = {
  available: "Доступна", reserved: "Забронирована", rented: "В аренде", maintenance: "На обслуживании",
};

export const RENTAL_STATUSES = ["reserved", "active", "completed", "cancelled"];
export const RENTAL_STATUS_LABELS = {
  reserved: "Забронирована", active: "В аренде", completed: "Завершена", cancelled: "Отменена",
};

export const PAYMENT_TYPES = { rental: "Оплата аренды", deposit: "Залог", refund: "Возврат", extra: "Доп. платёж" };
export const PAY_METHODS = { cash: "Наличные", card: "Карта", transfer: "Перевод" };

export const MAINT_TYPES = ["Плановое ТО", "Замена масла", "Замена шин", "Ремонт двигателя", "Тормоза", "Электрика", "Кузов и пластик", "Диагностика", "Прочее"];
export const MAINT_STATUS_LABELS = { planned: "Запланировано", in_progress: "В работе", done: "Выполнено" };

export const EXTRAS = [
  { key: "helmet2", name: "Второй шлем", price: 0, perDay: false },
  { key: "insurance", name: "Полная страховка", price: 400, perDay: true },
  { key: "childseat", name: "Детское кресло", price: 300, perDay: false },
  { key: "delivery", name: "Доставка клиенту", price: 500, perDay: false },
];

export const POINTS = [
  { id: "patong", name: "Патонг · главный офис", x: 118, y: 150 },
  { id: "kamala", name: "Камала", x: 96, y: 92 },
  { id: "karon", name: "Карон", x: 128, y: 196 },
  { id: "kata", name: "Ката", x: 162, y: 228 },
  { id: "town", name: "Пхукет-Таун", x: 252, y: 158 },
  { id: "airport", name: "Аэропорт · склад", x: 228, y: 52 },
];

export const COMPANY = { name: "PHUKET RENT FLOW", sub: "Аренда байков, мотоциклов и гидроциклов · Пхукет" };

// price by duration: months (30d) -> weeks (7d) -> days
export function calcPrice(v, days) {
  let d = Math.max(1, Math.round(Number(days) || 1));
  let total = 0;
  const m = Math.floor(d / 30); if (m) { total += m * v.priceMonth; d -= m * 30; }
  const w = Math.floor(d / 7); if (w) { total += w * v.priceWeek; d -= w * 7; }
  total += d * v.priceDay;
  return total;
}
export function extrasPrice(keys, days) {
  let sum = 0;
  (keys || []).forEach((k) => {
    const e = EXTRAS.find((x) => x.key === k);
    if (e) sum += e.price * (e.perDay ? Math.max(1, days) : 1);
  });
  return sum;
}
export function daysBetween(a, b) {
  return Math.max(1, Math.ceil((new Date(b).getTime() - new Date(a).getTime()) / 86400e3));
}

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
export async function ensurePhuketSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS phuket_state (
      workspace_id BIGINT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
}

async function loadStateRow(sql, workspaceId) {
  const [row] = await sql`SELECT data FROM phuket_state WHERE workspace_id = ${workspaceId}`;
  if (!row) return null;
  return typeof row.data === "string" ? JSON.parse(row.data) : row.data;
}

export async function savePhuketState(sql, workspaceId, state) {
  await sql`
    INSERT INTO phuket_state (workspace_id, data, updated_at)
    VALUES (${workspaceId}, ${JSON.stringify(state)}::jsonb, now())
    ON CONFLICT (workspace_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
}

export async function ensurePhuket(sql, workspaceId) {
  await ensurePhuketSchema(sql);
  let state = await loadStateRow(sql, workspaceId);
  if (!state) {
    state = seedPhuket();
    await savePhuketState(sql, workspaceId, state);
  }
  return { id: workspaceId, workspaceId, state };
}

export async function resetPhuket(sql, workspaceId) {
  await savePhuketState(sql, workspaceId, seedPhuket());
}

export function getPhuketState(sql, workspaceId) {
  return loadStateRow(sql, workspaceId);
}

// ---------- seed ----------
export function seedPhuket() {
  const rnd = mulberry32(20261231);
  const now = Date.now();
  const H = 3600e3, D = 24 * H;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const iso = (t) => new Date(t).toISOString();

  const staff = [
    { id: 1, name: "Артём Волков", role: "owner", phone: "+7 916 204-18-44" },
    { id: 2, name: "Somchai Rattanaporn", role: "manager", phone: "+66 81 240-5511" },
    { id: 3, name: "Наталья Петрова", role: "admin", phone: "+7 903 551-27-90" },
    { id: 4, name: "Kritsada M.", role: "booker", phone: "+66 89 774-9021" },
    { id: 5, name: "Ольга Смирнова", role: "booker", phone: "+7 985 330-61-72" },
    { id: 6, name: "Anucha P.", role: "deliverer", phone: "+66 90 111-8834" },
    { id: 7, name: "Виктор Орлов", role: "deliverer", phone: "+7 926 708-45-13" },
    { id: 8, name: "Somsak T.", role: "mechanic", phone: "+66 84 662-1190" },
    { id: 9, name: "Дмитрий Ким", role: "mechanic", phone: "+7 911 840-26-57" },
    { id: 10, name: "Pimrunrat S.", role: "accountant", phone: "+66 92 447-3308" },
  ];

  const V = (id, name, category, year, plate, priceDay, priceWeek, priceMonth, deposit, photo, pointId, mileage, svcIn, condition) => ({
    id, name, category, year, plate, number: plate,
    priceDay, priceWeek, priceMonth, deposit,
    status: "available", pointId, mileage,
    nextServiceAt: iso(now + svcIn * D), condition, photo,
  });
  const vehicles = [
    V(1, "Honda Click 160", "scooter", 2023, "1กข 4821", 300, 1800, 5200, 3000, "assets/phuket/scooter1.jpg", "patong", 18450, 12, "Отличное"),
    V(2, "Honda PCX 160", "scooter", 2024, "2กค 1177", 450, 2700, 8000, 5000, "assets/phuket/scooter2.jpg", "patong", 9210, 21, "Отличное"),
    V(3, "Yamaha NMAX 155", "scooter", 2023, "1กข 9034", 400, 2400, 7200, 4000, "assets/phuket/scooter3.jpg", "karon", 21300, 6, "Хорошее"),
    V(4, "Vespa Primavera 150", "scooter", 2022, "3กง 2210", 500, 3000, 9000, 6000, "assets/phuket/scooter1.jpg", "kata", 26780, 18, "Хорошее"),
    V(5, "Honda ADV 160", "scooter", 2024, "2กจ 5561", 500, 3000, 9000, 5000, "assets/phuket/scooter2.jpg", "patong", 7640, 25, "Отличное"),
    V(6, "Yamaha Aerox 155", "scooter", 2023, "1กข 7780", 400, 2400, 7200, 4000, "assets/phuket/scooter3.jpg", "kamala", 19820, 9, "Хорошее"),
    V(7, "Honda Scoopy 110", "scooter", 2022, "4กก 3345", 250, 1500, 4500, 2000, "assets/phuket/scooter2.jpg", "patong", 31240, -2, "Требует ТО"),
    V(8, "Vespa GTS 300", "scooter", 2023, "3กข 9021", 700, 4200, 12500, 8000, "assets/phuket/scooter1.jpg", "town", 14310, 30, "Отличное"),
    V(9, "Honda Rebel 500", "motorbike", 2023, "8กข 4410", 1200, 7200, 21000, 10000, "assets/phuket/bike1.jpg", "patong", 11260, 14, "Отличное"),
    V(10, "Kawasaki Ninja 400", "motorbike", 2024, "9กค 6651", 1300, 7800, 23000, 12000, "assets/phuket/bike2.jpg", "patong", 6890, 22, "Отличное"),
    V(11, "Royal Enfield Classic 350", "motorbike", 2022, "7กง 1188", 1100, 6600, 19000, 8000, "assets/phuket/bike3.jpg", "kata", 22450, 4, "Хорошее"),
    V(12, "Honda CB500X", "motorbike", 2023, "8กจ 3377", 1400, 8400, 24000, 12000, "assets/phuket/bike2.jpg", "airport", 15870, 16, "Отличное"),
    V(13, "KTM Duke 390", "motorbike", 2023, "9กข 2290", 1500, 9000, 26000, 12000, "assets/phuket/bike1.jpg", "patong", 12980, 11, "Хорошее"),
    V(14, "Sea-Doo GTX 130", "jetski", 2023, "JS-4101", 5500, 31000, 88000, 20000, "assets/phuket/jetski.jpg", "patong", 214, 8, "Отличное"),
    V(15, "Yamaha WaveRunner EX", "jetski", 2024, "JS-4102", 5000, 28000, 80000, 20000, "assets/phuket/jetski.jpg", "karon", 142, 19, "Отличное"),
    V(16, "Sea-Doo Spark Trixx", "jetski", 2022, "JS-4103", 4200, 24000, 68000, 15000, "assets/phuket/jetski.jpg", "kamala", 388, -3, "Ремонт помпы"),
  ];

  const FIRST = ["Александр", "Мария", "Дмитрий", "Елена", "Игорь", "Анна", "Сергей", "Olga", "James", "Sophie", "Lukas", "Emma", "Kenji", "Nattaya"];
  const LAST = ["Соколов", "Petrova", "Kozlov", "Novak", "Schmidt", "Dubois", "Tanaka", "Müller", "Rossi", "Ivanova", "Smirnov", "Watanabe"];
  const NAT = [["Россия", "🇷🇺"], ["Германия", "🇩🇪"], ["Франция", "🇫🇷"], ["Великобритания", "🇬🇧"], ["Япония", "🇯🇵"], ["Казахстан", "🇰🇿"], ["Таиланд", "🇹🇭"]];
  const clients = [];
  for (let i = 1; i <= 14; i++) {
    const nat = NAT[i % NAT.length];
    clients.push({
      id: i,
      name: pick(FIRST) + " " + pick(LAST),
      phone: (i % 3 === 0 ? "+66 8" : "+7 9") + ri(10, 99) + " " + ri(100, 999) + "-" + ri(10, 99) + "-" + ri(10, 99),
      passport: pick(["P", "C", "AB"]) + ri(1000000, 9999999),
      passportExpiry: iso(now + ri(200, 1400) * D),
      nationality: nat[0], natFlag: nat[1],
      license: i % 5 === 4 ? "—" : (i % 2 ? "A" : "A2"),
      rating: Math.round(rf2() * 10) / 10,
      problem: i === 4 || i === 11,
      notes: i === 4 ? "Поздние возвраты дважды" : i === 11 ? "Претензии к состоянию после возврата" : "",
      createdAt: iso(now - ri(20, 300) * D),
    });
  }
  function rf2() { return 3.4 + rnd() * 1.6; }

  const counters = { vehicle: 16, client: 14, rental: 0, payment: 0, maint: 0, notif: 0, act: 0, contract: 0 };
  const payments = [];
  const rentals = [];
  const conflict = (vehicleId, sMs, eMs) =>
    rentals.some((r) => r.vehicleId === vehicleId && ["reserved", "active"].includes(r.status) && new Date(r.startAt).getTime() < eMs && new Date(r.endAt).getTime() > sMs);

  function mkRental({ vehicle, client, startMs, days, status, extras = [], deliveryNeeded = false, staffId = null }) {
    counters.rental++; counters.contract++;
    const endMs = startMs + days * D;
    const base = calcPrice(vehicle, days);
    const exTotal = extrasPrice(extras, days);
    const r = {
      id: counters.rental,
      number: "PR-26-" + String(1000 + counters.rental),
      contractNo: "CT-" + String(100 + counters.contract),
      vehicleId: vehicle.id, clientId: client.id,
      startAt: iso(startMs), endAt: iso(endMs), actualReturnAt: null,
      days, priceTotal: base + exTotal, basePrice: base, extrasTotal: exTotal, extras,
      deposit: vehicle.deposit, extraCharges: 0,
      status, issuedById: staffId, issueFuel: null, returnFuel: null,
      issueNote: "", returnNote: "",
      delivery: deliveryNeeded
        ? { needed: true, pointId: vehicle.pointId, address: "", staffId: staffId || pick(staff.filter((s) => s.role === "deliverer")).id, status: status === "completed" ? "returned" : "pending", at: null }
        : { needed: false, pointId: vehicle.pointId, address: "", staffId: null, status: "none", at: null },
      comments: [], createdAt: iso(now - ri(0, 2) * D - ri(0, 10) * H),
    };
    rentals.push(r);
    return r;
  }
  function pay(rental, type, amount, method, atMs, staffId) {
    if (!amount) return;
    counters.payment++;
    payments.push({ id: counters.payment, rentalId: rental.id, type, amount, method, at: iso(atMs), byId: staffId || rental.issuedById || 3 });
  }
  const METHODS = ["cash", "card", "transfer"];

  // completed rentals: past 28 days
  let guard = 0;
  while (rentals.filter((r) => r.status === "completed").length < 24 && guard++ < 400) {
    const vehicle = pick(vehicles.filter((v) => v.category !== "jetski" || rnd() > 0.5));
    const client = pick(clients);
    const days = vehicle.category === "jetski" ? ri(1, 2) : ri(1, 9);
    const startMs = now - ri(2, 27) * D - ri(0, 8) * H;
    if (conflict(vehicle.id, startMs, startMs + days * D)) continue;
    const r = mkRental({ vehicle, client, startMs, days, status: "completed", extras: rnd() > 0.6 ? ["helmet2"] : [], staffId: pick(staff.filter((s) => ["admin", "booker", "deliverer"].includes(s.role))).id });
    r.actualReturnAt = iso(startMs + days * D + ri(-3, 3) * H);
    r.issueFuel = ri(70, 100); r.returnFuel = Math.max(10, r.issueFuel - ri(20, 60));
    pay(r, "rental", r.priceTotal, pick(METHODS), startMs, r.issuedById);
    pay(r, "deposit", r.deposit, pick(METHODS), startMs, r.issuedById);
    pay(r, "refund", r.deposit, pick(METHODS), startMs + days * D, r.issuedById);
  }
  // active rentals
  const activePlan = [1, 2, 5, 9, 14];
  let todayPaid = 0;
  activePlan.forEach((vid, i) => {
    const vehicle = vehicles.find((v) => v.id === vid);
    if (!vehicle || conflict(vid, now - 2 * D, now + 5 * D)) return;
    const days = vehicle.category === "jetski" ? 1 : ri(3, 6);
    const startMs = now - ri(0, 1) * D - ri(1, 6) * H;
    const r = mkRental({ vehicle, client: pick(clients), startMs, days, status: "active", extras: i === 1 ? ["insurance"] : [], deliveryNeeded: i === 2, staffId: 6 });
    r.issueFuel = ri(80, 100);
    pay(r, "rental", r.priceTotal, pick(METHODS), startMs, 6);
    pay(r, "deposit", r.deposit, "cash", startMs, 6);
    if (todayPaid < 2) { const sod = new Date(now); sod.setHours(0, 0, 0, 0); pay(r, "extra", vehicle.priceDay, "card", Math.max(now - H, sod.getTime() + 6e4), 6); todayPaid++; }
    vehicle.status = "rented";
  });
  // overdue rentals (end passed, still out)
  [3, 11].forEach((vid) => {
    const vehicle = vehicles.find((v) => v.id === vid);
    if (!vehicle || conflict(vid, now - 8 * D, now - 1 * D)) return;
    const days = 3;
    const startMs = now - 6 * D - ri(1, 5) * H;
    const r = mkRental({ vehicle, client: pick(clients), startMs, days, status: "active", staffId: 7 });
    r.issueFuel = 90;
    pay(r, "rental", r.priceTotal, "card", startMs, 7);
    pay(r, "deposit", r.deposit, "card", startMs, 7);
    vehicle.status = "rented";
  });
  // reserved (future)
  [[6, 2], [10, 4], [15, 3], [4, 5]].forEach(([vid, inDays]) => {
    const vehicle = vehicles.find((v) => v.id === vid);
    if (!vehicle || vehicle.status === "maintenance") return;
    const days = vehicle.category === "jetski" ? 1 : ri(2, 5);
    const startMs = now + inDays * D + ri(0, 5) * H;
    if (conflict(vid, startMs, startMs + days * D)) return;
    mkRental({ vehicle, client: pick(clients), startMs, days, status: "reserved", deliveryNeeded: inDays === 2, staffId: 4 });
    if (vehicle.status === "available") vehicle.status = "reserved";
  });
  // cancelled
  [8, 13].forEach((vid) => {
    const vehicle = vehicles.find((v) => v.id === vid);
    if (!vehicle) return;
    const startMs = now - ri(3, 10) * D;
    const r = mkRental({ vehicle, client: pick(clients), startMs, days: ri(2, 4), status: "cancelled", staffId: 5 });
    r.cancelReason = "Клиент перенёс поездку";
  });
  // maintenance vehicles + records
  vehicles.find((v) => v.id === 7).status = "maintenance";
  vehicles.find((v) => v.id === 16).status = "maintenance";
  const maintenance = [];
  const maintSeed = [
    [7, "Замена масла", 900, 8, -1, "done"], [7, "Плановое ТО", 2400, 8, -20, "done"],
    [16, "Ремонт двигателя", 18500, 8, -2, "in_progress"], [16, "Диагностика", 1200, 9, -2, "done"],
    [3, "Замена шин", 3200, 9, -12, "done"], [11, "Плановое ТО", 2800, 8, -9, "done"],
    [1, "Замена масла", 850, 8, -15, "done"], [14, "Тормоза", 2600, 9, -18, "done"],
    [5, "Диагностика", 600, 8, -4, "done"], [13, "Электрика", 4100, 9, -25, "done"],
  ];
  maintSeed.forEach(([vid, type, cost, mechId, agoDays, status]) => {
    counters.maint++;
    maintenance.push({
      id: counters.maint, vehicleId: vid, type, cost,
      date: iso(now + agoDays * D), mechanicId: mechId, status,
      note: "", nextDueAt: iso(now + ri(25, 60) * D),
    });
  });

  const activity = [
    { id: 1, actor: "Kritsada M.", text: "создал бронирование PR-26-1031 (Honda PCX 160)", at: iso(now - 3 * H) },
    { id: 2, actor: "Anucha P.", text: "выдал Honda Click 160 клиенту", at: iso(now - 5 * H) },
    { id: 3, actor: "Somsak T.", text: "начал диагностику Sea-Doo Spark Trixx", at: iso(now - 1 * D) },
  ];
  counters.act = 3;

  return {
    version: 1,
    company: COMPANY,
    staff, vehicles, clients, rentals, payments, maintenance,
    notifications: [
      { id: 1, toRole: "admin", type: "overdue", title: "Просрочка возврата", body: "Yamaha NMAX 155 должна вернуться сегодня утром", at: iso(now - 2 * H), read: false },
      { id: 2, toRole: "mechanic", type: "service", title: "ТО скоро", body: "Honda Scoopy 110: срок обслуживания прошёл", at: iso(now - 5 * H), read: false },
    ],
    activity,
    counters,
    settings: { currency: "THB", lateFeePerDay: "priceDay", depositFreeDaysNote: "" },
  };
}

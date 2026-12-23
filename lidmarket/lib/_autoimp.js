// AUTO IMPORT PRO — core: roles, dictionaries, import cost calculator, seed.
// State: one JSON document per workspace (table autoimp_state), like GRAIN FLOW.

export const AUTOIMP_ROLES = ["owner", "manager", "buyer", "logistics", "accountant", "client"];
export const AUTOIMP_ROLE_LABELS = {
  owner: "Руководитель",
  manager: "Менеджер продаж",
  buyer: "Байер · закупщик",
  logistics: "Логист",
  accountant: "Бухгалтер",
  client: "Клиент",
};

export const CAR_STATUSES = ["auction", "bought", "shipping", "customs", "in_stock", "reserved", "sold"];
export const CAR_STATUS_LABELS = {
  auction: "Аукцион",
  bought: "Куплен на аукционе",
  shipping: "В пути",
  customs: "Таможня и ЭПТС",
  in_stock: "В наличии",
  reserved: "Забронирован",
  sold: "Продан",
};

export const COUNTRIES = {
  germany: { name: "Германия", currency: "EUR", port: "Бремерхафен", shippingRub: 430000, days: 42 },
  japan: { name: "Япония", currency: "JPY", port: "Йокогама", shippingRub: 265000, days: 24 },
  korea: { name: "Корея", currency: "KRW", port: "Пусан", shippingRub: 215000, days: 18 },
  usa: { name: "США", currency: "USD", port: "Сиэтл", shippingRub: 520000, days: 38 },
  uae: { name: "ОАЭ", currency: "USD", port: "Джебель-Али", shippingRub: 360000, days: 26 },
  uk: { name: "Великобритания", currency: "GBP", port: "Саутгемптон", shippingRub: 470000, days: 39 },
};
export const RATES = { EUR: 98.5, USD: 90.2, JPY: 0.598, KRW: 0.0662, GBP: 114.8, RUB: 1 };

export const MILESTONE_STAGES = [
  "Выигран на аукционе",
  "Оплата и документы",
  "Автомобиль отгружен из страны",
  "Морской путь",
  "Прибыл в порт назначения",
  "Таможня и ЭПТС",
  "Доставка до Москвы",
  "Готов к выдаче клиенту",
];
// which stage index corresponds to each status (milestones filled up to it)
export const STATUS_STAGE = { auction: -1, bought: 1, shipping: 4, customs: 5, in_stock: 7, reserved: 7, sold: 7 };

export const PHOTO_SETS = {
  "s-class": ["/assets/cars/s-class-1.jpg", "/assets/cars/s-class-2.jpg", "/assets/cars/int-2.jpg"],
  "m8": ["/assets/cars/m8-1.jpg", "/assets/cars/m8-2.jpg", "/assets/cars/int-3.jpg"],
  "porsche": ["/assets/cars/porsche-1.jpg", "/assets/cars/porsche-2.jpg"],
  "rs7": ["/assets/cars/rs7-1.jpg", "/assets/cars/rs7-2.jpg", "/assets/cars/int-1.jpg"],
  "rr": ["/assets/cars/rr-1.jpg", "/assets/cars/rr-2.jpg", "/assets/cars/int-2.jpg"],
  "aston": ["/assets/cars/aston-1.jpg", "/assets/cars/aston-2.jpg"],
  "lc300": ["/assets/cars/lc300-1.jpg", "/assets/cars/lc300-2.jpg", "/assets/cars/int-1.jpg"],
  "tesla": ["/assets/cars/tesla-1.jpg", "/assets/cars/tesla-2.jpg", "/assets/cars/int-3.jpg"],
  "sonata": ["/assets/cars/sonata-1.jpg", "/assets/cars/sonata-2.jpg"],
  "k5": ["/assets/cars/k5-1.jpg", "/assets/cars/k5-2.jpg"],
  "x5": ["/assets/cars/x5-1.jpg", "/assets/cars/x5-2.jpg", "/assets/cars/int-2.jpg"],
  "lexus": ["/assets/cars/lexus-1.jpg", "/assets/cars/lexus-2.jpg", "/assets/cars/int-1.jpg"],
};
export const DOC_TYPES = {
  auction_sheet: "Аукционный лист",
  inspection: "Фото осмотра инспектора",
  contract: "Договор купли-продажи",
  invoice: "Инвойс / счёт",
  customs_doc: "Таможенные документы и ЭПТС",
  photo_extra: "Дополнительные фото",
};

export const COMPANY = { name: "AUTO IMPORT PRO", sub: "Импорт автомобилей из Европы, Японии, Кореи и США под ключ" };

// ---------- calculator (shared by server seed/actions) ----------
// Simplified, internally consistent import-under-key estimate.
export function dutyRub(priceRub, engineCc, ageYears, currency = "RUB") {
  const EUR = RATES.EUR;
  if (engineCc <= 0) return Math.round(priceRub * 0.15); // electric: simplified 15%
  if (ageYears < 3) {
    const brackets = [[1000, 1.5], [1500, 1.7], [1800, 2.5], [2300, 2.7], [3000, 3.0], [1e9, 3.6]];
    const per = brackets.find(([max]) => engineCc <= max)[1];
    return Math.round(Math.max(priceRub * 0.48, engineCc * per * EUR));
  }
  if (ageYears < 5) {
    const brackets = [[1000, 3.3], [1500, 3.4], [1800, 3.8], [2300, 4.2], [3000, 5.0], [1e9, 5.7]];
    const per = brackets.find(([max]) => engineCc <= max)[1];
    return Math.round(engineCc * per * EUR);
  }
  const brackets = [[1000, 3.5], [1500, 4.1], [1800, 4.5], [2300, 4.8], [3000, 5.5], [1e9, 6.2]];
  const per = brackets.find(([max]) => engineCc <= max)[1];
  return Math.round(engineCc * per * EUR);
}

export function calcCost(car, yearNow) {
  const c = COUNTRIES[car.country] || COUNTRIES.germany;
  const rate = RATES[car.currency] || 1;
  const priceRub = Math.round((car.priceForeign || 0) * rate);
  const shippingRub = c.shippingRub;
  const insuranceRub = Math.round((priceRub + shippingRub) * 0.012);
  const age = Math.max(0, (yearNow || 2026) - (car.year || 2024));
  const duty = dutyRub(priceRub, car.engineCc || 0, age);
  const customsFeeRub = 45000;
  const recyclingRub = (car.engineCc || 0) >= 3000 ? 612000 : (car.engineCc || 0) > 0 ? 340000 : 0;
  const brokerRub = 60000;
  const deliveryRuRub = car.country === "japan" || car.country === "korea" ? 165000 : 120000;
  const totalRub = priceRub + shippingRub + insuranceRub + duty + customsFeeRub + recyclingRub + brokerRub + deliveryRuRub;
  return { priceRub, shippingRub, insuranceRub, dutyRub: duty, customsFeeRub, recyclingRub, brokerRub, deliveryRuRub, totalRub, rate };
}

// ---------- schema ----------
export async function ensureAutoImpSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS autoimp_state (
      workspace_id BIGINT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
}

async function loadRow(sql, workspaceId) {
  const [row] = await sql`SELECT data FROM autoimp_state WHERE workspace_id = ${workspaceId}`;
  if (!row) return null;
  return typeof row.data === "string" ? JSON.parse(row.data) : row.data;
}

export async function saveAutoImpState(sql, workspaceId, state) {
  await sql`
    INSERT INTO autoimp_state (workspace_id, data, updated_at)
    VALUES (${workspaceId}, ${JSON.stringify(state)}::jsonb, now())
    ON CONFLICT (workspace_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
}

export async function ensureAutoImp(sql, workspaceId) {
  await ensureAutoImpSchema(sql);
  let state = await loadRow(sql, workspaceId);
  if (!state) {
    state = seedAutoImp();
    await saveAutoImpState(sql, workspaceId, state);
  }
  return { id: workspaceId, workspaceId, state };
}

export async function resetAutoImp(sql, workspaceId) {
  await saveAutoImpState(sql, workspaceId, seedAutoImp());
}

export function getAutoImpState(sql, workspaceId) {
  return loadRow(sql, workspaceId);
}

// ---------- seed ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fillMilestones(car, uptoIdx, baseTime) {
  const D = 86400e3;
  car.milestones = MILESTONE_STAGES.map((label, i) => ({
    label,
    date: i <= uptoIdx ? new Date(baseTime + i * 6 * D + (i * 7 % 5) * D).toISOString() : null,
  }));
}

export function seedAutoImp() {
  const rnd = mulberry32(20261222);
  const now = Date.now();
  const D = 86400e3;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const iso = (t) => new Date(t).toISOString();
  const yearNow = new Date().getFullYear();

  const staff = [
    { id: 1, name: "Дмитрий Волков", role: "manager", phone: "+7 (495) 120-45-01" },
    { id: 2, name: "Анна Соколова", role: "manager", phone: "+7 (495) 120-45-02" },
    { id: 3, name: "Игорь Санин", role: "manager", phone: "+7 (495) 120-45-03" },
    { id: 4, name: "Артём Ковалёв", role: "buyer", phone: "+7 (495) 120-45-04" },
    { id: 5, name: "Сергей Лысенко", role: "buyer", phone: "+7 (495) 120-45-05" },
    { id: 6, name: "Павел Дорофеев", role: "logistics", phone: "+7 (495) 120-45-06" },
    { id: 7, name: "Ольга Миронова", role: "logistics", phone: "+7 (495) 120-45-07" },
    { id: 8, name: "Марина Лебедева", role: "accountant", phone: "+7 (495) 120-45-08" },
  ];

  const clients = [
    { id: 1, name: "Александр Громов", phone: "+7 916 204-18-77", email: "a.gromov@mail.ru", source: "Сайт", wants: "Mercedes-Benz S-Class", budgetRub: 26000000, stage: "reserved", carId: 1, managerId: 1, spentRub: 0, note: "Хочет чёрный S-Class под ключ, ЭПТС на себя." },
    { id: 2, name: "Екатерина Власова", phone: "+7 926 311-90-42", email: "k.vlasova@gmail.com", source: "Рекомендация", wants: "BMW X5", budgetRub: 12000000, stage: "reserved", carId: 11, managerId: 2, spentRub: 0, note: "Семейный автомобиль, берегла бюджет до 12 млн." },
    { id: 3, name: "Николай Петров", phone: "+7 903 777-12-60", email: "n.petrov@yandex.ru", source: "Авито", wants: "Kia K5", budgetRub: 4200000, stage: "done", carId: 10, managerId: 1, spentRub: 0, note: "Купил K5 из Кореи, получил в Москве за 31 день." },
    { id: 4, name: "Мария Ковалёва", phone: "+7 915 640-23-18", email: "m.kovaleva@mail.ru", source: "Сайт", wants: "Porsche 911", budgetRub: 21000000, stage: "in_work", carId: 3, managerId: 2, spentRub: 0, note: "Следит за маршрутом своего 911 каждый день." },
    { id: 5, name: "Олег Зайцев", phone: "+7 925 118-55-04", email: "o.zaitsev@gmail.com", source: "Telegram", wants: "Toyota Land Cruiser 300", budgetRub: 13500000, stage: "in_work", carId: 7, managerId: 3, spentRub: 0, note: "Дизельный LC300, комплектация VX." },
    { id: 6, name: "Дарья Миронова", phone: "+7 977 230-81-36", email: "d.mironova@bk.ru", source: "Сайт", wants: "Kia K5 / Hyundai Sonata", budgetRub: 4500000, stage: "new", carId: null, managerId: 2, spentRub: 0, note: "Первый автомобиль из Кореи, нужна помощь с выбором." },
    { id: 7, name: "Сергей Орлов", phone: "+7 916 540-09-27", email: "s.orlov@mail.ru", source: "Выставка", wants: "Range Rover", budgetRub: 24000000, stage: "new", carId: null, managerId: 1, spentRub: 0, note: "Смотрит в наличии, готов к быстрому решению." },
    { id: 8, name: "Анна Лебедева", phone: "+7 929 605-44-71", email: "a.lebedeva@gmail.com", source: "Сайт", wants: "Tesla Model 3", budgetRub: 5500000, stage: "in_work", carId: null, managerId: 3, spentRub: 0, note: "Электромобиль из США, интересует батарея и зарядка дома." },
    { id: 9, name: "Михаил Тарасов", phone: "+7 965 312-78-09", email: "m.tarasev@yandex.ru", source: "Авито", wants: "Audi RS7", budgetRub: 16000000, stage: "in_work", carId: 4, managerId: 1, spentRub: 0, note: "Ждёт ЭПТС по своему RS7." },
    { id: 10, name: "Елена Фролова", phone: "+7 903 194-62-53", email: "e.frolova@mail.ru", source: "Рекомендация", wants: "Lexus RX", budgetRub: 9500000, stage: "in_work", carId: 12, managerId: 2, spentRub: 0, note: "Гибрид RX350h из Японии." },
    { id: 11, name: "Виктор Беляев", phone: "+7 926 881-37-20", email: "v.belyaev@gmail.com", source: "Telegram", wants: "BMW M8", budgetRub: 23000000, stage: "new", carId: null, managerId: 3, spentRub: 0, note: "Следит за аукционами BMW M8." },
    { id: 12, name: "Ольга Санина", phone: "+7 915 470-26-84", email: "o.sanina@bk.ru", source: "Сайт", wants: "Hyundai Sonata", budgetRub: 4300000, stage: "new", carId: null, managerId: 2, spentRub: 0, note: "Сравнила Sonata в наличии с доставкой под заказ." },
  ];

  const carDefs = [
    { id: 1, name: "Mercedes-Benz S-Class 450", year: 2023, color: "Чёрный металлик", country: "germany", currency: "EUR", priceForeign: 68500, engineCc: 3000, powerHp: 367, mileageKm: 18200, drive: "Полный 4MATIC", transmission: "АКПП 9G-Tronic", grade: "4.5 · B", inspectorNote: "Кузов в родной краске, салон без потёртостей. Замечаний по механике нет.", status: "reserved", clientId: 1, set: "s-class", vin: "W1K…•4821", auctionName: "AUTO1 GmbH · Мюнхен" },
    { id: 2, name: "BMW M8 Gran Coupe Competition", year: 2024, color: "Синий Maritime", country: "germany", currency: "EUR", priceForeign: 112000, engineCc: 4400, powerHp: 625, mileageKm: 5400, drive: "Полный xDrive", transmission: "АКПП 8 ст.", grade: "5.0 · A", inspectorNote: "Почти новый автомобиль, следы эксплуатации минимальны. Полная дилерская история.", status: "auction", clientId: null, set: "m8", vin: "WBS…•0937", auctionName: "AUTO1 GmbH · Мюнхен", bidForeign: 104500, endsInH: 26 },
    { id: 3, name: "Porsche 911 Carrera", year: 2022, color: "Синий Gentian", country: "germany", currency: "EUR", priceForeign: 74500, engineCc: 3000, powerHp: 385, mileageKm: 21900, drive: "Задний", transmission: "PDK 8 ст.", grade: "4.0 · B+", inspectorNote: "Небольшая царапина на заднем бампере (фото в галерее). Пробег подтверждён.", status: "shipping", clientId: 4, set: "porsche", vin: "WP0…•7712", auctionName: "BCA · Ганновер" },
    { id: 4, name: "Audi RS7 Sportback", year: 2023, color: "Красный Tango", country: "germany", currency: "EUR", priceForeign: 58900, engineCc: 4000, powerHp: 600, mileageKm: 9600, drive: "Полный quattro", transmission: "АКПП 8 ст.", grade: "4.5 · A-", inspectorNote: "Состояние отличное, резина 80%. Диски без бордюрных повреждений.", status: "customs", clientId: 9, set: "rs7", vin: "WUA…•5560", auctionName: "AUTO1 GmbH · Берлин" },
    { id: 5, name: "Range Rover SV Black", year: 2024, color: "Чёрный Santorini", country: "uae", currency: "USD", priceForeign: 124000, engineCc: 4400, powerHp: 530, mileageKm: 3100, drive: "Полный", transmission: "АКПП 8 ст.", grade: "S · новый", inspectorNote: "Автомобиль из дилерского стока ОАЭ, на гарантии. ПТС отсутствует — оформление через ЭПТС.", status: "in_stock", clientId: null, set: "rr", vin: "SAL…•2048", auctionName: "Дилер · Дубай" },
    { id: 6, name: "Aston Martin Vantage", year: 2023, color: "Серый Cumberland", country: "uk", currency: "GBP", priceForeign: 98500, engineCc: 4000, powerHp: 510, mileageKm: 12700, drive: "Задний", transmission: "АКПП 8 ст.", grade: "4.0 · B", inspectorNote: "Следы камня на капоте, салон в идеальном состоянии. Аукционный лист прилагается.", status: "auction", clientId: null, set: "aston", vin: "SCF…•6654", auctionName: "Copart UK · Лондон", bidForeign: 91100, endsInH: 9 },
    { id: 7, name: "Toyota Land Cruiser 300 VX", year: 2024, color: "Белый перламутр", country: "japan", currency: "JPY", priceForeign: 7850000, engineCc: 3300, powerHp: 299, mileageKm: 8900, drive: "Полный", transmission: "АКПП 10 ст.", grade: "5.0 · A", inspectorNote: "Дизель 3.3, аукционная оценка 5.0. Без замен деталей, салон как новый.", status: "shipping", clientId: 5, set: "lc300", vin: "JTE…•3319", auctionName: "USS Tokyo" },
    { id: 8, name: "Tesla Model 3 Long Range", year: 2024, color: "Белый Pearl", country: "usa", currency: "USD", priceForeign: 38500, engineCc: 0, powerHp: 498, mileageKm: 12400, drive: "Полный Dual Motor", transmission: "Электро", grade: "4.5 · B+", inspectorNote: "Батарея 94% здоровья (отчёт прилагается). Зарядный порт и кабель в порядке.", status: "auction", clientId: null, set: "tesla", vin: "5YJ…•8820", auctionName: "Copart · Лос-Анджелес", bidForeign: 35200, endsInH: 52 },
    { id: 9, name: "Hyundai Sonata 2.0", year: 2024, color: "Серебристый", country: "korea", currency: "KRW", priceForeign: 38500000, engineCc: 2000, powerHp: 150, mileageKm: 15600, drive: "Передний", transmission: "АКПП 8 ст.", grade: "4.5 · B+", inspectorNote: "Корейский аукцион, родной пробег подтверждён сервисом. Без ДТП.", status: "in_stock", clientId: null, set: "sonata", vin: "KMH…•4471", auctionName: "K Auction · Сеул" },
    { id: 10, name: "Kia K5 2.0", year: 2023, color: "Серый Steel Matte", country: "korea", currency: "KRW", priceForeign: 29800000, engineCc: 2000, powerHp: 150, mileageKm: 28400, drive: "Передний", transmission: "АКПП 8 ст.", grade: "4.0 · B", inspectorNote: "Продан клиенту Николаю Петрову. Полный цикл: аукцион → доставка → выдача за 31 день.", status: "sold", clientId: 3, set: "k5", vin: "KN1…•2290", auctionName: "K Auction · Сеул" },
    { id: 11, name: "BMW X5 xDrive40i", year: 2024, color: "Чёрный Sapphire", country: "germany", currency: "EUR", priceForeign: 64200, engineCc: 3000, powerHp: 381, mileageKm: 7300, drive: "Полный xDrive", transmission: "АКПП 8 ст.", grade: "4.5 · A-", inspectorNote: "M-пакет, панорама, лазерные фары. Замечаний нет.", status: "reserved", clientId: 2, set: "x5", vin: "WBA…•6105", auctionName: "AUTO1 GmbH · Гамбург" },
    { id: 12, name: "Lexus RX 350h", year: 2024, color: "Белый Sonic Quartz", country: "japan", currency: "JPY", priceForeign: 6420000, engineCc: 2500, powerHp: 250, mileageKm: 16800, drive: "Полный AWD", transmission: "Вариатор гибрид", grade: "4.5 · B+", inspectorNote: "Гибрид, батарея проверена. Салон без запахов, полная сервисная история Lexus.", status: "shipping", clientId: 10, set: "lexus", vin: "2T2…•9033", auctionName: "USS Osaka" },
  ];

  const cars = carDefs.map((d) => {
    const { id: _id, set, ...rest } = d;
    const car = { id: d.id, ...rest, photos: [...PHOTO_SETS[set]], photoSet: set };
    car.costs = calcCost(car, yearNow);
    const costTotal = car.costs.totalRub;
    const marginPct = d.status === "auction" ? 14 : 12 + (d.id % 5);
    car.salePriceRub = Math.round(costTotal * (1 + marginPct / 100) / 1000) * 1000;
    car.marginRub = car.salePriceRub - costTotal;
    car.bidForeign = d.bidForeign || null;
    car.endsAt = d.endsInH ? iso(now + d.endsInH * 3600e3) : null;
    car.createdAt = iso(now - ri(4, 60) * D);
    fillMilestones(car, STATUS_STAGE[car.status] ?? -1, now - ri(10, 45) * D);
    return car;
  });
  // sold car: client spent full price
  const sold = cars.find((c) => c.id === 10);
  clients[2].spentRub = sold.salePriceRub;

  const documents = [];
  let docSeq = 0;
  const addDoc = (carId, type, name, daysAgo, by) => documents.push({ id: ++docSeq, carId, type, name, at: iso(now - daysAgo * D), by });
  cars.filter((c) => c.status !== "auction").forEach((c, idx) => {
    addDoc(c.id, "auction_sheet", "auction-sheet-" + c.id + ".pdf", 30 - idx, "Байер");
    addDoc(c.id, "inspection", PHOTO_SETS[c.photoSet][0].split("/").pop().replace(".jpg", "-inspection.jpg"), 28 - idx, "Инспектор аукциона");
    if (["customs", "in_stock", "reserved", "sold"].includes(c.status)) addDoc(c.id, "customs_doc", "epts-" + c.id + ".pdf", 6 + idx, "Логист");
    if (c.status === "sold") addDoc(c.id, "contract", "contract-" + c.id + ".pdf", 2, "Менеджер");
  });

  const finances = [];
  let finSeq = 0;
  const addFin = (date, type, category, amount, carId, description, counterparty) =>
    finances.push({ id: ++finSeq, date: iso(date), type, category, amount, carId: carId || null, description, counterparty: counterparty || "" });
  // expense chain for non-auction cars (purchase+import), spread over last months
  cars.filter((c) => c.status !== "auction").forEach((c, i) => {
    addFin(now - (26 - i % 8) * D, "expense", "Покупка и импорт", c.costs.totalRub, c.id, "Импорт под ключ: " + c.name, COUNTRIES[c.country].name);
  });
  addFin(now - 2 * D, "income", "Продажа автомобиля", sold.salePriceRub, sold.id, "Продажа Kia K5 клиенту", "Николай Петров");
  for (let i = 0; i < 16; i++) {
    const cats = [["expense", "Логистика и таможня", ri(30000, 240000)], ["expense", "Аукционные сборы", ri(8000, 120000)], ["income", "Бронь автомобиля", ri(50000, 500000)], ["expense", "Прочее", ri(5000, 60000)]];
    const [t, cat, amt] = cats[ri(0, cats.length - 1)];
    addFin(now - ri(1, 150) * D, t, cat, amt, null, cat, "");
  }
  finances.sort((a, b) => (a.date < b.date ? 1 : -1));

  const notifications = [
    { id: 1, toRole: "buyer", toClientId: null, type: "auction_ends", title: "Аукцион Aston Martin завершается", body: "До конца торгов меньше суток — проверьте ставку", at: iso(now - 2 * 3600e3), read: false },
    { id: 2, toRole: "logistics", toClientId: null, type: "customs", title: "Audi RS7 на таможне", body: "Готов пакет документов для выпуска ЭПТС", at: iso(now - 5 * 3600e3), read: false },
  ];
  const activity = [
    { id: 1, actor: "Артём Ковалёв", text: "Сделал ставку по BMW M8 на AUTO1 (104 500 €)", at: iso(now - 3 * 3600e3) },
    { id: 2, actor: "Павел Дорофеев", text: "Porsche 911 отгружен из Бремерхафена, судно в пути", at: iso(now - 8 * 3600e3) },
    { id: 3, actor: "Дмитрий Волков", text: "Забронировал Mercedes S-Class за Александром Громовым", at: iso(now - 26 * 3600e3) },
  ];

  return {
    version: 1,
    company: COMPANY,
    cars, clients, staff, documents, finances, notifications, activity,
    settings: { rates: RATES, clientProfileId: 4 },
    counters: { car: 12, client: 12, fin: finances.length, doc: documents.length, notif: notifications.length, act: activity.length },
  };
}

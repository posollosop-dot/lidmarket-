// FASTENER PRO demo core: schema + realistic catalog/seed for the fastener
// trading company demo (LidMarket). Tables are prefixed fst_ and isolated
// per workspace (each visitor gets their own demo business).
import { sendPushToUser } from "./_db.js";

export const FST_ROLES = ["owner", "sales", "warehouse", "purchaser", "cashier", "picker", "client"];
export const FST_ROLE_LABELS = {
  owner: "Владелец бизнеса", sales: "Менеджер по продажам", warehouse: "Кладовщик",
  purchaser: "Закупщик", cashier: "Кассир", picker: "Комплектовщик", client: "Клиент",
};
export const FST_ORDER_STATUSES = {
  new: "Новый", confirmed: "Подтверждён", reserved: "Зарезервирован", picking: "Собирается",
  picked: "Собран", shipped: "Отгружен", completed: "Завершён", cancelled: "Отменён",
};
const minsAgoISO = (m) => new Date(Date.now() - m * 60000).toISOString();
const daysAgoISO = (d, hour = 12) => { const t = new Date(Date.now() - d * 86400000); t.setHours(hour, 15, 0, 0); return t.toISOString(); };

/* ---------- pure catalog generation (150+ SKUs, category-specific specs) ---------- */
const THREAD_STEP = { "2": "0.4", "2.5": "0.45", "3": "0.5", "3.5": "0.6", "4": "0.7", "5": "0.8", "6": "1.0", "8": "1.25", "10": "1.5", "12": "1.75", "14": "2.0", "16": "2.0", "18": "2.5", "20": "2.5" };
export function genProducts() {
  const out = [];
  let seq = 0, rndState = 987654321;
  const rnd = () => { rndState = (rndState * 1103515245 + 12345) % 2147483648; return rndState / 2147483648; };
  const ri = (a, b) => Math.round(a + rnd() * (b - a));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const loc = (s) => `СБ-1 · Стеллаж ${"ABCD"[s % 4]} · полка ${String(1 + (s % 8)).padStart(2, "0")} · ячейка ${String(1 + (s % 16)).padStart(2, "0")}`;
  function add(p) {
    seq++;
    const purchase = Math.max(1, Math.round(p.purchase));
    const wholesale = Math.round(purchase * 1.42);
    const retail = Math.round(wholesale * 1.26);
    let stock = p.stock;
    if (seq % 11 === 0) stock = Math.max(1, Math.round(p.minStock * 0.35)); // low-stock positions for purchaser demo
    out.push({
      seq, sku: p.sku + "-" + (1000 + seq), barcode: String(4600000000000 + seq * 104729),
      name: p.name, category: p.category, subcategory: p.subcategory || "", brand: p.brand || pick(["МетизПро", "КрепТрейд", "TechKrep", "Зубр"]),
      material: p.material || "Сталь", coating: p.coating || "Цинк",
      diameter: p.diameter != null ? Number(p.diameter) : null, length: p.length != null ? Number(p.length) : null,
      threadStep: p.threadStep || "", threadType: p.threadType || "", strength: p.strength || "", standard: p.standard || "",
      unit: p.unit || "шт", weight: p.weight || 0, packQty: p.packQty || 1,
      purchasePrice: purchase, wholesalePrice: wholesale, retailPrice: retail,
      minStock: p.minStock, stock, location: p.location || loc(seq), specs: p.specs || {},
    });
  }
  const coatings = ["Цинк", "Цинк", "Без покрытия", "Горячий цинк", "Жёлтый цинк"];
  // Bolts (24)
  const boltStd = [["DIN 933", "Полная резьба"], ["DIN 931", "Неполная резьба"], ["ISO 4017", "Полная резьба"], ["ГОСТ 7798-70", "Неполная резьба"]];
  const boltDia = [10, 8, 10, 12, 16, 20, 5, 8, 12, 6, 14, 10];
  const boltLen = [50, 40, 60, 80, 30, 100, 25, 45, 70, 60];
  for (let i = 0; i < 30; i++) {
    const d = boltDia[i % 10], l = boltLen[(i * 3) % 10], [std, tt] = boltStd[i % 4];
    const coat = coatings[i % coatings.length], strength = ["8.8", "10.9", "5.8"][i % 3];
    add({
      sku: "БЛТ", category: "Болты", subcategory: "Шестигранные", name: `Болт ${std} М${d}×${l}`, standard: std,
      diameter: d, length: l, threadStep: THREAD_STEP[String(d)] || "1.25", threadType: tt, strength, coating: coat,
      material: "Сталь", purchase: d * l * 0.028 + d * 1.2, minStock: 150, stock: ri(300, 3200), packQty: pick([25, 50, 100, 200]),
      weight: Math.round(Math.pow(d / 10, 2) * (l / 50) * 60) / 1000,
      specs: { "Диаметр": "М" + d, "Длина, мм": l, "Шаг резьбы": THREAD_STEP[String(d)] || "1.25", "Тип резьбы": tt, "Класс прочности": strength, "Покрытие": coat, "Головка": "Шестигранная", "Стандарт": std },
    });
  }
  // Nuts (18)
  const nutDia = [10, 6, 8, 10, 12, 16, 20, 5, 14, 18];
  const nutTypes = [["DIN 934", "Шестигранная"], ["DIN 985", "Самоконтрящаяся"], ["DIN 935", "Корончатая"], ["DIN 1587", "Колпачковая"]];
  for (let i = 0; i < 24; i++) {
    const d = nutDia[i % 10], [std, tt] = nutTypes[i % 4];
    const coat = coatings[(i + 2) % coatings.length];
    add({
      sku: "ГЙК", category: "Гайки", subcategory: tt, name: `Гайка ${std} М${d} ${tt === "Шестигранная" ? "" : tt}`.trim(), standard: std,
      diameter: d, threadStep: THREAD_STEP[String(d)] || "1.25", threadType: tt, strength: ["8.0", "10.0", "6.0"][i % 3], coating: coat,
      purchase: d * 1.7 + 2, minStock: 200, stock: ri(400, 4000), packQty: pick([50, 100, 200]),
      weight: Math.round(Math.pow(d / 10, 2) * 18) / 1000,
      specs: { "Диаметр": "М" + d, "Шаг резьбы": THREAD_STEP[String(d)] || "1.25", "Тип гайки": tt, "Класс прочности": ["8.0", "10.0", "6.0"][i % 3], "Покрытие": coat, "Стандарт": std },
    });
  }
  // Washers (12)
  const washDia = [10, 6, 8, 10, 12, 16, 20, 8];
  const washTypes = [["DIN 125", "Плоская"], ["DIN 127", "Гроверная (пружинная)"], ["DIN 9021", "Увеличенная"]];
  for (let i = 0; i < 18; i++) {
    const d = washDia[i % washDia.length], [std, tt] = washTypes[i % 3];
    const outer = Math.round(d * (tt.includes("Увеличенная") ? 2.2 : 1.9));
    const thick = Math.max(1, Math.round(d * 0.16 * 10) / 10);
    add({
      sku: "ШЙБ", category: "Шайбы", subcategory: tt, name: `Шайба ${std} М${d} ${tt.split(" ")[0].toLowerCase()}`, standard: std,
      diameter: d, coating: coatings[i % coatings.length], purchase: d * 0.55 + 1, minStock: 300, stock: ri(600, 6000), packQty: pick([100, 200, 500]),
      specs: { "Внутренний Ø, мм": d, "Внешний Ø, мм": outer, "Толщина, мм": thick, "Тип": tt, "Стандарт": std },
    });
  }
  // Screws self-tapping (22)
  const screwDia = [3.5, 4.2, 4.8, 5.5, 6.3, 4.2, 5.5];
  const screwLen = [16, 25, 32, 41, 51, 64, 75, 90, 100, 45];
  const screwKinds = [["Универсальные", "Потайная", "Острый"], ["По дереву", "Потайная", "Острый"], ["По металлу", "Сферическая с прессшайбой", "Сверло"], ["Кровельные", "Шестигранная", "Сверло"]];
  for (let i = 0; i < 30; i++) {
    const d = screwDia[i % 7], l = screwLen[(i * 2) % 10], [kind, head, tip] = screwKinds[i % 4];
    add({
      sku: "СМР", category: "Саморезы", subcategory: kind, name: `Саморез ${d}×${l} ${kind.toLowerCase()}`, diameter: d, length: l,
      material: "Сталь", coating: kind === "Кровельные" ? "Цинк" : coatings[i % 3], purchase: d * l * 0.007 + 1, minStock: 400,
      stock: ri(500, 5000), packQty: pick([100, 200, 500]),
      specs: { "Диаметр, мм": d, "Длина, мм": l, "Головка": head, "Наконечник": tip, "Назначение": kind },
    });
  }
  // Wood screws (10)
  const wsDia = [2.5, 3, 3.5, 4, 5], wsLen = [12, 16, 20, 25, 30, 35, 40, 45, 50, 60, 16, 32, 55, 70];
  for (let i = 0; i < 14; i++) {
    const d = wsDia[i % 5], l = wsLen[i];
    add({
      sku: "ШРП", category: "Шурупы", subcategory: "Универсальные", name: `Шуруп универсальный ${d}×${l}`, diameter: d, length: l,
      coating: "Жёлтый цинк", purchase: d * l * 0.006 + 0.8, minStock: 300, stock: ri(400, 3000), packQty: 200,
      specs: { "Диаметр, мм": d, "Длина, мм": l, "Головка": "Потайная", "Шлиц": pick(["PH", "PZ", "PH2"]) },
    });
  }
  // Nails (10)
  const nailLen = [50, 60, 70, 80, 90, 100, 120, 150, 100, 80, 60, 90, 110, 130];
  const nailDia = [2, 2.5, 3, 3.5, 4, 5, 4, 5, 3.5, 4, 2.5, 4, 4.5, 5];
  for (let i = 0; i < 14; i++) {
    const l = nailLen[i], d = nailDia[i];
    add({
      sku: "ГВД", category: "Гвозди", subcategory: i % 3 === 0 ? "Финишные" : "Строительные", name: `Гвоздь ${i % 3 === 0 ? "финишный" : "строительный"} ${l} мм`, diameter: d, length: l,
      coating: "Без покрытия", purchase: l * 0.012, minStock: 500, stock: ri(800, 6000), packQty: 1000, unit: "шт",
      specs: { "Длина, мм": l, "Диаметр, мм": d, "Тип": i % 3 === 0 ? "Финишный" : "Строительный" },
    });
  }
  // Anchors (12)
  const anchTypes = ["Клиновой анкер", "Анкерный болт", "Забивной анкер", "Рамный анкер", "Химическая анкерная шпилька"];
  const anchDia = [6, 8, 10, 12, 16, 20, 8, 10, 12, 16, 10, 12, 8, 10, 14, 12];
  const anchLen = [40, 60, 80, 100, 120, 150, 65, 95, 110, 140, 130, 160, 75, 90, 120, 100];
  for (let i = 0; i < 16; i++) {
    const d = anchDia[i], l = anchLen[i], tt = anchTypes[i % 5];
    add({
      sku: "АНК", category: "Анкеры", subcategory: tt, name: `${tt} ${d}×${l}`, diameter: d, length: l,
      coating: "Цинк", purchase: d * l * 0.045 + 8, minStock: 40, stock: ri(60, 600), packQty: pick([10, 25, 50]),
      specs: { "Тип анкера": tt, "Диаметр, мм": d, "Длина, мм": l, "Покрытие": "Цинк", "Основание": pick(["Бетон", "Кирпич", "Бетон / камень"]) },
    });
  }
  // Dowels (8)
  const dowTypes = ["Распорный дюбель", "Универсальный дюбель", "Дюбель для газобетона"];
  const dowDia = [6, 8, 10, 12, 6, 8, 10, 12, 6, 8, 10, 12], dowLen = [30, 40, 50, 60, 35, 50, 70, 80, 45, 60, 40, 70];
  for (let i = 0; i < 12; i++) {
    const d = dowDia[i], l = dowLen[i];
    add({
      sku: "ДЮБ", category: "Дюбели", subcategory: dowTypes[i % 3], name: `${dowTypes[i % 3]} ${d}×${l}`, diameter: d, length: l,
      material: "Полипропилен", coating: "—", purchase: d * l * 0.012 + 1, minStock: 150, stock: ri(200, 2000), packQty: pick([50, 100]),
      specs: { "Тип дюбеля": dowTypes[i % 3], "Диаметр, мм": d, "Длина, мм": l, "Материал": "Полипропилен" },
    });
  }
  // Threaded studs/rods (8)
  const studDia = [6, 8, 10, 12, 16, 20, 8, 12, 6, 10, 14, 18];
  for (let i = 0; i < 12; i++) {
    const d = studDia[i];
    add({
      sku: "ШПЛ", category: "Шпильки и стержни", subcategory: "Резьбовая шпилька", name: i % 2 ? `Шпилька резьбовая М${d}×1000` : `Стержень резьбовой М${d}×1000`, diameter: d, length: 1000,
      threadStep: THREAD_STEP[String(d)] || "1.25", threadType: "Полная", coating: coatings[i % coatings.length],
      purchase: d * 9, minStock: 12, stock: ri(20, 160), packQty: 10,
      specs: { "Диаметр": "М" + d, "Длина, мм": 1000, "Шаг резьбы": THREAD_STEP[String(d)] || "1.25", "Тип резьбы": "Полная" },
    });
  }
  // Rivets (6)
  const rivDia = [3.2, 4, 4.8], rivLen = [8, 12, 16, 20, 10, 25, 14, 18];
  for (let i = 0; i < 8; i++) {
    const d = rivDia[i % 3], l = rivLen[i];
    add({
      sku: "ЗКЛ", category: "Заклёпки", subcategory: "Вытяжные", name: `Заклёпка вытяжная ${d}×${l} алюминий/сталь`, diameter: d, length: l,
      material: "Алюминий / сталь", coating: "—", purchase: d * l * 0.02 + 0.6, minStock: 500, stock: ri(800, 5000), packQty: 500,
      specs: { "Диаметр, мм": d, "Длина, мм": l, "Тип": "Вытяжная", "Материал": "Алюминий / сталь" },
    });
  }
  // Rigging (6) — fixed list
  const rigging = [
    ["Рым-болт М10", "М10", 420, 15, { "Диаметр резьбы": "М10", "Грузоподъёмность": "150 кг" }],
    ["Рым-гайка М12", "М12", 510, 12, { "Диаметр резьбы": "М12", "Грузоподъёмность": "200 кг" }],
    ["Карабин пожарный 100 мм", "100 мм", 340, 25, { "Длина": "100 мм", "Грузоподъёмность": "300 кг" }],
    ["Талреп М12 вилка-вилка", "М12", 980, 8, { "Диаметр резьбы": "М12", "Тип": "Вилка / вилка" }],
    ["Скоба такелажная 3/8\"", "3/8\"", 760, 10, { "Размер": "3/8\"", "Грузоподъёмность": "1000 кг" }],
    ["Крюк с защёлкой 500 кг", "500 кг", 890, 9, { "Грузоподъёмность": "500 кг", "Тип": "С предохранительной защёлкой" }],
    ["Рым-болт М8", "М8", 310, 20, { "Диаметр резьбы": "М8", "Грузоподъёмность": "100 кг" }],
    ["Карабин стальной 80 мм", "80 мм", 260, 30, { "Длина": "80 мм", "Грузоподъёмность": "200 кг" }],
    ["Цепь грузовая 6×18 мм, бухта 10 м", "6 мм", 5400, 3, { "Калибр": "6 мм", "Длина бухты": "10 м" }],
    ["Блок монтажный с крюком 1 т", "1 т", 1850, 5, { "Грузоподъёмность": "1000 кг", "Тип": "Однороликовый с крюком" }],
  ];
  for (const [name, sz, price, minStock, specs] of rigging) {
    add({ sku: "ТКЛ", category: "Такелаж", subcategory: "Такелажные изделия", name, purchase: price, minStock, stock: ri(30, 220), specs, coating: "Цинк" });
  }
  // Construction fittings (12) — fixed list
  const fittings = [
    ["Петля накладная 50 мм", 140, { "Размер": "50 мм", "Тип": "Накладная" }],
    ["Ручка-скоба 96 мм", 210, { "Межцентровое расстояние": "96 мм" }],
    ["Замок врезной цилиндровый", 1150, { "Тип": "Врезной" }],
    ["Ограничитель дверной напольный", 260, { "Тип": "Напольный" }],
    ["Кронштейн складной 200 мм", 430, { "Длина": "200 мм" }],
    ["Уголок перфорированный 40×40 мм", 95, { "Размер": "40×40 мм" }],
    ["Доводчик дверной 45 кг", 1680, { "Макс. вес двери": "45 кг" }],
    ["Колёсико мебельное 50 мм", 120, { "Диаметр": "50 мм" }],
    ["Защёлка магнитная для мебели", 180, { "Тип": "Магнитная" }],
    ["Кронштейн усиленный 300×200 мм", 520, { "Размер": "300×200 мм", "Тип": "Усиленный" }],
    ["Петля карточная 75 мм", 95, { "Размер": "75 мм", "Тип": "Карточная" }],
    ["Ручка кнопка 30 мм, металл", 150, { "Диаметр": "30 мм", "Материал": "Металл" }],
  ];
  for (const [name, price, specs] of fittings) {
    add({ sku: "ФУРН", category: "Строительная фурнитура", subcategory: "Фурнитура", name, purchase: price, minStock: 10, stock: ri(15, 180), specs, material: "Сталь", coating: "Цинк" });
  }
  // Perforated fasteners (16)
  const perf = [
    ["Уголок перфорированный 40×40×35 мм", 95, { "Стороны": "40×40 мм", "Длина": "35 мм", "Толщина": "2.0 мм" }],
    ["Уголок перфорированный 30×30×30 мм", 65, { "Стороны": "30×30 мм", "Длина": "30 мм", "Толщина": "1.5 мм" }],
    ["Уголок перфорированный усиленный 50×50×35 мм", 140, { "Стороны": "50×50 мм", "Длина": "35 мм", "Толщина": "2.5 мм" }],
    ["Пластина соединительная 60×35×2 мм", 70, { "Размер": "60×35 мм", "Толщина": "2.0 мм" }],
    ["Пластина соединительная 80×40×2 мм", 95, { "Размер": "80×40 мм", "Толщина": "2.0 мм" }],
    ["Пластина соединительная 100×35×2 мм", 110, { "Размер": "100×35 мм", "Толщина": "2.0 мм" }],
    ["Пластина перфорированная 140×45×2 мм", 150, { "Размер": "140×45 мм", "Толщина": "2.0 мм" }],
    ["Подвес прямой 125×27 мм", 60, { "Длина": "125 мм", "Ширина": "27 мм" }],
    ["Подвес прямой 200×27 мм", 85, { "Длина": "200 мм", "Ширина": "27 мм" }],
    ["Лента монтажная перфорированная 12×0.7 мм, бухта 10 м", 420, { "Ширина": "12 мм", "Толщина": "0.7 мм", "Длина": "10 м" }],
    ["Лента монтажная перфорированная 20×0.7 мм, бухта 10 м", 560, { "Ширина": "20 мм", "Толщина": "0.7 мм", "Длина": "10 м" }],
    ["Опора бруса раскрытая 50×85 мм", 210, { "Размер": "50×85 мм", "Тип": "Раскрытая" }],
    ["Опора бруса замкнутая 70×110 мм", 260, { "Размер": "70×110 мм", "Тип": "Замкнутая" }],
    ["Держатель балки тавровый 100×100 мм", 240, { "Размер": "100×100 мм" }],
    ["Крепеж для вагонки (кляймер) №5, упаковка 100 шт", 190, { "Номер": "5", "В упаковке": "100 шт" }],
    ["Пластина поворотная 55×35 мм", 80, { "Размер": "55×35 мм", "Тип": "Поворотная" }],
  ];
  for (const [name, price, specs] of perf) {
    add({ sku: "ПРФ", category: "Перфорированный крепёж", subcategory: "Перфорированные изделия", name, purchase: price, minStock: 40, stock: ri(80, 900), specs, coating: "Цинк" });
  }
  // Drills (20)
  const drillSizesMetal = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12];
  for (const dmm of drillSizesMetal) {
    add({ sku: "СВР", category: "Сверла", subcategory: "По металлу HSS", name: `Сверло по металлу Ø${dmm} мм HSS`, diameter: dmm, material: "HSS", coating: "—", purchase: 60 + dmm * 32, minStock: 12, stock: ri(20, 200), specs: { "Диаметр, мм": dmm, "Материал": "HSS", "Тип хвостовика": "Цилиндрический" } });
  }
  for (const dmm of [4, 5, 6, 8, 10, 12]) {
    add({ sku: "СВРБ", category: "Сверла", subcategory: "По бетону", name: `Сверло по бетону Ø${dmm} мм`, diameter: dmm, material: "Сталь с побед. напайкой", coating: "—", purchase: 90 + dmm * 28, minStock: 12, stock: ri(15, 160), specs: { "Диаметр, мм": dmm, "Назначение": "Бетон, кирпич", "Хвостовик": "Цилиндрический" } });
  }
  for (const dmm of [4, 6, 8, 10]) {
    add({ sku: "СВРД", category: "Сверла", subcategory: "По дереву", name: `Сверло по дереву Ø${dmm} мм`, diameter: dmm, material: "Сталь", coating: "—", purchase: 70 + dmm * 22, minStock: 12, stock: ri(15, 140), specs: { "Диаметр, мм": dmm, "Назначение": "Дерево" } });
  }
  add({ sku: "СВРН", category: "Сверла", subcategory: "Наборы", name: "Набор свёрл по металлу HSS, 13 шт", purchase: 1450, minStock: 4, stock: ri(6, 40), specs: { "Комплектация": "2–8 мм, 13 шт", "Материал": "HSS" }, material: "HSS", coating: "—" });
  add({ sku: "СВРН", category: "Сверла", subcategory: "Наборы", name: "Набор буров SDS-plus по бетону, 5 шт", purchase: 1690, minStock: 4, stock: ri(5, 35), specs: { "Комплектация": "6×160, 8×210, 10×260 и др.", "Хвостовик": "SDS-plus" }, material: "Сталь", coating: "—" });
  // Bits (14)
  const bitSets = [["PH1", 25], ["PH1", 50], ["PH2", 25], ["PH2", 50], ["PH3", 50], ["PZ1", 25], ["PZ2", 25], ["PZ2", 50], ["PZ3", 50], ["SL5", 25], ["SL6", 50], ["PH2 точечные", 50]];
  for (const [bt, bl] of bitSets) {
    add({ sku: "БИТ", category: "Биты", subcategory: "Биты для шуруповёрта", name: `Биты ${bt} ${bl} мм, упаковка 10 шт`, material: "S2", coating: "—", purchase: 190 + bl * 1.5, minStock: 15, stock: ri(30, 300), specs: { "Тип бит": bt, "Длина": bl + " мм", "Упаковка": "10 шт" } });
  }
  add({ sku: "БИТ", category: "Биты", subcategory: "Наборы", name: "Набор бит торсионных PH2/PZ2, 25 шт", purchase: 890, minStock: 6, stock: ri(10, 80), specs: { "Комплектация": "25 шт", "Тип": "Торсионные" }, material: "S2", coating: "—" });
  add({ sku: "БИТ", category: "Биты", subcategory: "Наборы", name: "Набор бит и головок 1/4, 57 предметов", purchase: 2100, minStock: 3, stock: ri(4, 30), specs: { "Комплектация": "57 предметов", "Привод": "1/4 дюйма" }, material: "Cr-V", coating: "—" });
  // Cutting discs (14)
  const discs = [
    ["Диск отрезной по металлу 115×1.0 мм", 55, { "Диаметр диска": "115 мм", "Толщина": "1.0 мм", "Назначение": "Металл" }],
    ["Диск отрезной по металлу 125×1.0 мм", 65, { "Диаметр диска": "125 мм", "Толщина": "1.0 мм", "Назначение": "Металл" }],
    ["Диск отрезной по металлу 125×1.6 мм", 70, { "Диаметр диска": "125 мм", "Толщина": "1.6 мм", "Назначение": "Металл" }],
    ["Диск отрезной по металлу 150×1.6 мм", 95, { "Диаметр диска": "150 мм", "Толщина": "1.6 мм", "Назначение": "Металл" }],
    ["Диск отрезной по металлу 180×1.6 мм", 130, { "Диаметр диска": "180 мм", "Толщина": "1.6 мм", "Назначение": "Металл" }],
    ["Диск отрезной по металлу 230×2.0 мм", 180, { "Диаметр диска": "230 мм", "Толщина": "2.0 мм", "Назначение": "Металл" }],
    ["Диск отрезной по камню 115×1.0 мм", 60, { "Диаметр диска": "115 мм", "Толщина": "1.0 мм", "Назначение": "Камень" }],
    ["Диск отрезной по камню 125×1.6 мм", 75, { "Диаметр диска": "125 мм", "Толщина": "1.6 мм", "Назначение": "Камень" }],
    ["Диск отрезной по камню 180×1.6 мм", 135, { "Диаметр диска": "180 мм", "Толщина": "1.6 мм", "Назначение": "Камень" }],
    ["Диск отрезной по камню 230×2.0 мм", 190, { "Диаметр диска": "230 мм", "Толщина": "2.0 мм", "Назначение": "Камень" }],
    ["Диск пильный по дереву 190×24T×30 мм", 620, { "Диаметр диска": "190 мм", "Зубья": "24T", "Посадка": "30 мм" }],
    ["Диск пильный по дереву 210×24T×30 мм", 710, { "Диаметр диска": "210 мм", "Зубья": "24T", "Посадка": "30 мм" }],
    ["Диск алмазный отрезной 125 мм универсальный", 690, { "Диаметр диска": "125 мм", "Тип": "Алмазный сегментный" }],
    ["Диск алмазный отрезной 230 мм универсальный", 1240, { "Диаметр диска": "230 мм", "Тип": "Алмазный сегментный" }],
  ];
  for (const [name, price, specs] of discs) {
    add({ sku: "ДСК", category: "Диски", subcategory: "Отрезные и пильные", name, purchase: price, minStock: 20, stock: ri(40, 600), specs, material: "Абразив / сталь", coating: "—" });
  }
  // Abrasives (12)
  const abrasives = [
    ["Круг лепестковый КЛТ 125 мм, зерно 40", 240],
    ["Круг лепестковый КЛТ 125 мм, зерно 60", 240],
    ["Круг лепестковый КЛТ 125 мм, зерно 80", 240],
    ["Шлифовальный лист Р80, 230×280 мм", 45],
    ["Шлифовальный лист Р120, 230×280 мм", 45],
    ["Шлифовальный лист Р180, 230×280 мм", 45],
    ["Губка абразивная двусторонняя Р120", 95],
    ["Губка абразивная двусторонняя Р180", 95],
    ["Брусок алмазный правки кругов 100×60 мм", 520],
    ["Круг фибровый Р60, 125 мм", 110],
    ["Круг фибровый Р80, 125 мм", 110],
    ["Круг фибровый Р100, 125 мм", 110],
  ];
  for (const [name, price] of abrasives) {
    add({ sku: "АБР", category: "Абразивы", subcategory: "Шлифовальные материалы", name, purchase: price, minStock: 25, stock: ri(50, 500), specs: { "Назначение": "Шлифование и зачистка" }, material: "Абразив", coating: "—" });
  }
  // Hand tools (18)
  const handTools = [
    ["Молоток слесарный 500 г", 620, { "Масса": "500 г", "Рукоятка": "Дерево" }],
    ["Молоток слесарный 800 г", 740, { "Масса": "800 г", "Рукоятка": "Фибергласс" }],
    ["Киянка резиновая 680 г", 480, { "Масса": "680 г", "Материал головки": "Резина" }],
    ["Плоскогубцы комбинированные 160 мм", 460, { "Длина": "160 мм" }],
    ["Плоскогубцы комбинированные 180 мм", 540, { "Длина": "180 мм" }],
    ["Длинногубцы прямые 160 мм", 520, { "Длина": "160 мм", "Тип губок": "Прямые" }],
    ["Бокорезы 160 мм", 560, { "Длина": "160 мм" }],
    ["Ключ гаечный рожковый 10 мм", 240, { "Размер": "10 мм" }],
    ["Ключ гаечный рожковый 13 мм", 280, { "Размер": "13 мм" }],
    ["Ключ гаечный рожковый 17 мм", 330, { "Размер": "17 мм" }],
    ["Ключ комбинированный 14 мм", 310, { "Размер": "14 мм", "Тип": "Комбинированный" }],
    ["Набор рожковых ключей 8 шт (8–19 мм)", 1650, { "Комплектация": "8 ключей", "Диапазон": "8–19 мм" }],
    ["Отвёртка PH2 100 мм", 290, { "Тип": "PH2", "Длина стержня": "100 мм" }],
    ["Нож строительный сегментный 18 мм", 350, { "Ширина лезвия": "18 мм" }],
    ["Уровень строительный 400 мм", 580, { "Длина": "400 мм", "Глазков": 2 }],
    ["Уровень строительный 800 мм", 840, { "Длина": "800 мм", "Глазков": 3 }],
    ["Рулетка измерительная 3 м", 320, { "Длина ленты": "3 м", "Ширина": "16 мм" }],
    ["Рулетка измерительная 5 м", 450, { "Длина ленты": "5 м", "Ширина": "19 мм" }],
  ];
  for (const [name, price, specs] of handTools) {
    add({ sku: "ИНСТ", category: "Ручной инструмент", subcategory: "Ручной инструмент", name, purchase: price, minStock: 4, stock: ri(8, 90), specs, material: "Cr-V / сталь", coating: "—" });
  }
  // Power tools (12)
  const powerTools = [
    ["Шуруповёрт аккумуляторный 12 В", 5200, { "Напряжение": "12 В", "Крутящий момент": "35 Нм" }],
    ["Шуруповёрт аккумуляторный 18 В", 7900, { "Напряжение": "18 В", "Крутящий момент": "60 Нм" }],
    ["Перфоратор SDS-plus 800 Вт", 9400, { "Мощность": "800 Вт", "Энергия удара": "3.0 Дж", "Патрон": "SDS-plus" }],
    ["Угловая шлифмашина 125 мм, 1100 Вт", 5600, { "Диаметр диска": "125 мм", "Мощность": "1100 Вт" }],
    ["Дрель ударная 650 Вт", 3800, { "Мощность": "650 Вт", "Режим": "Ударный" }],
    ["Лобзик электрический 500 Вт", 4400, { "Мощность": "500 Вт" }],
    ["Пила циркулярная 165 мм, 1400 Вт", 8200, { "Диаметр диска": "165 мм", "Мощность": "1400 Вт" }],
    ["Реноватор (МНОГОФУНК.) 350 Вт", 6100, { "Мощность": "350 Вт" }],
    ["Гайковёрт ударный аккумуляторный 18 В", 11500, { "Напряжение": "18 В", "Момент": "300 Нм" }],
    ["Шлифмашина эксцентриковая 125 мм", 4900, { "Диаметр подошвы": "125 мм" }],
    ["Фен строительный 1800 Вт", 2900, { "Мощность": "1800 Вт", "Температура": "50–550 °C" }],
    ["Набор электроинструмента 3 в 1 (18 В)", 16800, { "Комплектация": "Шуруповёрт, УШМ, фонарь" }],
  ];
  for (const [name, price, specs] of powerTools) {
    add({ sku: "ЭЛТ", category: "Электроинструмент", subcategory: "Электроинструмент", name, purchase: price, minStock: 2, stock: ri(3, 36), specs, material: "—", coating: "—", unit: "шт" });
  }
  // Consumables (16)
  const consumables = [
    ["Бур SDS-plus 6×160 мм", 240, { "Диаметр": "6 мм", "Длина": "160 мм", "Хвостовик": "SDS-plus" }],
    ["Бур SDS-plus 8×210 мм", 310, { "Диаметр": "8 мм", "Длина": "210 мм", "Хвостовик": "SDS-plus" }],
    ["Бур SDS-plus 10×260 мм", 390, { "Диаметр": "10 мм", "Длина": "260 мм", "Хвостовик": "SDS-plus" }],
    ["Коронка биметаллическая 22 мм", 540, { "Диаметр": "22 мм", "Тип": "Биметаллическая" }],
    ["Коронка биметаллическая 35 мм", 640, { "Диаметр": "35 мм", "Тип": "Биметаллическая" }],
    ["Пилки для лобзика по дереву, упаковка 5 шт", 260, { "Назначение": "Дерево", "В упаковке": "5 шт" }],
    ["Пилки для лобзика по металлу, упаковка 5 шт", 280, { "Назначение": "Металл", "В упаковке": "5 шт" }],
    ["Фреза по металлу Ø6 мм хвостовик 6 мм", 420, { "Диаметр": "6 мм" }],
    ["Фреза по металлу Ø12 мм хвостовик 6 мм", 520, { "Диаметр": "12 мм" }],
    ["Круг зачистной обдирочный 125×6 мм", 190, { "Диаметр": "125 мм", "Толщина": "6 мм" }],
    ["Сверло по стеклу и керамике Ø6 мм", 230, { "Диаметр": "6 мм", "Назначение": "Стекло, керамика" }],
    ["Зенковка коническая 90° Ø12 мм", 480, { "Тип": "Коническая 90°", "Диаметр": "12 мм" }],
    ["Метчик машинный М6×1.0", 350, { "Резьба": "М6×1.0" }],
    ["Метчик машинный М8×1.25", 390, { "Резьба": "М8×1.25" }],
    ["Метчик машинный М10×1.5", 440, { "Резьба": "М10×1.5" }],
    ["Плашка резьбонарезная М8×1.25", 410, { "Резьба": "М8×1.25" }],
  ];
  for (const [name, price, specs] of consumables) {
    add({ sku: "РСХ", category: "Расходные материалы", subcategory: "Расходка для инструмента", name, purchase: price, minStock: 8, stock: ri(15, 220), specs, material: "Сталь / HSS", coating: "—" });
  }
  return out;

}

export function priceForCustomer(product, customer) {
  const base = customer && customer.price_type === "retail" ? Number(product.retail_price ?? product.retailPrice) : Number(product.wholesale_price ?? product.wholesalePrice);
  const disc = customer ? Number(customer.discount_pct || 0) : 0;
  return Math.max(1, Math.round(base * (1 - disc / 100)));
}

/* ---------- schema ---------- */
let schemaPromise = null;
export function ensureFastenerSchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS fst_businesses (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'FASTENER PRO', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_staff (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        role TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#EA580C',
        customer_id BIGINT, station TEXT NOT NULL DEFAULT '')`;
      await sql`CREATE TABLE IF NOT EXISTS fst_customers (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, contact_person TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL DEFAULT 'wholesale', price_type TEXT NOT NULL DEFAULT 'wholesale',
        discount_pct NUMERIC NOT NULL DEFAULT 0, credit_limit NUMERIC NOT NULL DEFAULT 0, debt NUMERIC NOT NULL DEFAULT 0,
        payment_terms TEXT NOT NULL DEFAULT 'По оплате', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`DO $$ BEGIN ALTER TABLE fst_staff ADD CONSTRAINT fst_staff_customer_fk FOREIGN KEY (customer_id) REFERENCES fst_customers(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object THEN NULL; END $$`; // idempotent on every cold start
      await sql`CREATE TABLE IF NOT EXISTS fst_suppliers (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, contact_person TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
        delivery_days INT NOT NULL DEFAULT 3)`;
      await sql`CREATE TABLE IF NOT EXISTS fst_products (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        sku TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '', subcategory TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '',
        material TEXT NOT NULL DEFAULT '', coating TEXT NOT NULL DEFAULT '',
        diameter NUMERIC, length NUMERIC, thread_step TEXT NOT NULL DEFAULT '', thread_type TEXT NOT NULL DEFAULT '',
        strength_class TEXT NOT NULL DEFAULT '', standard TEXT NOT NULL DEFAULT '',
        unit TEXT NOT NULL DEFAULT 'шт', weight_kg NUMERIC NOT NULL DEFAULT 0, pack_qty INT NOT NULL DEFAULT 1,
        purchase_price NUMERIC NOT NULL DEFAULT 0, retail_price NUMERIC NOT NULL DEFAULT 0, wholesale_price NUMERIC NOT NULL DEFAULT 0,
        min_stock NUMERIC NOT NULL DEFAULT 0, stock NUMERIC NOT NULL DEFAULT 0, reserved NUMERIC NOT NULL DEFAULT 0,
        location TEXT NOT NULL DEFAULT '', supplier_id BIGINT REFERENCES fst_suppliers(id) ON DELETE SET NULL,
        specs TEXT NOT NULL DEFAULT '{}', active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (business_id, sku))`;
      await sql`CREATE TABLE IF NOT EXISTS fst_orders (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        number TEXT NOT NULL, customer_id BIGINT REFERENCES fst_customers(id) ON DELETE SET NULL,
        manager_id BIGINT REFERENCES fst_staff(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'new', payment_status TEXT NOT NULL DEFAULT 'unpaid',
        source TEXT NOT NULL DEFAULT 'sales', reserved_flag BOOLEAN NOT NULL DEFAULT false,
        discount_pct NUMERIC NOT NULL DEFAULT 0, total INT NOT NULL DEFAULT 0,
        comment TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ)`;
      await sql`CREATE TABLE IF NOT EXISTS fst_order_items (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES fst_orders(id) ON DELETE CASCADE,
        product_id BIGINT REFERENCES fst_products(id) ON DELETE SET NULL,
        name TEXT NOT NULL, sku TEXT NOT NULL DEFAULT '', price NUMERIC NOT NULL DEFAULT 0, cost_price NUMERIC NOT NULL DEFAULT 0,
        qty NUMERIC NOT NULL DEFAULT 1, picked_qty NUMERIC NOT NULL DEFAULT 0, returned_qty NUMERIC NOT NULL DEFAULT 0,
        location TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_order_events (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES fst_orders(id) ON DELETE CASCADE,
        text TEXT NOT NULL DEFAULT '', actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_payments (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        order_id BIGINT REFERENCES fst_orders(id) ON DELETE SET NULL, customer_id BIGINT REFERENCES fst_customers(id) ON DELETE SET NULL,
        amount NUMERIC NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'card', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_movements (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        product_id BIGINT NOT NULL REFERENCES fst_products(id) ON DELETE CASCADE,
        type TEXT NOT NULL, qty NUMERIC NOT NULL DEFAULT 0, reserved_delta NUMERIC NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_notifications (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        staff_id BIGINT REFERENCES fst_staff(id) ON DELETE CASCADE, customer_id BIGINT REFERENCES fst_customers(id) ON DELETE CASCADE,
        type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', is_read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_chat (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        channel TEXT NOT NULL DEFAULT 'general', author_staff_id BIGINT REFERENCES fst_staff(id) ON DELETE SET NULL,
        author_name TEXT NOT NULL DEFAULT '', author_role TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_announcements (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        author_name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_purchase_orders (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        supplier_id BIGINT REFERENCES fst_suppliers(id) ON DELETE SET NULL, number TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft', total INT NOT NULL DEFAULT 0,
        created_by BIGINT REFERENCES fst_staff(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS fst_purchase_items (
        id BIGSERIAL PRIMARY KEY, purchase_order_id BIGINT NOT NULL REFERENCES fst_purchase_orders(id) ON DELETE CASCADE,
        product_id BIGINT NOT NULL REFERENCES fst_products(id) ON DELETE CASCADE,
        qty NUMERIC NOT NULL DEFAULT 0, price NUMERIC NOT NULL DEFAULT 0)`;
      await sql`CREATE TABLE IF NOT EXISTS fst_activity (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES fst_businesses(id) ON DELETE CASCADE,
        actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS idx_fst_products_cat ON fst_products(business_id, category)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_fst_orders_status ON fst_orders(business_id, status)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_fst_movements_prod ON fst_movements(product_id, created_at DESC)`;
    })().catch((e) => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

/* ---------- helpers ---------- */
export async function getStaffForRoleF(sql, businessId, role) {
  const [row] = await sql`SELECT * FROM fst_staff WHERE business_id = ${businessId} AND role = ${role} ORDER BY id LIMIT 1`;
  return row || null;
}
export async function addActivityF(sql, businessId, staffRow, text) {
  await sql`INSERT INTO fst_activity (business_id, actor_name, actor_role, text) VALUES (${businessId}, ${staffRow ? staffRow.name : ""}, ${staffRow ? FST_ROLE_LABELS[staffRow.role] || staffRow.role : ""}, ${text})`;
}
export async function notifyStaffF(sql, businessId, staffId, type, title, body) {
  if (!staffId) return;
  await sql`INSERT INTO fst_notifications (business_id, staff_id, type, title, body) VALUES (${businessId}, ${staffId}, ${type}, ${title}, ${body})`;
  try {
    const [b] = await sql`SELECT w.owner_user_id FROM fst_businesses b JOIN workspaces w ON w.id = b.workspace_id WHERE b.id = ${businessId}`;
    if (b) await sendPushToUser(sql, b.owner_user_id, title, body);
  } catch { /* best effort */ }
}
export async function notifyCustomerF(sql, businessId, customerId, type, title, body) {
  if (!customerId) return;
  await sql`INSERT INTO fst_notifications (business_id, customer_id, type, title, body) VALUES (${businessId}, ${customerId}, ${type}, ${title}, ${body})`;
}
export async function addOrderEvent(sql, orderId, staffRow, text) {
  await sql`INSERT INTO fst_order_events (order_id, text, actor_name, actor_role) VALUES (${orderId}, ${text}, ${staffRow ? staffRow.name : ""}, ${staffRow ? FST_ROLE_LABELS[staffRow.role] || staffRow.role : ""})`;
}

/* ---------- seed ---------- */
export async function seedFastener(sql, workspaceId) {
  const [biz] = await sql`INSERT INTO fst_businesses (workspace_id, name) VALUES (${workspaceId}, ${"FASTENER PRO"}) RETURNING id`;
  const bid = biz.id;
  const supplierDefs = [
    ["КрепТрейд", "Ольга Санина", "+7 495 120-45-67", "sales@kreptrade.ru", 2],
    ["МетизПро", "Игорь Власов", "+7 812 340-98-11", "zakaz@metizpro.ru", 4],
    ["СтройСнаб", "Марина Ким", "+7 383 200-77-45", "info@stroysnab.ru", 5],
    ["УралКрепёж", "Павел Дёмин", "+7 343 300-12-90", "uralkrep@post.ru", 6],
    ["Торговый Дом «Метиз»", "Наталья Ермолаева", "+7 495 540-20-30", "td@metiztd.ru", 3],
    ["А-профиль", "Виктор Штерн", "+7 812 670-44-12", "zakaz@aprofil.ru", 4],
    ["ВостокКреп", "Айрат Галеев", "+7 843 210-65-09", "info@vostokkrep.ru", 7],
    ["Динамика Снаб", "Жанна Ковалёва", "+7 383 200-88-14", "sale@dinamika-snab.ru", 5],
    ["ПроФаст", "Денис Лукьянов", "+7 861 240-77-31", "zakaz@profast.ru", 4],
    ["СеверМетиз", "Анна Ковалёва", "+7 921 555-30-08", "info@severmetiz.ru", 6],
  ];
  const supplierRows = await Promise.all(supplierDefs.map(async ([name, contact, phone, email, days]) => {
    const [row] = await sql`INSERT INTO fst_suppliers (business_id, name, contact_person, phone, email, delivery_days) VALUES (${bid}, ${name}, ${contact}, ${phone}, ${email}, ${days}) RETURNING id`;
    return row;
  }));
  const supplierIds = supplierRows.map((r) => r.id);
  const customerDefs = [
    ["СтройМонтаж ООО", "Сергей Петров", "+7 916 555-01-20", "zakupki@stroymontazh.ru", "contractor", "wholesale", 7, 500000, 0, "Отсрочка 14 дней"],
    ["ПромСтрой ЗАО", "Елена Волкова", "+7 903 777-14-45", "snab@promstroy.ru", "contractor", "wholesale", 5, 800000, 0, "Отсрочка 21 день"],
    ["ИП Гасанов Р. М.", "Рустам Гасанов", "+7 928 300-98-76", "gasanov@mail.ru", "wholesale", "wholesale", 3, 150000, 0, "По оплате"],
    ["Розничный покупатель", "—", "", "", "retail", "retail", 0, 0, 0, "Сразу"],
    ["СеверСтрой", "Артём Лебедев", "+7 921 640-22-10", "artem@severstroy.ru", "contractor", "wholesale", 6, 400000, 0, "Отсрочка 14 дней"],
    ["МебельФабрика «Стиль»", "Юлия Орлова", "+7 999 123-45-68", "mebel@stil.ru", "wholesale", "wholesale", 4, 200000, 0, "По оплате"],
    ["ООО «ДомСтрой»", "Ольга Никитина", "+7 916 320-41-77", "snab@domstroy.ru", "contractor", "wholesale", 6, 350000, 0, "Отсрочка 14 дней"],
    ["ООО «ТехноМонтаж»", "Игорь Захаров", "+7 903 511-09-26", "zakupki@technomontazh.ru", "contractor", "wholesale", 5, 600000, 0, "Отсрочка 21 день"],
    ["ИП Волкова А. С.", "Анна Волкова", "+7 928 114-66-03", "volkova-ip@mail.ru", "wholesale", "wholesale", 2, 80000, 0, "По оплате"],
    ["ООО «РемонтПро»", "Максим Орлов", "+7 999 700-18-92", "info@remontpro.ru", "contractor", "wholesale", 4, 250000, 0, "Отсрочка 7 дней"],
    ["ЗАО «СтройПромКомплект»", "Татьяна Ветрова", "+7 495 980-12-40", "spk@spk.ru", "production", "wholesale", 8, 1200000, 0, "Отсрочка 30 дней"],
    ["ООО «КрепёжПоволжье»", "Сергей Антонов", "+7 846 330-55-71", "zakaz@kreppovolzhye.ru", "wholesale", "wholesale", 3, 300000, 0, "По оплате"],
    ["ИП Сафин Д. Р.", "Дамир Сафин", "+7 917 880-24-51", "safin@mail.ru", "wholesale", "wholesale", 0, 50000, 0, "По оплате"],
    ["ООО «Фасад-Эксперт»", "Елена Миронова", "+7 921 410-73-18", "info@fasad-expert.ru", "contractor", "wholesale", 7, 450000, 0, "Отсрочка 14 дней"],
    ["ООО «Инженерные Системы»", "Павел Громов", "+7 903 260-91-34", "snab@insys.ru", "production", "wholesale", 6, 900000, 0, "Отсрочка 21 день"],
    ["ООО «Бетон-Монтаж»", "Артём Киселёв", "+7 916 740-22-65", "zakupki@beton-montazh.ru", "contractor", "wholesale", 5, 500000, 0, "Отсрочка 14 дней"],
    ["ИП Ковалёв И. П.", "Иван Ковалёв", "+7 999 210-47-80", "kovalev-ip@yandex.ru", "wholesale", "retail", 0, 0, 0, "По оплате"],
    ["ООО «ДСК-Регион»", "Наталья Жукова", "+7 495 120-63-95", "info@dsk-region.ru", "production", "wholesale", 7, 1100000, 0, "Отсрочка 30 дней"],
    ["ООО «МеталлСтрой»", "Олег Савельев", "+7 812 540-18-27", "snab@metallstroy.ru", "production", "wholesale", 6, 750000, 0, "Отсрочка 21 день"],
    ["ИП Лебедева Т. Н.", "Татьяна Лебедева", "+7 928 330-59-12", "lebedeva@mail.ru", "retail", "retail", 0, 0, 0, "Сразу"],
    ["ООО «Высота»", "Дмитрий Волгин", "+7 921 880-36-44", "zakaz@vysota-spb.ru", "contractor", "wholesale", 4, 280000, 0, "Отсрочка 7 дней"],
    ["ООО «ПромИнвест»", "Светлана Кораблёва", "+7 903 770-84-21", "info@prominvest.ru", "wholesale", "wholesale", 5, 650000, 0, "Отсрочка 14 дней"],
    ["ООО «СнабКомплект»", "Виктор Пантелеев", "+7 495 660-29-53", "zakupki@snabkomplekt.ru", "wholesale", "wholesale", 3, 200000, 0, "По оплате"],
    ["ИП Морозов В. А.", "Влад Морозов", "+7 916 118-70-36", "morozov@mail.ru", "wholesale", "wholesale", 2, 100000, 0, "По оплате"],
    ["ООО «ЮгСтрой»", "Марина Аветисян", "+7 861 290-44-08", "info@yougstroy.ru", "contractor", "wholesale", 6, 550000, 0, "Отсрочка 21 день"],
    ["ООО «Арматура Плюс»", "Григорий Штерн", "+7 812 320-96-17", "snab@armatura-plus.ru", "production", "wholesale", 7, 850000, 0, "Отсрочка 30 дней"],
  ];
  const customers = await Promise.all(customerDefs.map(async ([name, contact, phone, email, type, priceType, disc, limit, debt, terms]) => {
    const [row] = await sql`INSERT INTO fst_customers (business_id, name, contact_person, phone, email, type, price_type, discount_pct, credit_limit, debt, payment_terms)
      VALUES (${bid}, ${name}, ${contact}, ${phone}, ${email}, ${type}, ${priceType}, ${disc}, ${limit}, ${debt}, ${terms}) RETURNING id`;
    return { id: row.id, name, contact_person: contact, type, price_type: priceType, discount_pct: disc, credit_limit: limit, debt };
  }));
  const staffDefs = [
    ["owner", "Александр Волков", "#EA580C", null],
    ["sales", "Анна Соколова", "#2563EB", null],
    ["warehouse", "Тимур Галеев", "#7A8B4F", null],
    ["purchaser", "Ольга Миронова", "#9333EA", null],
    ["cashier", "Дмитрий Ким", "#0891B2", null],
    ["picker", "Игорь Санин", "#B45309", null],
    ["client", "Сергей Петров", "#DB2777", customers[0].id],
  ];
  const staff = {};
  await Promise.all(staffDefs.map(async ([role, name, color, custId]) => {
    const [row] = await sql`INSERT INTO fst_staff (business_id, role, name, color, customer_id) VALUES (${bid}, ${role}, ${name}, ${color}, ${custId}) RETURNING id`;
    staff[role] = row.id;
  }));
  // products: parallel inserts in chunks (the Neon HTTP client has no sql.query())
  const products = genProducts();
  for (let start = 0; start < products.length; start += 24) {
    const chunk = products.slice(start, start + 24);
    await Promise.all(chunk.map((p) =>
      sql`INSERT INTO fst_products (business_id, sku, barcode, name, category, subcategory, brand, material, coating, diameter, length, thread_step, thread_type, strength_class, standard, unit, weight_kg, pack_qty, purchase_price, retail_price, wholesale_price, min_stock, stock, reserved, location, supplier_id, specs)
        VALUES (${bid}, ${p.sku}, ${p.barcode}, ${p.name}, ${p.category}, ${p.subcategory}, ${p.brand}, ${p.material}, ${p.coating}, ${p.diameter}, ${p.length}, ${p.threadStep}, ${p.threadType}, ${p.strength}, ${p.standard}, ${p.unit}, ${p.weight}, ${p.packQty}, ${p.purchasePrice}, ${p.retailPrice}, ${p.wholesalePrice}, ${p.minStock}, ${p.stock}, 0, ${p.location}, ${supplierIds[p.seq % supplierIds.length]}, ${JSON.stringify(p.specs)})`
    ));
  }
  const idRows = await sql`SELECT id, sku, name FROM fst_products WHERE business_id = ${bid}`;
  const prodBySku = Object.fromEntries(idRows.map((r) => [r.sku, r]));
  const prodByName = {};
  for (const r of idRows) if (!prodByName[r.name]) prodByName[r.name] = r;
  const findProd = (pred) => {
    const g = products.find(pred);
    return g ? prodBySku[g.sku] : null;
  };
  const genById = Object.fromEntries(products.map((p) => [p.sku, p]));

  async function makeOrder({ number, customerIdx, managerRole, status, paymentStatus, source, daysAgo, items, payMethod }) {
    const cust = customers[customerIdx];
    const [ord] = await sql`INSERT INTO fst_orders (business_id, number, customer_id, manager_id, status, payment_status, source, discount_pct, total, created_at, updated_at)
      VALUES (${bid}, ${number}, ${cust.id}, ${managerRole ? staff[managerRole] : null}, ${status}, ${paymentStatus}, ${source || "sales"}, ${cust.discount_pct}, 0, ${daysAgoISO(daysAgo)}, ${daysAgoISO(daysAgo)}) RETURNING id`;
    let total = 0;
    await Promise.all(items.map(async (it) => {
      const prow = prodBySku[it.sku] || prodByName[it.name];
      const g = genById[prow.sku];
      const price = priceForCustomer({ wholesale_price: g.wholesalePrice, retail_price: g.retailPrice }, cust);
      total += price * it.qty;
      await sql`INSERT INTO fst_order_items (order_id, product_id, name, sku, price, cost_price, qty, picked_qty, location)
        VALUES (${ord.id}, ${prow.id}, ${g.name}, ${g.sku}, ${price}, ${g.purchasePrice}, ${it.qty}, ${it.pickedQty || 0}, ${g.location})`;
      if (status === "shipped" || status === "completed") {
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor, created_at)
          VALUES (${bid}, ${prow.id}, 'sale', ${-it.qty}, 0, ${"Заказ " + number}, ${"Система"}, ${daysAgoISO(daysAgo, 15)})`;
      }
      if (status === "reserved" || status === "picking" || status === "picked") {
        await sql`UPDATE fst_products SET reserved = reserved + ${it.qty} WHERE id = ${prow.id}`;
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor, created_at)
          VALUES (${bid}, ${prow.id}, 'reserve', 0, ${it.qty}, ${"Заказ " + number}, ${"Система"}, ${daysAgoISO(daysAgo, 14)})`;
      }
    }));
    await sql`UPDATE fst_orders SET total = ${Math.round(total)}, reserved_flag = ${status === "reserved" || status === "picking" || status === "picked"} WHERE id = ${ord.id}`;
    await sql`INSERT INTO fst_order_events (order_id, text, actor_name, actor_role, created_at) VALUES (${ord.id}, ${"Заказ создан"}, ${cust.name}, ${"Клиент"}, ${daysAgoISO(daysAgo, 11)})`;
    if (paymentStatus === "paid" && payMethod) {
      await sql`INSERT INTO fst_payments (business_id, order_id, customer_id, amount, method, created_at) VALUES (${bid}, ${ord.id}, ${cust.id}, ${Math.round(total)}, ${payMethod}, ${daysAgoISO(daysAgo, 16)})`;
    }
    return { id: ord.id, total: Math.round(total) };
  }
  const boltM1050 = findProd((p) => p.category === "Болты" && p.diameter === 10 && p.length === 50);
  const nutM10 = findProd((p) => p.category === "Гайки" && p.diameter === 10);
  const screw425 = findProd((p) => p.category === "Саморезы" && p.diameter === 4.2 && p.length === 51) || findProd((p) => p.category === "Саморезы" && p.diameter === 4.2);
  const anchor = findProd((p) => p.category === "Анкеры" && p.diameter === 10);
  const washerM10 = findProd((p) => p.category === "Шайбы" && p.diameter === 10);
  const drill8 = findProd((p) => p.name.startsWith("Сверло"));
  // historical completed orders (last 7 days) for owner chart
  const histSpecs = [
    [6, 0, "completed", "card"], [5, 1, "completed", "cash"], [4, 2, "completed", "card"],
    [3, 4, "completed", "card"], [2, 5, "completed", "cash"], [1, 0, "completed", "card"],
  ];
  let histNum = 2395;
  for (const [ci, days, st, pm] of histSpecs) {
    await makeOrder({
      number: "ORD-" + (histNum++), customerIdx: ci, managerRole: "sales", status: st, paymentStatus: "paid", daysAgo: days,
      items: [
        { sku: boltM1050.sku, qty: 150 }, { sku: washerM10.sku, qty: 300 },
      ], payMethod: pm,
    });
  }
  // today POS completed at cashier
  await makeOrder({ number: "ORD-2400", customerIdx: 3, managerRole: "cashier", status: "completed", paymentStatus: "paid", source: "cashier", daysAgo: 0, items: [{ sku: screw425.sku, qty: 200 }, { sku: drill8.sku, qty: 2 }], payMethod: "card" });
  // picked order ready for check/payment (mandatory scenario mid-state)
  await makeOrder({
    number: "ORD-2402", customerIdx: 0, managerRole: "sales", status: "picked", paymentStatus: "unpaid", daysAgo: 0,
    items: [{ sku: boltM1050.sku, qty: 100, pickedQty: 100 }, { sku: nutM10.sku, qty: 200, pickedQty: 200 }],
  });
  // reserved order waiting for picker
  {
    await makeOrder({
      number: "ORD-2403", customerIdx: 1, managerRole: "sales", status: "reserved", paymentStatus: "unpaid", daysAgo: 0,
      items: [{ sku: anchor.sku, qty: 12 }, { sku: washerM10.sku, qty: 100 }],
    });
  }
  // new order to confirm
  await makeOrder({
    number: "ORD-2404", customerIdx: 2, managerRole: "sales", status: "new", paymentStatus: "unpaid", daysAgo: 0,
    items: [{ sku: screw425.sku, qty: 500 }],
  });


  // --- realistic order flow: 37 more orders over the last 30 days (linked to real catalog) ---
  {
    let seedRnd = 424243;
    const srand = () => { seedRnd = (seedRnd * 1103515245 + 12345) % 2147483648; return seedRnd / 2147483648; };
    const sri = (a, b) => Math.round(a + srand() * (b - a));
    const debtExtra = {};
    let numSeq = 2405;
    const statusPlan = [];
    for (let i = 0; i < 20; i++) statusPlan.push("completed");
    for (let i = 0; i < 6; i++) statusPlan.push("shipped");
    for (let i = 0; i < 3; i++) statusPlan.push("cancelled");
    for (let i = 0; i < 2; i++) statusPlan.push("picked");
    for (let i = 0; i < 2; i++) statusPlan.push("picking");
    for (let i = 0; i < 2; i++) statusPlan.push("reserved");
    statusPlan.push("confirmed", "new");
    const orderSpecs = [];
    for (const status of statusPlan) {
      const custIdx = sri(0, customers.length - 1);
      const cust = customers[custIdx];
      const isRetail = cust.type === "retail";
      const reservedStatus = ["reserved", "picking", "picked"].includes(status);
      const usedSku = new Set();
      const items = [];
      const nItems = sri(1, 4);
      for (let k = 0; k < nItems; k++) {
        const gp = products[Math.floor(Math.pow(srand(), 1.5) * products.length)]; // core fasteners sell more often
        if (usedSku.has(gp.sku)) continue;
        usedSku.add(gp.sku);
        let qty = gp.minStock >= 100 ? sri(30, 900) : sri(1, 12);
        if (reservedStatus) qty = Math.max(1, Math.min(qty, Math.floor(gp.stock / 2) || 1));
        items.push({ sku: gp.sku, qty, pickedQty: status === "picked" ? qty : status === "picking" && k === 0 ? qty : 0 });
      }
      if (!items.length) continue;
      const paymentStatus = status === "completed" || status === "shipped" ? (srand() < 0.72 ? "paid" : "deferred") : "unpaid";
      orderSpecs.push({
        number: "ORD-" + (numSeq++), customerIdx: custIdx,
        managerRole: isRetail ? "cashier" : "sales",
        status, paymentStatus, source: isRetail ? "cashier" : "sales",
        daysAgo: sri(0, 29), items,
        payMethod: paymentStatus === "paid" ? (srand() < 0.6 ? "card" : srand() < 0.85 ? "cash" : "split") : undefined,
      });
    }
    // create orders with limited concurrency (Neon HTTP: one round-trip per query)
    for (let start = 0; start < orderSpecs.length; start += 6) {
      const specs = orderSpecs.slice(start, start + 6);
      await Promise.all(specs.map(async (spec) => {
        const res = await makeOrder(spec);
        if (spec.paymentStatus === "deferred") {
          const cid = customers[spec.customerIdx].id;
          debtExtra[cid] = (debtExtra[cid] || 0) + res.total;
        }
      }));
    }
    await Promise.all(Object.entries(debtExtra).map(([cid, amt]) => sql`UPDATE fst_customers SET debt = debt + ${Math.round(amt)} WHERE id = ${cid}`));
  }

  // purchase orders
  async function makePurchase(number, supplierIdx, status, daysAgo, items) {
    const [po] = await sql`INSERT INTO fst_purchase_orders (business_id, supplier_id, number, status, total, created_by, created_at)
      VALUES (${bid}, ${supplierIds[supplierIdx]}, ${number}, ${status}, 0, ${staff.purchaser}, ${daysAgoISO(daysAgo)}) RETURNING id`;
    let total = 0;
    for (const it of items) {
      total += it.price * it.qty;
      await sql`INSERT INTO fst_purchase_items (purchase_order_id, product_id, qty, price) VALUES (${po.id}, ${it.productId}, ${it.qty}, ${it.price})`;
      if (status === "received") {
        await sql`INSERT INTO fst_movements (business_id, product_id, type, qty, reserved_delta, note, actor, created_at)
          VALUES (${bid}, ${it.productId}, 'receive', ${it.qty}, 0, ${"Поставка " + number}, ${"Тимур Галеев"}, ${daysAgoISO(daysAgo - 2 > 0 ? daysAgo - 2 : 0, 10)})`;
      }
    }
    await sql`UPDATE fst_purchase_orders SET total = ${Math.round(total)} WHERE id = ${po.id}`;
    return po.id;
  }
  await Promise.all([
  makePurchase("PO-118", 0, "received", 12, [
    { productId: boltM1050.id, qty: 2000, price: genById[boltM1050.sku].purchasePrice },
    { productId: nutM10.id, qty: 3000, price: genById[nutM10.sku].purchasePrice },
  ]),
  makePurchase("PO-119", 1, "approved", 1, [
    { productId: washerM10.id, qty: 1500, price: genById[washerM10.sku].purchasePrice },
    { productId: screw425.id, qty: 1000, price: genById[screw425.sku].purchasePrice },
  ]),
  makePurchase("PO-120", 2, "draft", 0, [
    { productId: anchor.id, qty: 120, price: genById[anchor.sku].purchasePrice },
  ]),
  makePurchase("PO-121", 4, "received", 21, [
    { productId: boltM1050.id, qty: 1500, price: genById[boltM1050.sku].purchasePrice },
    { productId: screw425.id, qty: 2000, price: genById[screw425.sku].purchasePrice },
  ]),
  makePurchase("PO-122", 5, "received", 9, [
    { productId: nutM10.id, qty: 2500, price: genById[nutM10.sku].purchasePrice },
    { productId: washerM10.id, qty: 3000, price: genById[washerM10.sku].purchasePrice },
  ]),
  makePurchase("PO-123", 6, "approved", 2, [
    { productId: anchor.id, qty: 200, price: genById[anchor.sku].purchasePrice },
    { productId: drill8.id, qty: 60, price: genById[drill8.sku].purchasePrice },
  ]),
  makePurchase("PO-124", 7, "draft", 0, [
    { productId: screw425.id, qty: 1500, price: genById[screw425.sku].purchasePrice },
  ]),
  makePurchase("PO-125", 8, "received", 4, [
    { productId: boltM1050.id, qty: 1000, price: genById[boltM1050.sku].purchasePrice },
    { productId: anchor.id, qty: 150, price: genById[anchor.sku].purchasePrice },
  ]),
  makePurchase("PO-126", 9, "approved", 1, [
    { productId: washerM10.id, qty: 2000, price: genById[washerM10.sku].purchasePrice },
  ]),
  makePurchase("PO-127", 2, "received", 30, [
    { productId: nutM10.id, qty: 4000, price: genById[nutM10.sku].purchasePrice },
    { productId: drill8.id, qty: 40, price: genById[drill8.sku].purchasePrice },
  ]),
  makePurchase("PO-128", 3, "received", 15, [
    { productId: screw425.id, qty: 3000, price: genById[screw425.sku].purchasePrice },
    { productId: washerM10.id, qty: 2500, price: genById[washerM10.sku].purchasePrice },
  ])
  ]);

  const notifDefs = [
    ["sales", "order_picked", "ORD-2402 собран", "Комплектовщик Игорь Санин завершил сборку. Готов к проверке и отгрузке.", 25],
    ["purchaser", "stock_low", "Шайба М10 ниже минимального остатка", "Остаток приближается к минимуму — сформирована рекомендация на закупку.", 40],
    ["warehouse", "order_reserved", "ORD-2403: товар зарезервирован", "ПромСтрой ЗАО — нужно начать комплектацию.", 35],
    ["owner", "purchase_draft", "PO-120 ждёт согласования", "Закупщик Ольга Миронова сформировала заказ поставщику.", 15],
  ];
  await Promise.all(notifDefs.map(([role, type, title, body, m]) => sql`INSERT INTO fst_notifications (business_id, staff_id, type, title, body, created_at) VALUES (${bid}, ${staff[role]}, ${type}, ${title}, ${body}, ${minsAgoISO(m)})`));
  await sql`INSERT INTO fst_notifications (business_id, customer_id, type, title, body, created_at) VALUES (${bid}, ${customers[0].id}, 'order_picked', 'Заказ ORD-2402 собран', 'Ваш заказ готов к проверке и отгрузке после оплаты.', ${minsAgoISO(25)})`;
  const chatDefs = [
    ["general", "owner", 55, "Всем доброе утро! Сегодня важный заказ СтройМонтажа — приоритет по сборке."],
    ["warehouse", "picker", 20, "Игорь: ORD-2402 собран полностью, болты и гайки по местам лежат."],
    ["sales", "sales", 12, "Анна: СтройМонтаж предупредила, что оплатит ORD-2402 картой сегодня."],
    ["purchases", "purchaser", 30, "Ольга: PO-119 согласован, ждём поставку от МетизПро через 2 дня."],
  ];
  const nameByRole = { owner: "Александр Волков", sales: "Анна Соколова", warehouse: "Тимур Галеев", purchaser: "Ольга Миронова", cashier: "Дмитрий Ким", picker: "Игорь Санин" };
  await Promise.all(chatDefs.map(([channel, role, m, text]) => sql`INSERT INTO fst_chat (business_id, channel, author_staff_id, author_name, author_role, text, created_at)
      VALUES (${bid}, ${channel}, ${staff[role]}, ${nameByRole[role]}, ${FST_ROLE_LABELS[role]}, ${text}, ${minsAgoISO(m)})`));
  await sql`INSERT INTO fst_announcements (business_id, author_name, text, created_at) VALUES (${bid}, ${"Александр Волков · Владелец бизнеса"}, ${"Склад №1: в пятницу инвентаризация зоны B. Прошу всех кладовщиков завершить приёмки до 12:00."}, ${minsAgoISO(90)})`;
  await Promise.all([
    addActivityF(sql, bid, { name: "Игорь Санин", role: "picker" }, "ORD-2402: комплектация завершена"),
    addActivityF(sql, bid, { name: "Ольга Миронова", role: "purchaser" }, "PO-120: заказ поставщику сформирован, ждёт согласования владельца"),
    addActivityF(sql, bid, { name: "Анна Соколова", role: "sales" }, "ORD-2404: новый заказ от ИП Гасанов"),
  ]);
  return bid;
}

const _bizCache = new Map();
export async function ensureFastener(sql, workspaceId) {
  const _cachedBiz = _bizCache.get(workspaceId);
  if (_cachedBiz) return _cachedBiz;
  await ensureFastenerSchema(sql);
  const [found] = await sql`SELECT * FROM fst_businesses WHERE workspace_id = ${workspaceId}`;
  if (found) {
    // Guard against a seed interrupted by a function timeout: restart cleanly.
    const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM fst_products WHERE business_id = ${found.id}`;
    if (cnt && cnt.c === 0) await sql`DELETE FROM fst_businesses WHERE id = ${found.id}`;
    else { _bizCache.set(workspaceId, found); return found; }
  }
  try {
    const id = await seedFastener(sql, workspaceId);
    const [row] = await sql`SELECT * FROM fst_businesses WHERE id = ${id}`;
    _bizCache.set(workspaceId, row);
    return row;
  } catch (e) {
    // Remove the half-seeded business so the next request starts cleanly instead of serving empty data.
    try {
      const [again] = await sql`SELECT * FROM fst_businesses WHERE workspace_id = ${workspaceId}`;
      if (again) await sql`DELETE FROM fst_businesses WHERE id = ${again.id}`;
    } catch { /* ignore cleanup errors */ }
    throw e;
  }
}

export async function resetFastener(sql, workspaceId) {
  _bizCache.delete(workspaceId);
  await sql`DELETE FROM fst_businesses WHERE workspace_id = ${workspaceId}`;
  return ensureFastener(sql, workspaceId);
}

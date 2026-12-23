// AUTO FLOW demo core: schema + realistic seed for an auto service center.
// Tables prefixed auto_ and isolated per workspace (each visitor gets their
// own demo service center). Routed through api/fst.js (mode=auto-*) to stay
// within the Vercel Hobby serverless-function limit.
import { sendPushToUser } from "./_db.js";

export const AUTO_ROLES = ["owner", "manager", "admin", "master", "mechanic", "warehouse", "client"];
export const AUTO_ROLE_LABELS = {
  owner: "Владелец", manager: "Управляющий", admin: "Администратор", master: "Мастер-приёмщик",
  mechanic: "Механик", warehouse: "Кладовщик", client: "Клиент",
};
export const AUTO_ORDER_STATUSES = {
  new: "Новая запись", accepted: "Автомобиль принят", diagnosis: "Диагностика",
  approval_wait: "Ожидание согласования", parts_wait: "Ожидание запчастей", repair: "В ремонте",
  qc: "Контроль качества", ready: "Готов к выдаче", issued: "Выдан клиенту", cancelled: "Отменён",
};
export const AUTO_APPT_STATUSES = { pending: "Ожидает подтверждения", confirmed: "Подтверждено", done: "Выполнено", cancelled: "Отменено" };
export const AUTO_POSTS = ["Пост 1", "Пост 2", "Пост 3", "Подъёмник 1"];
const minsAgoISO = (m) => new Date(Date.now() - m * 60000).toISOString();
const daysAgoISO = (d, hour = 12) => { const t = new Date(Date.now() - d * 86400000); t.setHours(hour, 15, 0, 0); return t.toISOString(); };
const inDaysISO = (d, hour = 10, min = 0) => { const t = new Date(Date.now() + d * 86400000); t.setHours(hour, min, 0, 0); return t.toISOString(); };

/* ---------- starter catalog: services pricelist ---------- */
export const AUTO_SERVICES = [
  ["Диагностика ходовой части", "Диагностика", 1500, 45],
  ["Компьютерная диагностика", "Диагностика", 2000, 40],
  ["Диагностика двигателя", "Диагностика", 2500, 60],
  ["Замена масла ДВС с фильтром", "ТО", 1800, 40],
  ["Плановое ТО (масло, фильтры, свечи)", "ТО", 6500, 120],
  ["Замена тормозных колодок (перед)", "Тормозная система", 2200, 60],
  ["Замена тормозных дисков и колодок", "Тормозная система", 4500, 110],
  ["Замена стоек стабилизатора", "Подвеска", 1800, 50],
  ["Замена амортизаторов (пара)", "Подвеска", 5200, 140],
  ["Развал-схождение 3D", "Подвеска", 3500, 60],
  ["Замена ремня ГРМ с роликами", "Двигатель", 7800, 200],
  ["Замена сцепления", "Трансмиссия", 9500, 240],
  ["Замена сцепления роботизированной КПП", "Трансмиссия", 11000, 280],
  ["Заправка и диагностика кондиционера", "Климат", 2800, 50],
  ["Замена аккумулятора с проверкой генератора", "Электрика", 1200, 30],
  ["Шиномонтаж комплект", "Шины", 2400, 50],
  ["Балансировка колеса", "Шины", 500, 15],
  ["Замена охлаждающей жидкости", "Двигатель", 1600, 45],
  ["Замена ступичного подшипника", "Подвеска", 3400, 90],
  ["Ремонт ходовой (комплексный)", "Подвеска", 6800, 180],
];

/* ---------- starter catalog: spare parts (44 SKUs) ---------- */
export function genAutoParts() {
  const out = [];
  let seq = 0, rndState = 1357911;
  const rnd = () => { rndState = (rndState * 1103515245 + 12345) % 2147483648; return rndState / 2147483648; };
  const ri = (a, b) => Math.round(a + rnd() * (b - a));
  const loc = (s) => `Склад-1 · Стеллаж ${"ABC"[s % 3]} · полка ${String(1 + (s % 6)).padStart(2, "0")} · ячейка ${String(1 + (s % 14)).padStart(2, "0")}`;
  function add(p) {
    seq++;
    const purchase = Math.max(10, Math.round(p.purchase));
    const sale = Math.round(purchase * 1.45);
    let qty = p.qty;
    if (seq % 9 === 0) qty = Math.max(1, Math.round(p.minQty * 0.3)); // low-stock positions for the warehouse demo
    out.push({
      seq, sku: "ART-" + (1000 + seq), barcode: String(4700000000000 + seq * 15485863),
      name: p.name, category: p.category, brand: p.brand, compatibility: p.compatibility,
      purchasePrice: purchase, salePrice: sale, minQty: p.minQty, qty, location: loc(seq),
    });
  }
  const defs = [
    // Моторные масла
    ["Масло моторное 5W-40 синтетика, 4 л", "Моторные масла", "Mobil", "VW, Skoda, Kia, Hyundai", 2800, 6, 24],
    ["Масло моторное 5W-30 синтетика, 4 л", "Моторные масла", "Shell", "Toyota, BMW, Mercedes", 3200, 5, 18],
    ["Масло моторное 10W-40 полусинтетика, 4 л", "Моторные масла", "Lukoil", "ВАЗ, Renault, Logan", 1650, 8, 30],
    ["Масло трансмиссионное ATF, 4 л", "Трансмиссия", "Castrol", "АКПП универсальное", 3400, 4, 12],
    // Фильтры
    ["Фильтр масляный", "Фильтры", "Mann", "VW Polo, Skoda Rapid", 420, 15, 90],
    ["Фильтр воздушный", "Фильтры", "Bosch", "Kia Rio, Hyundai Solaris", 650, 12, 70],
    ["Фильтр салонный угольный", "Фильтры", "Filtron", "Toyota Camry, RAV4", 780, 10, 55],
    ["Фильтр топливный", "Фильтры", "Mahle", "Ford Focus, Kuga", 540, 8, 40],
    // Тормозная система
    ["Колодки тормозные передние (комплект)", "Тормозная система", "Brembo", "VW Polo, Skoda Octavia", 2600, 6, 34],
    ["Колодки тормозные задние (комплект)", "Тормозная система", "ATE", "Kia Rio, Hyundai Solaris", 2100, 6, 28],
    ["Диск тормозной передний вентилируемый", "Тормозная система", "Zimmermann", "Skoda Octavia A7", 3900, 4, 16],
    ["Жидкость тормозная DOT4, 1 л", "Тормозная система", "Castrol", "Универсальное", 620, 10, 48],
    ["Датчик износа тормозных колодок", "Тормозная система", "Febi", "BMW 3 (F30)", 850, 8, 36],
    // Подвеска
    ["Стойка стабилизатора передняя", "Подвеска", "Lemforder", "VW Golf, Jetta", 980, 10, 52],
    ["Амортизатор передний газомасляный", "Подвеска", "KYB", "Toyota Corolla", 5400, 4, 14],
    ["Амортизатор задний", "Подвеска", "Sachs", "Skoda Octavia", 3600, 4, 18],
    ["Подшипник ступичный передний", "Подвеска", "SKF", "Ford Focus 3", 4200, 3, 11],
    ["Сайлентблок рычага (комплект 2 шт)", "Подвеска", "Febi", "Hyundai Solaris", 1150, 12, 64],
    ["Опора двигателя правая", "Двигатель", "Corteco", "Kia Rio", 2900, 3, 9],
    ["ШРУС наружный", "Трансмиссия", "GKN", "VW Polo", 3400, 4, 13],
    // Двигатель
    ["Свечи зажигания, комплект 4 шт", "Двигатель", "NGK", "1.6 MPI (VW, Skoda)", 1450, 10, 58],
    ["Катушка зажигания", "Двигатель", "Bosch", "Toyota Camry 2.0/2.5", 3800, 5, 17],
    ["Ремень ГРМ комплект с роликами", "Двигатель", "Contitech", "1.6 MPI (VW, Skoda)", 6200, 3, 8],
    ["Помпа водяная", "Двигатель", "HEPU", "1.6 MPI (VW, Skoda)", 3100, 4, 12],
    ["Радиатор охлаждения двигателя", "Двигатель", "Nissens", "Kia Rio 2017+", 6800, 2, 6],
    ["Прокладка клапанной крышки", "Двигатель", "Elring", "Hyundai/Kia 1.6 G4FC", 1100, 8, 30],
    ["Охлаждающая жидкость G12, 5 л", "Двигатель", "Febi", "VW Group", 1350, 8, 26],
    ["Датчик кислорода (лямбда-зонд)", "Электрика", "Bosch", "Renault Duster", 4600, 3, 9],
    // Трансмиссия
    ["Сцепление комплект (диск, корзина, выжимной)", "Трансмиссия", "LUK", "VW Polo 1.6 МКПП", 9800, 2, 5],
    ["Маховик двухмассовый", "Трансмиссия", "Sachs", "BMW 3 (F30) дизель", 14500, 1, 3],
    ["Трос переключения передач", "Трансмиссия", "Febi", "Ford Focus", 2100, 5, 15],
    // Электрика
    ["Аккумулятор 60 А·ч 540A", "Электрика", "Varta", "Универсальное (242×175×190)", 5200, 4, 12],
    ["Генератор 120A", "Электрика", "Bosch", "VW Polo", 8900, 2, 6],
    ["Стартер", "Электрика", "Valeo", "Hyundai Solaris", 7600, 2, 7],
    ["Лампа галогенная H7, пара", "Электрика", "Osram", "Универсальное", 640, 12, 80],
    ["Фара передняя левая", "Электрика", "Depo", "Kia Rio 2020+", 9200, 2, 4],
    // Рулевое / прочее
    ["Рейка рулевая с ЭУР", "Подвеска", "TRW", "VW Polo", 16500, 1, 2],
    ["Жидкость ГУР, 1 л", "Расходные материалы", "Febi", "VW Group", 720, 10, 44],
    ["Щётки стеклоочистителя 600/450 мм, пара", "Расходные материалы", "Bosch", "Универсальное", 980, 10, 66],
    ["Жидкость стеклоомывателя зимняя, 4 л", "Расходные материалы", "—", "Универсальное", 380, 15, 90],
    ["Болт колесный (комплект 4 шт)", "Расходные материалы", "Febi", "VW Group M14", 420, 20, 120],
    ["Клемма аккумулятора (+) с проводом", "Электрика", "—", "Универсальное", 260, 15, 75],
    ["Фильтр АКПП с прокладкой", "Трансмиссия", "Filtron", "Hyundai/Kia 6AT", 2300, 4, 14],
    ["Термостат в корпусе", "Двигатель", "Wahler", "VW 1.6 MPI", 3400, 4, 11],
  ];
  for (const [name, category, brand, compat, price, minQty, qty] of defs) {
    add({ name, category, brand, compatibility: compat, purchase: price, minQty, qty: ri(Math.round(qty * 0.7), Math.round(qty * 1.3)) });
  }
  return out;
}

/* ---------- schema ---------- */
let schemaPromise = null;
export function ensureAutoSchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS auto_businesses (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'AUTO FLOW', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_staff (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        role TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#2563EB',
        client_id BIGINT, phone TEXT NOT NULL DEFAULT '', schedule TEXT NOT NULL DEFAULT 'Пн–Пт 9:00–20:00')`;
      await sql`CREATE TABLE IF NOT EXISTS auto_clients (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
        discount_pct NUMERIC NOT NULL DEFAULT 0, comment TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`DO $$ BEGIN ALTER TABLE auto_staff ADD CONSTRAINT auto_staff_client_fk FOREIGN KEY (client_id) REFERENCES auto_clients(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object THEN NULL; END $$`;
      await sql`CREATE TABLE IF NOT EXISTS auto_cars (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        client_id BIGINT REFERENCES auto_clients(id) ON DELETE CASCADE,
        brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '', year INT DEFAULT 2018,
        vin TEXT NOT NULL DEFAULT '', plate TEXT NOT NULL DEFAULT '', mileage INT DEFAULT 0,
        engine TEXT NOT NULL DEFAULT '', gearbox TEXT NOT NULL DEFAULT '', fuel TEXT NOT NULL DEFAULT '',
        next_service TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_services (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', price NUMERIC NOT NULL DEFAULT 0, duration_min INT NOT NULL DEFAULT 60)`;
      await sql`CREATE TABLE IF NOT EXISTS auto_appointments (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        client_id BIGINT REFERENCES auto_clients(id) ON DELETE SET NULL, car_id BIGINT REFERENCES auto_cars(id) ON DELETE SET NULL,
        service_name TEXT NOT NULL DEFAULT '', starts_at TIMESTAMPTZ NOT NULL, duration_min INT NOT NULL DEFAULT 60,
        post TEXT NOT NULL DEFAULT '', master_id BIGINT REFERENCES auto_staff(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'pending', comment TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_orders (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        number TEXT NOT NULL, appointment_id BIGINT REFERENCES auto_appointments(id) ON DELETE SET NULL,
        client_id BIGINT REFERENCES auto_clients(id) ON DELETE SET NULL, car_id BIGINT REFERENCES auto_cars(id) ON DELETE SET NULL,
        master_id BIGINT REFERENCES auto_staff(id) ON DELETE SET NULL, mechanic_id BIGINT REFERENCES auto_staff(id) ON DELETE SET NULL,
        post TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
        complaints TEXT NOT NULL DEFAULT '', diagnosis TEXT NOT NULL DEFAULT '',
        discount_pct NUMERIC NOT NULL DEFAULT 0, total_works INT NOT NULL DEFAULT 0, total_parts INT NOT NULL DEFAULT 0,
        due_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ)`;
      await sql`CREATE TABLE IF NOT EXISTS auto_order_works (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES auto_orders(id) ON DELETE CASCADE,
        name TEXT NOT NULL, price NUMERIC NOT NULL DEFAULT 0, mechanic_id BIGINT REFERENCES auto_staff(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'pending', comment TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      
      await sql`CREATE TABLE IF NOT EXISTS auto_suppliers (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, contact_person TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', delivery_days INT NOT NULL DEFAULT 3)`;
      await sql`CREATE TABLE IF NOT EXISTS auto_parts (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        sku TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', compatibility TEXT NOT NULL DEFAULT '',
        qty NUMERIC NOT NULL DEFAULT 0, reserved NUMERIC NOT NULL DEFAULT 0, min_qty NUMERIC NOT NULL DEFAULT 0,
        purchase_price NUMERIC NOT NULL DEFAULT 0, sale_price NUMERIC NOT NULL DEFAULT 0,
        supplier_id BIGINT REFERENCES auto_suppliers(id) ON DELETE SET NULL,
        location TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (business_id, sku))`;
      await sql`CREATE TABLE IF NOT EXISTS auto_order_parts (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES auto_orders(id) ON DELETE CASCADE,
        part_id BIGINT REFERENCES auto_parts(id) ON DELETE SET NULL,
        name TEXT NOT NULL, sku TEXT NOT NULL DEFAULT '', price NUMERIC NOT NULL DEFAULT 0, cost_price NUMERIC NOT NULL DEFAULT 0,
        qty NUMERIC NOT NULL DEFAULT 1, consumed BOOLEAN NOT NULL DEFAULT false, returned_qty NUMERIC NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_approvals (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES auto_orders(id) ON DELETE CASCADE,
        title TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', price NUMERIC NOT NULL DEFAULT 0,
        part_id BIGINT, part_qty NUMERIC NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      
      
      await sql`CREATE TABLE IF NOT EXISTS auto_purchase_orders (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        supplier_id BIGINT REFERENCES auto_suppliers(id) ON DELETE SET NULL, number TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft', total INT NOT NULL DEFAULT 0, expected_at TIMESTAMPTZ,
        created_by BIGINT REFERENCES auto_staff(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_purchase_items (
        id BIGSERIAL PRIMARY KEY, purchase_order_id BIGINT NOT NULL REFERENCES auto_purchase_orders(id) ON DELETE CASCADE,
        part_id BIGINT NOT NULL REFERENCES auto_parts(id) ON DELETE CASCADE, qty NUMERIC NOT NULL DEFAULT 0, price NUMERIC NOT NULL DEFAULT 0)`;
      await sql`CREATE TABLE IF NOT EXISTS auto_payments (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        order_id BIGINT REFERENCES auto_orders(id) ON DELETE SET NULL, client_id BIGINT REFERENCES auto_clients(id) ON DELETE SET NULL,
        amount NUMERIC NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'card', type TEXT NOT NULL DEFAULT 'payment',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_movements (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        part_id BIGINT NOT NULL REFERENCES auto_parts(id) ON DELETE CASCADE,
        type TEXT NOT NULL, qty NUMERIC NOT NULL DEFAULT 0, reserved_delta NUMERIC NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_notifications (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        staff_id BIGINT REFERENCES auto_staff(id) ON DELETE CASCADE, client_id BIGINT REFERENCES auto_clients(id) ON DELETE CASCADE,
        type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', is_read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_order_events (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES auto_orders(id) ON DELETE CASCADE,
        text TEXT NOT NULL DEFAULT '', actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS auto_activity (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES auto_businesses(id) ON DELETE CASCADE,
        actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS idx_auto_orders_status ON auto_orders(business_id, status)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_auto_parts_cat ON auto_parts(business_id, category)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_auto_appt_time ON auto_appointments(business_id, starts_at)`;
    })().catch((e) => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

/* ---------- helpers ---------- */
export async function getStaffForRoleA(sql, businessId, role) {
  const [row] = await sql`SELECT * FROM auto_staff WHERE business_id = ${businessId} AND role = ${role} ORDER BY id LIMIT 1`;
  return row || null;
}
export async function addActivityA(sql, businessId, staffRow, text) {
  await sql`INSERT INTO auto_activity (business_id, actor_name, actor_role, text) VALUES (${businessId}, ${staffRow ? staffRow.name : ""}, ${staffRow ? AUTO_ROLE_LABELS[staffRow.role] || staffRow.role : ""}, ${text})`;
}
export async function notifyStaffA(sql, businessId, staffId, type, title, body) {
  if (!staffId) return;
  await sql`INSERT INTO auto_notifications (business_id, staff_id, type, title, body) VALUES (${businessId}, ${staffId}, ${type}, ${title}, ${body})`;
  try {
    const [b] = await sql`SELECT w.owner_user_id FROM auto_businesses b JOIN workspaces w ON w.id = b.workspace_id WHERE b.id = ${businessId}`;
    if (b) await sendPushToUser(sql, b.owner_user_id, title, body);
  } catch { /* best effort */ }
}
export async function notifyClientA(sql, businessId, clientId, type, title, body) {
  if (!clientId) return;
  await sql`INSERT INTO auto_notifications (business_id, client_id, type, title, body) VALUES (${businessId}, ${clientId}, ${type}, ${title}, ${body})`;
}
export async function addOrderEventA(sql, orderId, staffRow, text) {
  await sql`INSERT INTO auto_order_events (order_id, text, actor_name, actor_role) VALUES (${orderId}, ${text}, ${staffRow ? staffRow.name : ""}, ${staffRow ? AUTO_ROLE_LABELS[staffRow.role] || staffRow.role : ""})`;
}

/* ---------- seed ---------- */
export async function seedAuto(sql, workspaceId) {
  const [biz] = await sql`INSERT INTO auto_businesses (workspace_id, name) VALUES (${workspaceId}, ${"АвтоФорсаж"}) RETURNING id`;
  const bid = biz.id;

  const supplierDefs = [
    ["АвтоДеталь МСК", "Ольга Санина", "+7 495 120-45-67", "zakaz@avtodetal-msk.ru", 2],
    ["ТехноЗапчасть", "Игорь Власов", "+7 812 340-98-11", "sale@tehnozap.ru", 4],
    ["Автомасла Про", "Марина Ким", "+7 383 200-77-45", "info@maslapro.ru", 3],
    ["ТормозПро", "Павел Дёмин", "+7 343 300-12-90", "zakaz@tormozpro.ru", 3],
    ["Автозапчасти сегодня", "Наталья Ермолаева", "+7 495 540-20-30", "td@az-segodnya.ru", 1],
    ["СеверАвтоСнаб", "Анна Ковалёва", "+7 921 555-30-08", "info@severavto.ru", 5],
    ["ДизельСервис Поставка", "Виктор Штерн", "+7 812 670-44-12", "zakaz@dizelservis.ru", 6],
    ["АвтоЭлектрика", "Айрат Галеев", "+7 843 210-65-09", "info@avtoelektrika.ru", 4],
    ["Форсаж Трейд", "Жанна Ковалёва", "+7 383 200-88-14", "sale@forsazhtrade.ru", 3],
    ["ПроАвтоСклад", "Денис Лукьянов", "+7 861 240-77-31", "zakaz@proavtosklad.ru", 2],
  ];
  const supplierRows = await Promise.all(supplierDefs.map(async ([name, contact, phone, email, days]) => {
    const [row] = await sql`INSERT INTO auto_suppliers (business_id, name, contact_person, phone, email, delivery_days) VALUES (${bid}, ${name}, ${contact}, ${phone}, ${email}, ${days}) RETURNING id`;
    return row;
  }));
  const supplierIds = supplierRows.map((r) => r.id);

  const clientNames = [
    "Дмитрий Волков", "Анна Соколова", "Сергей Петров", "Елена Миронова", "Игорь Санин",
    "Ольга Никитина", "Максим Орлов", "Татьяна Лебедева", "Виктор Пантелеев", "Наталья Жукова",
    "Андрей Киселёв", "Юлия Орлова", "Павел Громов", "Светлана Кораблёва", "Артём Лебедев",
    "Марина Аветисян", "Олег Савельев", "Инна Ветрова", "Григорий Штерн", "Вера Антонова",
    "Тимур Галеев", "Ксения Ермолаева", "Роман Захаров", "Алёна Миронова", "Николай Дёмин",
  ];
  const clients = await Promise.all(clientNames.map(async (name, i) => {
    const phone = "+7 9" + String(10 + (i % 9)) + " " + String(100 + i * 7).slice(0, 3) + "-" + String(10 + (i % 89)) + "-" + String(20 + (i * 3) % 79);
    const disc = i % 6 === 0 ? 5 : i % 4 === 0 ? 3 : 0;
    const [row] = await sql`INSERT INTO auto_clients (business_id, name, phone, email, discount_pct, comment)
      VALUES (${bid}, ${name}, ${phone}, ${"client" + i + "@mail.ru"}, ${disc}, ${""}) RETURNING id`;
    return { id: row.id, name, phone, discount_pct: disc };
  }));

  const staffDefs = [
    ["owner", "Виктория Соколова", "#2563EB", null],
    ["manager", "Александр Волков", "#7C3AED", null],
    ["admin", "Анна Соколова", "#0891B2", null],
    ["master", "Сергей Петров", "#EA580C", null],
    ["mechanic", "Игорь Санин", "#16A34A", null],
    ["mechanic2", "Тимур Галеев", "#DB2777", null],
    ["mechanic3", "Олег Миронов", "#D97706", null],
    ["warehouse", "Дмитрий Ким", "#475569", null],
    ["client", "Дмитрий Волков", "#0EA5E9", clients[0].id],
  ];
  const staff = {};
  const mechanics = [];
  await Promise.all(staffDefs.map(async ([key, name, color, custId]) => {
    const role = key.startsWith("mechanic") ? "mechanic" : key;
    const [row] = await sql`INSERT INTO auto_staff (business_id, role, name, color, client_id) VALUES (${bid}, ${role}, ${name}, ${color}, ${custId}) RETURNING id`;
    staff[role === "mechanic" ? key : role] = row.id;
    if (role === "mechanic") mechanics.push(row.id);
  }));

  const carDefs = [
    ["Volkswagen", "Polo", 2019, "1.6 MPI", "МКПП", "Бензин"], ["Skoda", "Octavia", 2021, "1.4 TSI", "АКПП", "Бензин"],
    ["Kia", "Rio", 2020, "1.6", "АКПП", "Бензин"], ["Hyundai", "Solaris", 2018, "1.6", "МКПП", "Бензин"],
    ["Toyota", "Camry", 2022, "2.5", "АКПП", "Бензин"], ["BMW", "320d", 2019, "2.0 дизель", "АКПП", "Дизель"],
    ["Mercedes-Benz", "C200", 2020, "2.0", "АКПП", "Бензин"], ["Audi", "A4", 2021, "2.0 TFSI", "АКПП", "Бензин"],
    ["Ford", "Focus", 2017, "1.6", "МКПП", "Бензин"], ["Renault", "Duster", 2019, "2.0", "МКПП", "Бензин"],
    ["Toyota", "Corolla", 2020, "1.6", "Вариатор", "Бензин"], ["Volkswagen", "Golf", 2018, "1.4 TSI", "DSG", "Бензин"],
    ["Skoda", "Rapid", 2021, "1.6 MPI", "АКПП", "Бензин"], ["Kia", "Ceed", 2022, "1.6", "АКПП", "Бензин"],
    ["Hyundai", "Creta", 2020, "2.0", "АКПП", "Бензин"], ["BMW", "X5", 2021, "3.0 дизель", "АКПП", "Дизель"],
    ["Mercedes-Benz", "GLC 300", 2022, "2.0", "АКПП", "Бензин"], ["Audi", "Q5", 2020, "2.0 TFSI", "АКПП", "Бензин"],
    ["Toyota", "RAV4", 2021, "2.5 Гибрид", "Вариатор", "Гибрид"], ["Ford", "Kuga", 2019, "2.5", "АКПП", "Бензин"],
    ["Volkswagen", "Tiguan", 2020, "2.0 TSI", "DSG", "Бензин"], ["Skoda", "Superb", 2021, "2.0 TSI", "DSG", "Бензин"],
    ["Hyundai", "Sonata", 2019, "2.4", "АКПП", "Бензин"], ["Kia", "Sorento", 2022, "2.5", "АКПП", "Бензин"],
    ["Renault", "Arkana", 2021, "1.6", "Вариатор", "Бензин"], ["Toyota", "Land Cruiser Prado", 2018, "2.8 дизель", "АКПП", "Дизель"],
    ["BMW", "520d", 2020, "2.0 дизель", "АКПП", "Дизель"], ["Mercedes-Benz", "E200", 2019, "2.0", "АКПП", "Бензин"],
    ["Audi", "A6", 2021, "3.0 TDI", "АКПП", "Дизель"], ["Ford", "Explorer", 2019, "3.5", "АКПП", "Бензин"],
    ["Volkswagen", "Polo", 2022, "1.6 MPI", "АКПП", "Бензин"], ["Skoda", "Kodiaq", 2021, "2.0 TSI", "DSG", "Бензин"],
    ["Hyundai", "Tucson", 2020, "2.0", "АКПП", "Бензин"], ["Kia", "Sportage", 2019, "2.0", "АКПП", "Бензин"],
    ["Toyota", "Hilux", 2020, "2.8 дизель", "АКПП", "Дизель"],
  ];
  const cars = await Promise.all(carDefs.map(async ([brand, model, year, engine, gearbox, fuel], i) => {
    const client = clients[i % clients.length];
    const plate = "А" + (100 + i * 37 % 899) + "ВС " + (11 + (i * 13) % 88) + " RUS";
    const vin = "XTA" + String(2115000 + i * 7919) + "K" + String(1000000 + i * 104729).slice(0, 7);
    const [row] = await sql`INSERT INTO auto_cars (business_id, client_id, brand, model, year, vin, plate, mileage, engine, gearbox, fuel, next_service)
      VALUES (${bid}, ${client.id}, ${brand}, ${model}, ${year}, ${vin}, ${plate}, ${28000 + i * 5300}, ${engine}, ${gearbox}, ${fuel}, ${"через " + (2 + i % 6) + " мес."}) RETURNING id`;
    return { id: row.id, client_id: client.id, brand, model, plate };
  }));

  await Promise.all(AUTO_SERVICES.map(([name, category, price, dur]) =>
    sql`INSERT INTO auto_services (business_id, name, category, price, duration_min) VALUES (${bid}, ${name}, ${category}, ${price}, ${dur})`
  ));

  const parts = genAutoParts();
  for (let start = 0; start < parts.length; start += 24) {
    const chunk = parts.slice(start, start + 24);
    await Promise.all(chunk.map((p) =>
      sql`INSERT INTO auto_parts (business_id, sku, barcode, name, category, brand, compatibility, qty, reserved, min_qty, purchase_price, sale_price, supplier_id, location)
        VALUES (${bid}, ${p.sku}, ${p.barcode}, ${p.name}, ${p.category}, ${p.brand}, ${p.compatibility}, ${p.qty}, 0, ${p.minQty}, ${p.purchasePrice}, ${p.salePrice}, ${supplierIds[p.seq % supplierIds.length]}, ${p.location})`
    ));
  }
  const partRows = await sql`SELECT id, sku, name FROM auto_parts WHERE business_id = ${bid}`;
  const partBySku = Object.fromEntries(partRows.map((r) => [r.sku, r]));
  const genPartBySku = Object.fromEntries(parts.map((p) => [p.sku, p]));
  const partRow = (sku) => partBySku[sku];
  const partGen = (sku) => genPartBySku[sku];

  async function makeOrderAuto({ number, clientIdx, carIdx, status, daysAgo, post, master, mechanic, complaints, works, partItems, paymentsList, diagnosis }) {
    const client = clients[clientIdx];
    const car = cars[carIdx];
    const [ord] = await sql`INSERT INTO auto_orders (business_id, number, client_id, car_id, master_id, mechanic_id, post, status, complaints, diagnosis, discount_pct, created_at, updated_at, due_at)
      VALUES (${bid}, ${number}, ${client.id}, ${car.id}, ${master}, ${mechanic}, ${post || ""}, ${status}, ${complaints || "Плановое обращение"}, ${diagnosis || ""}, ${client.discount_pct}, ${daysAgoISO(daysAgo)}, ${daysAgoISO(daysAgo)}, ${daysAgoISO(Math.max(0, daysAgo - 1), 18)}) RETURNING id`;
    let worksTotal = 0, partsTotal = 0;
    await Promise.all((works || []).map(async (w) => {
      worksTotal += w.price;
      await sql`INSERT INTO auto_order_works (order_id, name, price, mechanic_id, status, comment)
        VALUES (${ord.id}, ${w.name}, ${w.price}, ${w.mechanic_id || mechanic}, ${w.status || "pending"}, ${w.comment || ""})`;
    }));
    await Promise.all((partItems || []).map(async (it) => {
      const prow = partRow(it.sku); const g = partGen(it.sku);
      partsTotal += g.salePrice * it.qty;
      await sql`INSERT INTO auto_order_parts (order_id, part_id, name, sku, price, cost_price, qty, consumed)
        VALUES (${ord.id}, ${prow.id}, ${g.name}, ${g.sku}, ${g.salePrice}, ${g.purchasePrice}, ${it.qty}, ${it.consumed ? true : false})`;
      if (it.consumed) {
        await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor, created_at)
          VALUES (${bid}, ${prow.id}, 'consume', ${-it.qty}, 0, ${"Заказ-наряд " + number}, ${"Система"}, ${daysAgoISO(daysAgo, 16)})`;
      } else if (["diagnosis", "approval_wait", "parts_wait", "repair", "qc", "ready"].includes(status)) {
        await sql`UPDATE auto_parts SET reserved = reserved + ${it.qty} WHERE id = ${prow.id}`;
        await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor, created_at)
          VALUES (${bid}, ${prow.id}, 'reserve', 0, ${it.qty}, ${"Заказ-наряд " + number}, ${"Система"}, ${daysAgoISO(daysAgo, 14)})`;
      }
    }));
    await sql`UPDATE auto_orders SET total_works = ${Math.round(worksTotal)}, total_parts = ${Math.round(partsTotal)} WHERE id = ${ord.id}`;
    await sql`INSERT INTO auto_order_events (order_id, text, actor_name, actor_role, created_at) VALUES (${ord.id}, ${"Заказ-наряд создан"}, ${client.name}, ${"Клиент"}, ${daysAgoISO(daysAgo, 11)})`;
    if (paymentsList) {
      for (const pay of paymentsList) {
        await sql`INSERT INTO auto_payments (business_id, order_id, client_id, amount, method, type, created_at)
          VALUES (${bid}, ${ord.id}, ${client.id}, ${pay.amount}, ${pay.method || "card"}, ${pay.type || "payment"}, ${daysAgoISO(daysAgo, 17)})`;
      }
    }
    return ord.id;
  }

  const mech = mechanics; // [Санин, Галеев, Миронов]
  const svc = (name, price, extra = {}) => ({ name, price, ...extra });
  // issued (completed) orders with payments over the last 14 days — finance history
  await Promise.all([
  makeOrderAuto({ number: "AZ-1039", clientIdx: 16, carIdx: 16, status: "issued", daysAgo: 14, post: "Пост 2", master: staff.master, mechanic: mech[2], complaints: "Плановое ТО по регламенту", works: [svc("Плановое ТО (масло, фильтры, свечи)", 6500, { status: "done" })], partItems: [{ sku: "ART-1002", qty: 1, consumed: true }, { sku: "ART-1005", qty: 1, consumed: true }], paymentsList: [{ amount: 6500 + 3200 + 420 }] }),
  makeOrderAuto({ number: "AZ-1040", clientIdx: 17, carIdx: 17, status: "issued", daysAgo: 13, post: "Пост 1", master: staff.master, mechanic: mech[0], complaints: "Трещина на лобовом от камня", works: [svc("Замена стоек стабилизатора", 1800, { status: "done" })], partItems: [{ sku: "ART-1018", qty: 2, consumed: true }], paymentsList: [{ amount: 1800 + 1150 * 2 }] }),
  makeOrderAuto({ number: "AZ-1041", clientIdx: 0, carIdx: 0, status: "issued", daysAgo: 12, post: "Пост 1", master: staff.master, mechanic: mech[0], complaints: "Стук в передней подвеске на неровностях", diagnosis: "Износ стоек стабилизатора", works: [svc("Диагностика ходовой части", 1500, { status: "done" }), svc("Замена стоек стабилизатора", 1800, { status: "done" })], partItems: [{ sku: "ART-1014", qty: 2, consumed: true }], paymentsList: [{ amount: 1500 + 1800 + 980 * 2 }] }),
  makeOrderAuto({ number: "AZ-1042", clientIdx: 1, carIdx: 1, status: "issued", daysAgo: 11, post: "Пост 2", master: staff.master, mechanic: mech[1], complaints: "Пробег 60000 — плановое ТО", works: [svc("Плановое ТО (масло, фильтры, свечи)", 6500, { status: "done" })], partItems: [{ sku: "ART-1001", qty: 1, consumed: true }, { sku: "ART-1005", qty: 1, consumed: true }, { sku: "ART-1006", qty: 1, consumed: true }, { sku: "ART-1021", qty: 4, consumed: true }], paymentsList: [{ amount: 6500 + 2800 + 420 + 650 + 1450, method: "cash" }] }),
  makeOrderAuto({ number: "AZ-1043", clientIdx: 2, carIdx: 2, status: "issued", daysAgo: 9, post: "Пост 1", master: staff.master, mechanic: mech[0], complaints: "Свист при торможении", diagnosis: "Критический износ передних колодок", works: [svc("Замена тормозных колодок (перед)", 2200, { status: "done" })], partItems: [{ sku: "ART-1009", qty: 1, consumed: true }], paymentsList: [{ amount: 2200 + 2600 }] }),
  makeOrderAuto({ number: "AZ-1044", clientIdx: 3, carIdx: 3, status: "issued", daysAgo: 8, post: "Пост 3", master: staff.master, mechanic: mech[2], complaints: "Вибрация руля на скорости 90–110", works: [svc("Шиномонтаж комплект", 2400, { status: "done" }), svc("Балансировка колеса", 500, { status: "done" })], partItems: [], paymentsList: [{ amount: 2900, method: "cash" }] }),
  makeOrderAuto({ number: "AZ-1045", clientIdx: 4, carIdx: 4, status: "issued", daysAgo: 6, post: "Пост 2", master: staff.master, mechanic: mech[1], complaints: "Загорелся Check Engine", diagnosis: "Ошибка по лямбда-зонду", works: [svc("Компьютерная диагностика", 2000, { status: "done" })], partItems: [{ sku: "ART-1028", qty: 1, consumed: true }], paymentsList: [{ amount: 2000 + 4600 }] }),
  makeOrderAuto({ number: "AZ-1046", clientIdx: 5, carIdx: 5, status: "issued", daysAgo: 5, post: "Подъёмник 1", master: staff.master, mechanic: mech[0], complaints: "Тяжёлый запуск холодного двигателя", diagnosis: "Разряжен аккумулятор, генератор в норме", works: [svc("Замена аккумулятора с проверкой генератора", 1200, { status: "done" })], partItems: [{ sku: "ART-1032", qty: 1, consumed: true }], paymentsList: [{ amount: 1200 + 5200 }] }),
  makeOrderAuto({ number: "AZ-1047", clientIdx: 6, carIdx: 6, status: "issued", daysAgo: 3, post: "Пост 3", master: staff.master, mechanic: mech[2], complaints: "Пробег 90000 — замена ремня ГРМ", works: [svc("Замена ремня ГРМ с роликами", 7800, { status: "done" }), svc("Замена помпы водяной", 3100, { status: "done" })], partItems: [{ sku: "ART-1023", qty: 1, consumed: true }, { sku: "ART-1024", qty: 1, consumed: true }], paymentsList: [{ amount: 7800 + 3100 + 6200 + 3100 }] }),
  makeOrderAuto({ number: "AZ-1048", clientIdx: 7, carIdx: 7, status: "issued", daysAgo: 2, post: "Пост 1", master: staff.master, mechanic: mech[1], complaints: "Не работает кондиционер", works: [svc("Заправка и диагностика кондиционера", 2800, { status: "done" })], partItems: [], paymentsList: [{ amount: 2800 }] }),
  makeOrderAuto({ number: "AZ-1049", clientIdx: 8, carIdx: 8, status: "issued", daysAgo: 1, post: "Пост 2", master: staff.master, mechanic: mech[0], complaints: "Гул спереди при повороте", diagnosis: "Износ ступичного подшипника", works: [svc("Замена ступичного подшипника", 3400, { status: "done" })], partItems: [{ sku: "ART-1017", qty: 1, consumed: true }], paymentsList: [{ amount: 3400 + 4200 }] }),
  ]);

  // active orders in every stage
  const [ordReady, , , , ordApproval] = await Promise.all([
  makeOrderAuto({ number: "AZ-1058", clientIdx: 0, carIdx: 0, status: "ready", daysAgo: 0, post: "Пост 1", master: staff.master, mechanic: mech[0], complaints: "Тот же стук, проверить ещё раз", diagnosis: "Стойки заменены, тест-драйв пройден", works: [svc("Диагностика ходовой части", 1500, { status: "done" }), svc("Замена стоек стабилизатора", 1800, { status: "done" })], partItems: [{ sku: "ART-1014", qty: 2, consumed: true }], paymentsList: [{ amount: 3000, type: "prepayment" }] }),
  makeOrderAuto({ number: "AZ-1057", clientIdx: 9, carIdx: 9, status: "qc", daysAgo: 0, post: "Пост 2", master: staff.master, mechanic: mech[1], complaints: "Сцепление ведёт, передачи включаются с хрустом", diagnosis: "Износ диска сцепления", works: [svc("Замена сцепления", 9500, { status: "done" })], partItems: [{ sku: "ART-1029", qty: 1, consumed: true }], paymentsList: [{ amount: 5000, type: "prepayment" }] }),
  makeOrderAuto({ number: "AZ-1056", clientIdx: 10, carIdx: 10, status: "repair", daysAgo: 0, post: "Пост 3", master: staff.master, mechanic: mech[2], complaints: "Течёт антифриз", diagnosis: "Трещина в радиаторе", works: [svc("Замена амортизаторов (пара)", 5200, { status: "active" }), svc("Диагностика ходовой части", 1500, { status: "done" })], partItems: [{ sku: "ART-1025", qty: 1 }], paymentsList: [] }),
  makeOrderAuto({ number: "AZ-1055", clientIdx: 11, carIdx: 11, status: "repair", daysAgo: 1, post: "Пост 1", master: staff.master, mechanic: mech[0], complaints: "Машина не заводится с утра", diagnosis: "Сгорел стартер", works: [svc("Замена аккумулятора с проверкой генератора", 1200, { status: "done" }), svc("Компьютерная диагностика", 2000, { status: "pending" })], partItems: [{ sku: "ART-1034", qty: 1 }], paymentsList: [{ amount: 2000, type: "prepayment" }] }),
  makeOrderAuto({ number: "AZ-1054", clientIdx: 12, carIdx: 12, status: "parts_wait", daysAgo: 1, post: "Пост 2", master: staff.master, mechanic: mech[1], complaints: "Гул и люфт руля", diagnosis: "Требуется рулевая рейка", works: [svc("Диагностика ходовой части", 1500, { status: "done" })], partItems: [{ sku: "ART-1037", qty: 1 }], paymentsList: [] }),
  makeOrderAuto({ number: "AZ-1053", clientIdx: 1, carIdx: 1, status: "approval_wait", daysAgo: 0, post: "Пост 2", master: staff.master, mechanic: mech[1], complaints: "Скрип при торможении + ТО", diagnosis: "Колодки изношены на 80%, диски в норме", works: [svc("Плановое ТО (масло, фильтры, свечи)", 6500, { status: "done" })], partItems: [{ sku: "ART-1001", qty: 1, consumed: true }], paymentsList: [{ amount: 6500, type: "prepayment" }] }),
  ]);
  await sql`INSERT INTO auto_approvals (order_id, title, reason, price, part_id, part_qty, status)
    VALUES (${ordApproval}, ${"Замена передних тормозных колодок"}, ${"Толщина фрикционного слоя 2 мм — критический износ, диски ещё послужат"}, ${2200}, ${partRow("ART-1009").id}, 1, 'pending')`;
  await Promise.all([
  makeOrderAuto({ number: "AZ-1052", clientIdx: 13, carIdx: 13, status: "diagnosis", daysAgo: 0, post: "Подъёмник 1", master: staff.master, mechanic: mech[2], complaints: "Плавающие обороты на холостых", works: [svc("Компьютерная диагностика", 2000, { status: "active" })], partItems: [], paymentsList: [] }),
  makeOrderAuto({ number: "AZ-1051", clientIdx: 14, carIdx: 14, status: "accepted", daysAgo: 0, post: "Пост 3", master: staff.master, mechanic: mech[0], complaints: "Плановое ТО по пробегу", works: [], partItems: [], paymentsList: [] }),
  makeOrderAuto({ number: "AZ-1050", clientIdx: 15, carIdx: 15, status: "new", daysAgo: 0, post: "", master: staff.master, mechanic: mech[1], complaints: "Записался через приложение — гул при разгоне", works: [], partItems: [], paymentsList: [] }),
  ]);

  // appointments: upcoming + today's
  const apptDefs = [
    [0, 0, "Диагностика ходовой части", inDaysISO(0, 10), 45, "Пост 1", staff.master, "confirmed", "Стук справа спереди"],
    [1, 1, "Замена масла ДВС с фильтром", inDaysISO(0, 13), 40, "Пост 2", staff.master, "confirmed", "ТО по пробегу"],
    [2, 2, "Замена тормозных колодок (перед)", inDaysISO(0, 16), 60, "Пост 1", staff.master, "pending", "Скрип при торможении"],
    [3, 3, "Развал-схождение 3D", inDaysISO(1, 10), 60, "Пост 3", staff.master, "pending", "После замены стоек"],
    [4, 4, "Компьютерная диагностика", inDaysISO(1, 12), 40, "Пост 2", staff.master, "pending", "Плавает стрелка тахометра"],
    [5, 5, "Замена аккумулятора с проверкой генератора", inDaysISO(2, 11), 30, "Пост 1", staff.master, "confirmed", ""],
    [6, 6, "Шиномонтаж комплект", inDaysISO(2, 15), 50, "Пост 3", staff.master, "pending", "Сезонная замена"],
    [7, 7, "Плановое ТО (масло, фильтры, свечи)", inDaysISO(3, 10), 120, "Пост 2", staff.master, "pending", "Пробег 45000"],
    [8, 8, "Замена ступичного подшипника", inDaysISO(3, 14), 90, "Подъёмник 1", staff.master, "confirmed", "Гул при повороте налево"],
    [9, 9, "Заправка и диагностика кондиционера", inDaysISO(4, 12), 50, "Пост 1", null, "pending", ""],
  ];
  await Promise.all(apptDefs.map(([ci, cari, service, starts, dur, post, masterId, status, comment]) =>
    sql`INSERT INTO auto_appointments (business_id, client_id, car_id, service_name, starts_at, duration_min, post, master_id, status, comment)
      VALUES (${bid}, ${clients[ci].id}, ${cars[cari].id}, ${service}, ${starts}, ${dur}, ${post}, ${masterId}, ${status}, ${comment})`
  ));

  // purchases
  async function makePurchaseA(number, supplierIdx, status, daysAgo, items, expectedInDays = null) {
    const [po] = await sql`INSERT INTO auto_purchase_orders (business_id, supplier_id, number, status, total, expected_at, created_by, created_at)
      VALUES (${bid}, ${supplierIds[supplierIdx]}, ${number}, ${status}, 0, ${expectedInDays != null ? inDaysISO(expectedInDays, 12) : null}, ${staff.warehouse}, ${daysAgoISO(daysAgo)}) RETURNING id`;
    let total = 0;
    await Promise.all(items.map(async (it) => {
      const prow = partRow(it.sku); const g = partGen(it.sku);
      const price = it.price || g.purchasePrice;
      total += price * it.qty;
      await sql`INSERT INTO auto_purchase_items (purchase_order_id, part_id, qty, price) VALUES (${po.id}, ${prow.id}, ${it.qty}, ${price})`;
      if (status === "received") {
        await sql`INSERT INTO auto_movements (business_id, part_id, type, qty, reserved_delta, note, actor, created_at)
          VALUES (${bid}, ${prow.id}, 'receive', ${it.qty}, 0, ${"Поставка " + number}, ${"Дмитрий Ким"}, ${daysAgoISO(Math.max(0, daysAgo - 1), 10)})`;
      }
    }));
    await sql`UPDATE auto_purchase_orders SET total = ${Math.round(total)} WHERE id = ${po.id}`;
  }
  await Promise.all([
  makePurchaseA("ZP-301", 0, "received", 6, [{ sku: "ART-1001", qty: 12 }, { sku: "ART-1005", qty: 20 }]),
  makePurchaseA("ZP-302", 3, "received", 4, [{ sku: "ART-1009", qty: 10 }, { sku: "ART-1010", qty: 8 }]),
  makePurchaseA("ZP-303", 1, "transit", 1, [{ sku: "ART-1037", qty: 1 }, { sku: "ART-1015", qty: 6 }], 2),
  makePurchaseA("ZP-304", 4, "confirmed", 0, [{ sku: "ART-1032", qty: 6 }, { sku: "ART-1021", qty: 10 }], 1),
  makePurchaseA("ZP-305", 2, "sent", 0, [{ sku: "ART-1002", qty: 8 }, { sku: "ART-1003", qty: 10 }], 3),
  makePurchaseA("ZP-306", 5, "draft", 0, [{ sku: "ART-1023", qty: 3 }]),
  makePurchaseA("ZP-307", 6, "received", 9, [{ sku: "ART-1029", qty: 2 }, { sku: "ART-1030", qty: 1 }]),
  makePurchaseA("ZP-308", 7, "cancelled", 5, [{ sku: "ART-1035", qty: 2 }])
  ]);

  const notifDefs = [
    ["admin", "appt_new", "Новая запись на сегодня 16:00", "Клиент Сергей Петров записался: замена тормозных колодок.", 35],
    ["master", "approval_wait", "AZ-1053 ждёт согласования клиента", "Анна Соколова должна подтвердить замену колодок.", 50],
    ["client", "approval_pending", "Требуется ваше согласование", "Мастер предлагает заменить передние тормозные колодки: 4 800 ₽ с запчастями.", 48],
    ["warehouse", "stock_low", "Низкий остаток: рейка рулевая", "Остаток 2 шт при минимуме 1 — поставка ZP-303 уже в пути.", 70],
    ["owner", "qc_wait", "AZ-1057 на контроле качества", "Механик завершил замену сцепления — нужен контроль мастера.", 20],
    ["mechanic", "task_new", "Новое задание: AZ-1052", "Диагностика плавающих оборотов, Пост «Подъёмник 1».", 15],
  ];
  const staffByKey = { owner: staff.owner, manager: staff.manager, admin: staff.admin, master: staff.master, mechanic: mech[0], warehouse: staff.warehouse };
  await Promise.all(notifDefs.map(([key, type, title, body, m]) => key === "client"
    ? sql`INSERT INTO auto_notifications (business_id, client_id, type, title, body, created_at) VALUES (${bid}, ${clients[1].id}, ${type}, ${title}, ${body}, ${minsAgoISO(m)})`
    : sql`INSERT INTO auto_notifications (business_id, staff_id, type, title, body, created_at) VALUES (${bid}, ${staffByKey[key]}, ${type}, ${title}, ${body}, ${minsAgoISO(m)})`
  ));
  await Promise.all([
    addActivityA(sql, bid, { name: "Игорь Санин", role: "mechanic" }, "AZ-1058: автомобиль готов к выдаче"),
    addActivityA(sql, bid, { name: "Сергей Петров", role: "master" }, "AZ-1053: отправлено согласование клиенту"),
    addActivityA(sql, bid, { name: "Анна Соколова", role: "admin" }, "Новая запись на 16:00 подтверждена"),
  ]);
  return bid;
}

const _bizCache = new Map();
export async function ensureAuto(sql, workspaceId) {
  const _cachedBiz = _bizCache.get(workspaceId);
  if (_cachedBiz) return _cachedBiz;
  await ensureAutoSchema(sql);
  const [found] = await sql`SELECT * FROM auto_businesses WHERE workspace_id = ${workspaceId}`;
  if (found) {
    const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM auto_parts WHERE business_id = ${found.id}`;
    if (cnt && cnt.c === 0) await sql`DELETE FROM auto_businesses WHERE id = ${found.id}`;
    else { _bizCache.set(workspaceId, found); return found; }
  }
  try {
    const id = await seedAuto(sql, workspaceId);
    const [row] = await sql`SELECT * FROM auto_businesses WHERE id = ${id}`;
    _bizCache.set(workspaceId, row);
    return row;
  } catch (e) {
    try {
      const [again] = await sql`SELECT * FROM auto_businesses WHERE workspace_id = ${workspaceId}`;
      if (again) await sql`DELETE FROM auto_businesses WHERE id = ${again.id}`;
    } catch { /* ignore cleanup errors */ }
    throw e;
  }
}

export async function resetAuto(sql, workspaceId) {
  _bizCache.delete(workspaceId);
  await sql`DELETE FROM auto_businesses WHERE workspace_id = ${workspaceId}`;
  return ensureAuto(sql, workspaceId);
}

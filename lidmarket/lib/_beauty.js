// BEAUTY (salon) core: schema + demo seed for ÉLAN BEAUTY STUDIO.
// Tables are prefixed bty_ and isolated per workspace like the other products.
import { notify, track } from "./_db.js";

export const BEAUTY_ROLES = ["owner", "manager", "admin", "master", "cashier", "warehouse", "client"];
export const BEAUTY_ROLE_LABELS = {
  owner: "Владелец", manager: "Управляющий", admin: "Администратор",
  master: "Мастер", cashier: "Кассир", warehouse: "Кладовщик", client: "Клиент",
};
export const APPT_STATUSES = ["new", "confirmed", "arrived", "in_progress", "done", "cancelled", "no_show"];

const num = (v) => Number(v || 0);
function daysAgoISO(days, hour = 12) {
  const d = new Date(); d.setDate(d.getDate() - days); d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}
function inDaysISO(days, hour = 12, min = 0) {
  const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, min, 0, 0);
  return d.toISOString();
}
function minsAgoISO(m) { return new Date(Date.now() - m * 60000).toISOString(); }

// ---------- catalog definitions ----------
const MASTER_CATS = {
  hair: ["Парикмахерские услуги", "Окрашивание волос"],
  nails: ["Маникюр", "Педикюр"],
  brows: ["Брови", "Ресницы"],
  cosmo: ["Косметология", "Уход за лицом", "Массаж", "Эстетика"],
};

export function genBeautyServices() {
  // [name, category, price, durationMin, description, materials[[sku,qty]]]
  const S = [
    ["Женская стрижка с укладкой", "Парикмахерские услуги", 3500, 60, "Мытьё головы, стрижка по форме, укладка феном", [["BT-105", 0.05]]],
    ["Мужская стрижка", "Парикмахерские услуги", 2200, 45, "Классика и современные техники, укладка", [["BT-105", 0.04]]],
    ["Укладка на брашинг", "Парикмахерские услуги", 2000, 45, "Объёмная укладка с термозащитой", [["BT-108", 0.03]]],
    ["Вечерняя причёска", "Парикмахерские услуги", 4500, 90, "Высокая причёска, локоны, фиксация", [["BT-108", 0.05], ["BT-109", 0.02]]],
    ["Детская стрижка", "Парикмахерские услуги", 1500, 40, "Бережно и быстро, до 10 лет", [["BT-105", 0.03]]],
    ["Окрашивание корней", "Окрашивание волос", 5500, 90, "Краситель премиум-класса, тонирование по длине", [["BT-101", 0.06], ["BT-102", 0.06]]],
    ["Полное окрашивание", "Окрашивание волос", 8500, 150, "Вся длина, уход и укладка включены", [["BT-101", 0.12], ["BT-102", 0.12], ["BT-109", 0.04]]],
    ["Балаяж / шатуш", "Окрашивание волос", 12000, 180, "Растяжка цвета, 3 этапа, тонирование", [["BT-101", 0.1], ["BT-103", 0.08], ["BT-102", 0.06]]],
    ["Тонирование волос", "Окрашивание волос", 3500, 60, "Безаммиачный краситель, блеск и плотность цвета", [["BT-104", 0.07]]],
    ["Мелирование", "Окрашивание волос", 9000, 150, "Классическое мелирование по всей голове", [["BT-103", 0.09], ["BT-102", 0.05]]],
    ["Маникюр классический", "Маникюр", 1800, 60, "Обработка кутикулы, форма, покрытие обычным лаком", [["BT-115", 0.02]]],
    ["Покрытие гель-лак", "Маникюр", 2500, 75, "Выравнивание базы, дизайн на выбор", [["BT-110", 0.03], ["BT-111", 0.02]]],
    ["Снятие и ремонт ногтя", "Маникюр", 1200, 40, "Снятие покрытия, восстановление пластины", [["BT-113", 0.01]]],
    ["Наращивание ногтей", "Маникюр", 4200, 120, "Гелевое наращивание, коррекция формы", [["BT-114", 0.05]]],
    ["Педикюр классический", "Педикюр", 2400, 60, "Смягчение, обработка стоп, ногти", [["BT-115", 0.05]]],
    ["SPA-педикюр", "Педикюр", 3400, 75, "Ванночка, скраб, массаж стоп, покрытие", [["BT-115", 0.06], ["BT-112", 0.03]]],
    ["Коррекция бровей", "Брови", 1200, 30, "Форма по архитектуре лица, воск/пинцет", [["BT-135", 0.01]]],
    ["Окрашивание бровей", "Брови", 1500, 30, "Хна или краска, подбор оттенка", [["BT-122", 0.02]]],
    ["Ламинирование бровей", "Брови", 2800, 50, "Укладка волосков на срок до 6 недель", [["BT-123", 0.03]]],
    ["Наращивание ресниц (классика)", "Ресницы", 4500, 120, "Поресничная техника, натуральный эффект", [["BT-126", 0.04], ["BT-127", 0.02]]],
    ["Наращивание ресниц 2D", "Ресницы", 5500, 140, "Двойной объём, изгибы на выбор", [["BT-126", 0.05], ["BT-127", 0.02]]],
    ["Ламинирование ресниц", "Ресницы", 3200, 60, "Изгиб, питание кератином, окрашивание", [["BT-124", 0.03]]],
    ["Снятие ресниц", "Ресницы", 900, 30, "Бережное снятие без потери своих ресниц", [["BT-125", 0.02]]],
    ["Чистка лица комбинированная", "Косметология", 3800, 75, "Ультразвук + ручная чистка, маска по типу кожи", [["BT-128", 0.06], ["BT-129", 0.04]]],
    ["Пилинг миндальный", "Косметология", 4200, 60, "Деликатное обновление, выравнивание тона", [["BT-130", 0.05]]],
    ["Увлажняющая процедура", "Косметология", 4500, 60, "Сыворотки и альгинатная маска, лифтинг-эффект", [["BT-131", 0.05], ["BT-132", 0.03]]],
    ["Массаж лица скульптурный", "Уход за лицом", 2500, 40, "Гуаша и ручные техники, дренаж", [["BT-132", 0.02]]],
    ["Уход премиум «Сияние»", "Уход за лицом", 5200, 70, "Комплекс: очищение, массаж, маска, крем", [["BT-131", 0.04], ["BT-132", 0.04], ["BT-132", 0.02]]],
    ["Классический массаж тела", "Массаж", 3500, 60, "Спина и воротниковая зона, масло премиум", [["BT-133", 0.05]]],
    ["Антицеллюлитный массаж", "Массаж", 4200, 60, "Интенсивные техники, обертывание в подарок", [["BT-133", 0.06], ["BT-134", 0.04]]],
    ["Депиляция воском (ноги)", "Эстетика", 1800, 45, "Тёплый воск, успокаивающий лосьон", [["BT-135", 0.08]]],
    ["Шугаринг подмышки", "Эстетика", 2000, 50, "Сахарная паста, гипоаллергенно", [["BT-136", 0.06]]],
    ["Перманентный макияж бровей", "Эстетика", 9000, 120, "Пудровое напыление, коррекция через месяц", [["BT-137", 0.02], ["BT-138", 0.01]]],
    ["Уход за волосами «Кератин»", "Парикмахерские услуги", 9500, 150, "Восстановление кератином, блеск до 4 месяцев", [["BT-106", 0.12], ["BT-105", 0.05]]],
    ["Окрашивание «AirTouch»", "Окрашивание волос", 14000, 210, "Сложное окрашивание с пропуском прядей", [["BT-101", 0.11], ["BT-103", 0.09], ["BT-102", 0.07]]],
  ];
  return S.map(([name, category, price, duration, description, materials], i) => ({
    name, category, price, duration, description, materials, seq: i,
  }));
}

export function genBeautyParts() {
  // [name, category, brand, unit, purchasePrice, minQty, qty]
  const defs = [
    ["Краситель Wella Koleston 6/0", "Краски", "Wella", "шт", 620, 4, 26],
    ["Оксидант 6% 1000 мл", "Оксиданты", "Wella", "л", 540, 3, 14],
    ["Порошок обесцвечивающий Blondor", "Краски", "Wella", "шт", 890, 3, 11],
    ["Тонирующий краситель Color Touch", "Краски", "Wella", "шт", 580, 4, 19],
    ["Шампунь Fusion 250 мл", "Шампуни", "Wella", "шт", 720, 6, 24],
    ["Маска Keratin Restore 150 мл", "Маски", "Kérastase", "шт", 1450, 4, 16],
    ["Сыворотка для кончиков волос", "Уходовые средства", "Kérastase", "шт", 1680, 3, 2],
    ["Термозащитный спрей", "Уходовые средства", "CHI", "шт", 940, 5, 21],
    ["Двухфазный спрей-кондиционер", "Уходовые средства", "Estel", "шт", 420, 6, 30],
    ["Гель-лак Luxio Ballet", "Гель-лаки", "Luxio", "шт", 1150, 5, 18],
    ["База для гель-лака Rubber", "Гель-лаки", "Uno", "шт", 480, 8, 42],
    ["Топ без липкого слоя", "Гель-лаки", "Uno", "шт", 520, 8, 44],
    ["Ремувер для гель-лака", "Гель-лаки", "Elite", "шт", 260, 4, 15],
    ["Типсы для наращивания", "Гель-лаки", "Irisk", "наб", 380, 6, 27],
    ["Пилки абразив 180/240", "Инструменты", "MP", "шт", 45, 40, 220],
    ["Баф для шлифовки", "Инструменты", "MP", "шт", 60, 30, 160],
    ["Кисть для дизайна №0", "Инструменты", "Roubloff", "шт", 340, 3, 12],
    ["Фольга для депиляции", "Одноразовые материалы", "LP", "наб", 180, 10, 64],
    ["Шпатели деревянные (100 шт)", "Одноразовые материалы", "LP", "уп", 230, 8, 38],
    ["Перчатки нитриловые M (100 шт)", "Одноразовые материалы", "Medpack", "уп", 520, 10, 52],
    ["Простыни одноразовые (20 шт)", "Одноразовые материалы", "Medpack", "уп", 340, 8, 41],
    ["Краска для бровей Levissime", "Уходовые средства", "Levissime", "шт", 390, 5, 23],
    ["Состав для ламинирования бровей", "Уходовые средства", "Sexy", "наб", 610, 4, 9],
    ["Состав для ламинирования ресниц", "Уходовые средства", "Sexy", "наб", 640, 4, 13],
    ["Ремувер для ресниц кремовый", "Уходовые средства", "Lovely", "шт", 450, 3, 17],
    ["Ресницы Premium C 0.07 mix", "Уходовые средства", "Lovely", "наб", 980, 4, 1],
    ["Клей для ресниц Elite", "Уходовые средства", "Lovely", "шт", 760, 3, 8],
    ["Гель очищающий для чистки лица", "Уходовые средства", "Christina", "шт", 820, 4, 15],
    ["Маска альгинатная Comfort", "Уходовые средства", "Christina", "шт", 540, 5, 22],
    ["Пилинг миндальный 30%", "Уходовые средства", "MedicControlPeel", "шт", 1240, 3, 10],
    ["Сыворотка увлажняющая HA", "Уходовые средства", "MedicControlPeel", "шт", 1580, 3, 12],
    ["Крем для лица Hydra", "Уходовые средства", "Christina", "шт", 1120, 4, 18],
    ["Массажное масло Almond", "Уходовые средства", "Thalion", "л", 890, 3, 9],
    ["Обертывание антицеллюлитное", "Уходовые средства", "Thalion", "шт", 670, 4, 14],
    ["Воск для депиляции Warm", "Уходовые средства", "Cristaline", "шт", 480, 6, 26],
    ["Сахарная паста Soft 600 г", "Уходовые средства", "Cristaline", "шт", 720, 5, 17],
    ["Пигмент для перманента Brown", "Уходовые средства", "AS Company", "шт", 1350, 2, 6],
    ["Анестезия аппликационная", "Уходовые средства", "SKIN PRO", "шт", 290, 6, 33],
    ["Кондиционер Nutri-Oil", "Уходовые средства", "L'Oréal", "шт", 660, 5, 2],
    ["Крем для рук с кератином", "Косметика для продажи", "Yves Rocher", "шт", 380, 10, 48],
    ["Масло для кутикулы", "Косметика для продажи", "Masura", "шт", 350, 10, 55],
    ["Помада сатиновая Velvet", "Косметика для продажи", "Miss Tais", "шт", 620, 8, 36],
    ["Тушь для ресниц Volume", "Косметика для продажи", "Vivienne Sabo", "шт", 540, 8, 29],
    ["Парфюмерная вода 50 мл", "Косметика для продажи", "Escentric", "шт", 3900, 3, 11],
    ["Сыворотка для лица Vitamin C", "Косметика для продажи", "Mixit", "шт", 890, 6, 21],
    ["Маска тканевая увлажняющая", "Косметика для продажи", "Mixit", "шт", 140, 20, 120],
    ["Скраб для тела Coconut", "Косметика для продажи", "Mixit", "шт", 460, 8, 34],
    ["Масло для волос Argan", "Косметика для продажи", "Kapous", "шт", 720, 6, 25],
    ["Шампунь для объёма 300 мл", "Косметика для продажи", "Kapous", "шт", 520, 8, 31],
    ["Пена для укладки Strong", "Косметика для продажи", "Kapous", "шт", 440, 8, 28],
    ["Лак для волос экстрафиксации", "Косметика для продажи", "Tahe", "шт", 580, 8, 39],
    ["Крем для лица антивозрастной", "Косметика для продажи", "La Roche", "шт", 1650, 4, 14],
    ["Солнцезащитный крем SPF50", "Косметика для продажи", "La Roche", "шт", 1180, 5, 19],
    ["Мицеллярная вода 400 мл", "Косметика для продажи", "La Roche", "шт", 760, 6, 23],
    ["Патчи для глаз гидрогелевые", "Косметика для продажи", "Mixit", "уп", 640, 6, 17],
    ["Набор кистей для макияжа", "Инструменты", "Manly Pro", "наб", 2400, 2, 7],
    ["Щипцы для завивки 25 мм", "Инструменты", "BaByliss", "шт", 3200, 1, 4],
    ["Фен профессиональный 2200W", "Инструменты", "BaByliss", "шт", 5400, 1, 3],
    ["Пряди для AirTouch (фольга)", "Одноразовые материалы", "LP", "наб", 210, 10, 58],
    ["Ватные диски (упаковка)", "Одноразовые материалы", "Medpack", "уп", 120, 20, 140],
  ];
  const locations = ["Стеллаж A", "Стеллаж B", "Стеллаж C", "Холодильник", "Витрина"];
  return defs.map(([name, category, brand, unit, price, minQty, qty], i) => ({
    sku: "BT-" + (101 + i), barcode: "4607" + String(100000 + i * 137).padStart(6, "0"),
    name, category, brand, unit, purchasePrice: price,
    salePrice: Math.round(price * (category === "Косметика для продажи" ? 1.55 : 1.3)),
    minQty, qty, location: locations[i % locations.length], seq: i,
  }));
}

// ---------- schema ----------
let schemaPromise = null;
export function ensureBeautySchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS bty_businesses (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'ÉLAN BEAUTY STUDIO', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_clients (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
        birthday TEXT NOT NULL DEFAULT '', discount_pct INT NOT NULL DEFAULT 0, bonus_balance INT NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_staff (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        role TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#8C6D5A',
        client_id BIGINT, specialization TEXT NOT NULL DEFAULT '', commission_pct INT NOT NULL DEFAULT 0,
        cats TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`DO $$ BEGIN ALTER TABLE bty_staff ADD CONSTRAINT bty_staff_client_fk FOREIGN KEY (client_id) REFERENCES bty_clients(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object THEN NULL; END $$`;
      await sql`CREATE TABLE IF NOT EXISTS bty_services (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', price NUMERIC NOT NULL DEFAULT 0,
        duration_min INT NOT NULL DEFAULT 60, description TEXT NOT NULL DEFAULT '',
        materials TEXT NOT NULL DEFAULT '[]', active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_suppliers (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL, contact_person TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '', delivery_days INT NOT NULL DEFAULT 3, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_parts (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        sku TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'шт',
        qty NUMERIC NOT NULL DEFAULT 0, min_qty NUMERIC NOT NULL DEFAULT 0,
        purchase_price NUMERIC NOT NULL DEFAULT 0, sale_price NUMERIC NOT NULL DEFAULT 0,
        supplier_id BIGINT REFERENCES bty_suppliers(id) ON DELETE SET NULL,
        location TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (business_id, sku))`;
      await sql`CREATE TABLE IF NOT EXISTS bty_appointments (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        client_id BIGINT NOT NULL REFERENCES bty_clients(id) ON DELETE CASCADE,
        service_id BIGINT REFERENCES bty_services(id) ON DELETE SET NULL,
        master_id BIGINT REFERENCES bty_staff(id) ON DELETE SET NULL,
        starts_at TIMESTAMPTZ NOT NULL, duration_min INT NOT NULL DEFAULT 60, price NUMERIC NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'new', comment TEXT NOT NULL DEFAULT '', prepayment NUMERIC NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_payments (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        appointment_id BIGINT REFERENCES bty_appointments(id) ON DELETE CASCADE,
        part_id BIGINT REFERENCES bty_parts(id) ON DELETE SET NULL,
        client_id BIGINT REFERENCES bty_clients(id) ON DELETE SET NULL,
        master_id BIGINT REFERENCES bty_staff(id) ON DELETE SET NULL,
        amount NUMERIC NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'card',
        type TEXT NOT NULL DEFAULT 'service', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_purchase_orders (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        supplier_id BIGINT REFERENCES bty_suppliers(id) ON DELETE SET NULL,
        number TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', total NUMERIC NOT NULL DEFAULT 0,
        expected_at TIMESTAMPTZ, created_by BIGINT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_purchase_items (
        id BIGSERIAL PRIMARY KEY, purchase_order_id BIGINT NOT NULL REFERENCES bty_purchase_orders(id) ON DELETE CASCADE,
        part_id BIGINT REFERENCES bty_parts(id) ON DELETE SET NULL, qty NUMERIC NOT NULL DEFAULT 1, price NUMERIC NOT NULL DEFAULT 0)`;
      await sql`CREATE TABLE IF NOT EXISTS bty_movements (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        part_id BIGINT REFERENCES bty_parts(id) ON DELETE SET NULL,
        appointment_id BIGINT REFERENCES bty_appointments(id) ON DELETE SET NULL,
        type TEXT NOT NULL, qty NUMERIC NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_appt_materials (
        id BIGSERIAL PRIMARY KEY, appointment_id BIGINT NOT NULL REFERENCES bty_appointments(id) ON DELETE CASCADE,
        part_id BIGINT REFERENCES bty_parts(id) ON DELETE SET NULL, name TEXT NOT NULL DEFAULT '',
        qty NUMERIC NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_notifications (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        staff_id BIGINT REFERENCES bty_staff(id) ON DELETE CASCADE,
        client_id BIGINT REFERENCES bty_clients(id) ON DELETE CASCADE,
        type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
        is_read BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS bty_activity (
        id BIGSERIAL PRIMARY KEY, business_id BIGINT NOT NULL REFERENCES bty_businesses(id) ON DELETE CASCADE,
        actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS idx_bty_appt_time ON bty_appointments(business_id, starts_at)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_bty_pay_created ON bty_payments(business_id, created_at)`;
    })().catch((e) => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

// ---------- helpers ----------
export async function getStaffForRoleB(sql, businessId, role) {
  const [row] = await sql`SELECT * FROM bty_staff WHERE business_id = ${businessId} AND role = ${role} ORDER BY id LIMIT 1`;
  return row || null;
}
export async function addActivityB(sql, businessId, staffRow, text) {
  await sql`INSERT INTO bty_activity (business_id, actor_name, actor_role, text) VALUES (${businessId}, ${staffRow ? staffRow.name : ""}, ${staffRow ? BEAUTY_ROLE_LABELS[staffRow.role] || staffRow.role : ""}, ${text})`;
}
export async function notifyStaffB(sql, businessId, role, type, title, body) {
  const staffRow = await getStaffForRoleB(sql, businessId, role);
  if (staffRow) await sql`INSERT INTO bty_notifications (business_id, staff_id, type, title, body) VALUES (${businessId}, ${staffRow.id}, ${type}, ${title}, ${body})`;
}
export async function notifyClientB(sql, businessId, clientId, type, title, body) {
  if (clientId) await sql`INSERT INTO bty_notifications (business_id, client_id, type, title, body) VALUES (${businessId}, ${clientId}, ${type}, ${title}, ${body})`;
}
export async function trackB(sql, workspaceId, event, meta) {
  try { await track(sql, null, workspaceId, event, "beauty", meta || {}); } catch { /* analytics is optional */ }
}

// ---------- seed ----------
export async function seedBeauty(sql, workspaceId) {
  const [biz] = await sql`INSERT INTO bty_businesses (workspace_id, name) VALUES (${workspaceId}, ${"ÉLAN BEAUTY STUDIO"}) RETURNING id`;
  const bid = biz.id;

  const supplierDefs = [
    ["Wella Professionals", "Ольга Санина", "+7 495 120-45-21", "wella@elan-beauty.ru", 3],
    ["L'Oréal Professionnel", "Максим Орлов", "+7 495 980-11-34", "loreal@elan-beauty.ru", 4],
    ["Kérastase Москва", "Инна Ковалёва", "+7 495 725-90-18", "kerastase@elan-beauty.ru", 5],
    ["Christina Beauty", "Тимур Галеев", "+7 985 210-77-02", "christina@elan-beauty.ru", 4],
    ["Luxio & Uno", "Дарья Миронова", "+7 903 455-18-90", "luxio@elan-beauty.ru", 2],
    ["Lovely Lashes", "Екатерина Власова", "+7 916 300-24-61", "lovely@elan-beauty.ru", 3],
    ["Cristaline Wax", "Сергей Петров", "+7 929 610-53-44", "cristaline@elan-beauty.ru", 5],
    ["Mixit Wholesale", "Анна Соколова", "+7 495 640-72-19", "mixit@elan-beauty.ru", 3],
    ["Kapous Studio", "Юлия Орлова", "+7 985 880-14-27", "kapous@elan-beauty.ru", 4],
    ["Medpack Supplies", "Никита Волков", "+7 916 725-08-53", "medpack@elan-beauty.ru", 2],
  ];
  const supplierIds = (await Promise.all(supplierDefs.map(async ([name, contact, phone, email, days]) => {
    const [row] = await sql`INSERT INTO bty_suppliers (business_id, name, contact_person, phone, email, delivery_days) VALUES (${bid}, ${name}, ${contact}, ${phone}, ${email}, ${days}) RETURNING id`;
    return row.id;
  })));

  const firstNames = ["Елена", "Анна", "Мария", "Ольга", "Наталья", "Татьяна", "Юлия", "Дарья", "Ксения", "Анастасия", "Виктория", "Полина", "София", "Милана", "Алина", "Вероника", "Людмила", "Галина", "Ирина", "Светлана", "Евгения", "Оксана", "Валерия", "Марина", "Нина", "Лариса", "Надежда", "Вера", "Жанна", "Рита", "Агата", "Элина", "Кира", "Маргарита", "Ульяна", "Снежана", "Тамара", "Инна", "Алла", "Лидия"];
  const lastNames = ["Ковалёва", "Соколова", "Лебедева", "Морозова", "Волкова", "Зайцева", "Смирнова", "Попова", "Орлова", "Козлова", "Новикова", "Петрова", "Васильева", "Фёдорова", "Михайлова", "Андреева", "Макарова", "Никитина", "Захарова", "Сорокина", "Беляева", "Гусева", "Тарасова", "Маслова", "Комарова", "Орлова", "Киселёва", "Фролова", "Егорова", "Панфилова"];
  const clients = await Promise.all(firstNames.map(async (fn, i) => {
    const name = fn + " " + lastNames[i % lastNames.length];
    const phone = "+7 9" + String(10 + (i * 37) % 89) + " " + String(100 + (i * 13) % 899) + "-" + String(10 + (i * 7) % 89) + "-" + String(10 + (i * 11) % 89);
    const disc = i % 5 === 0 ? 10 : i % 5 === 1 ? 5 : 0;
    const [row] = await sql`INSERT INTO bty_clients (business_id, name, phone, email, birthday, discount_pct, bonus_balance, notes, created_at)
      VALUES (${bid}, ${name}, ${phone}, ${"client" + i + "@mail.ru"}, ${"1990-" + String(1 + i % 12).padStart(2, "0") + "-" + String(1 + i % 27).padStart(2, "0")}, ${disc}, ${i * 37 % 900}, ${i % 3 ? "" : "Предпочитает утреннее время"}, ${daysAgoISO(200 - i * 4, 11)}) RETURNING id`;
    return { id: row.id, name };
  }));

  const staffDefs = [
    ["owner", "Александра Рено", "#8C6D5A", null, "Владелец сети", 0, ""],
    ["manager", "Игорь Санин", "#5B7A99", null, "Управляющий студией", 0, ""],
    ["admin", "Ольга Миронова", "#C08A5C", null, "Администратор", 0, ""],
    ["admin", "Наталья Ким", "#7A8B4F", null, "Администратор / касса", 0, ""],
    ["master", "Анна Соколова", "#C75B39", null, "Парикмахер-стилист", 40, MASTER_CATS.hair.join(",")],
    ["master", "Мария Левицкая", "#8C4A6E", null, "Колорист", 38, MASTER_CATS.hair.join(",")],
    ["master", "Юлия Орлова", "#3E8E7E", null, "Мастер маникюра и педикюра", 35, MASTER_CATS.nails.join(",")],
    ["master", "Екатерина Власова", "#6B5CA5", null, "Косметолог-эстетист", 42, MASTER_CATS.cosmo.join(",")],
    ["master", "Дарья Миронова", "#B35B7A", null, "Бровист / лешмейкер", 36, MASTER_CATS.brows.join(",") + "," + MASTER_CATS.cosmo.join(",")],
    ["cashier", "Дмитрий Лис", "#4E7A6A", null, "Кассир", 0, ""],
    ["warehouse", "Тимур Галеев", "#6B7C59", null, "Кладовщик", 0, ""],
    ["client", "Елена Ковалёва", "#C08A5C", clients[0].id, "Клиент студии", 0, ""],
  ];
  const staff = {};
  const staffRows = await Promise.all(staffDefs.map(async ([role, name, color, custId, spec, comm, cats]) => {
    const [row] = await sql`INSERT INTO bty_staff (business_id, role, name, color, client_id, specialization, commission_pct, cats)
      VALUES (${bid}, ${role}, ${name}, ${color}, ${custId}, ${spec}, ${comm}, ${cats}) RETURNING id`;
    return { id: row.id, role, name };
  }));
  staffRows.forEach((r, i) => { staff[r.name] = r.id; });
  const masters = staffRows.filter((r) => r.role === "master");
  const masterByCat = {};
  for (const [key, cats] of Object.entries(MASTER_CATS)) {
    masterByCat[key] = masters.filter((m) => {
      const sd = staffDefs.find((x) => x[1] === m.name);
      return sd && sd[6].split(",").some((c) => cats.includes(c));
    });
  }

  const servicesGen = genBeautyServices();
  await Promise.all(servicesGen.map((sv) =>
    sql`INSERT INTO bty_services (business_id, name, category, price, duration_min, description, materials)
      VALUES (${bid}, ${sv.name}, ${sv.category}, ${sv.price}, ${sv.duration}, ${sv.description}, ${JSON.stringify(sv.materials)})`
  ));
  const serviceRows = await sql`SELECT id, name, category, price, duration_min, materials FROM bty_services WHERE business_id = ${bid} ORDER BY id`;
  const serviceByName = Object.fromEntries(serviceRows.map((r) => [r.name, r]));

  const parts = genBeautyParts();
  for (let start = 0; start < parts.length; start += 24) {
    const chunk = parts.slice(start, start + 24);
    await Promise.all(chunk.map((pt) =>
      sql`INSERT INTO bty_parts (business_id, sku, barcode, name, category, brand, unit, qty, min_qty, purchase_price, sale_price, supplier_id, location)
        VALUES (${bid}, ${pt.sku}, ${pt.barcode}, ${pt.name}, ${pt.category}, ${pt.brand}, ${pt.unit}, ${pt.qty}, ${pt.minQty}, ${pt.purchasePrice}, ${pt.salePrice}, ${supplierIds[pt.seq % supplierIds.length]}, ${pt.location})`
    ));
  }
  const partRows = await sql`SELECT id, sku, name, qty FROM bty_parts WHERE business_id = ${bid}`;
  const partBySku = Object.fromEntries(partRows.map((r) => [r.sku, r]));

  // appointments: 25 completed in past, today's flow, upcoming
  const specOf = (name) => servicesGen.find((x) => x.name === name);
  const apptSpecs = [];
  const pickMaster = (category, salt) => {
    const pool = Object.values(masterByCat).find((arr) => arr && arr.some((m) => {
      const sd = staffDefs.find((x) => x[1] === m.name);
      return sd && sd[6].split(",").includes(category);
    })) || masters;
    return pool[salt % pool.length];
  };
  let n = 0;
  for (let day = 13; day >= 1; day -= 1) {
    const perDay = day > 7 ? 2 : 3;
    for (let k = 0; k < perDay && n < 25; k++, n++) {
      const sv = servicesGen[(n * 7 + 3) % servicesGen.length];
      apptSpecs.push({ clientIdx: (n * 3) % 40, service: sv.name, dayOffset: -day, hour: 10 + ((n * 3) % 9), status: "done", salt: n });
    }
  }
  const todayPlan = [["done", 10], ["done", 11], ["in_progress", 12], ["new", 15], ["confirmed", 16]];
  todayPlan.forEach(([status, hour], i) => {
    const sv = servicesGen[(i * 9 + 5) % servicesGen.length];
    apptSpecs.push({ clientIdx: (i * 7 + 2) % 40, service: sv.name, dayOffset: 0, hour, status, salt: 30 + i });
  });
  for (let i = 0; i < 17; i++) {
    const sv = servicesGen[(i * 5 + 11) % servicesGen.length];
    apptSpecs.push({ clientIdx: (i * 4 + 5) % 40, service: sv.name, dayOffset: 1 + (i % 6), hour: 10 + ((i * 2) % 9), status: i % 6 === 0 ? "new" : "confirmed", salt: 60 + i, prepay: i % 4 === 0 });
  }
  apptSpecs.push({ clientIdx: 8, service: "Женская стрижка с укладкой", dayOffset: -1, hour: 13, status: "cancelled", salt: 91 });
  apptSpecs.push({ clientIdx: 12, service: "Чистка лица комбинированная", dayOffset: -2, hour: 11, status: "no_show", salt: 92 });

  async function makeAppt(spec) {
    const sv = specOf(spec.service);
    const svcRow = serviceByName[spec.service];
    const master = pickMaster(sv.category, spec.salt);
    const when = spec.dayOffset < 0 ? daysAgoISO(-spec.dayOffset, spec.hour) : inDaysISO(spec.dayOffset, spec.hour, spec.salt % 2 ? 30 : 0);
    const prepay = spec.prepay ? Math.round(sv.price * 0.3) : 0;
    const [row] = await sql`INSERT INTO bty_appointments (business_id, client_id, service_id, master_id, starts_at, duration_min, price, status, comment, prepayment, created_at, updated_at)
      VALUES (${bid}, ${clients[spec.clientIdx].id}, ${svcRow.id}, ${master.id}, ${when}, ${sv.duration}, ${sv.price}, ${spec.status}, ${""}, ${prepay}, ${daysAgoISO(Math.max(0, -spec.dayOffset + 1), 10)}, ${when}) RETURNING id`;
    const apptId = row.id;
    const jobs = [];
    if (spec.status === "done") {
      const method = spec.salt % 3 === 0 ? "cash" : "card";
      jobs.push(sql`INSERT INTO bty_payments (business_id, appointment_id, client_id, master_id, amount, method, type, created_at)
        VALUES (${bid}, ${apptId}, ${clients[spec.clientIdx].id}, ${master.id}, ${sv.price}, ${method}, 'service', ${when})`);
      if (spec.salt % 4 === 0) {
        jobs.push(sql`INSERT INTO bty_payments (business_id, appointment_id, client_id, master_id, amount, method, type, created_at)
          VALUES (${bid}, ${apptId}, ${clients[spec.clientIdx].id}, ${master.id}, ${300 + (spec.salt % 5) * 100}, ${method}, 'tip', ${when})`);
      }
      for (const [sku, qty] of sv.materials) {
        const prow = partBySku[sku];
        if (!prow) continue;
        jobs.push((async () => {
          await sql`INSERT INTO bty_appt_materials (appointment_id, part_id, name, qty, created_at) VALUES (${apptId}, ${prow.id}, ${prow.name}, ${qty}, ${when})`;
          await sql`UPDATE bty_parts SET qty = GREATEST(qty - ${qty}, 0) WHERE id = ${prow.id}`;
          await sql`INSERT INTO bty_movements (business_id, part_id, appointment_id, type, qty, note, actor, created_at)
            VALUES (${bid}, ${prow.id}, ${apptId}, 'consume', ${-qty}, ${"Услуга: " + spec.service}, ${master.name}, ${when})`;
        })());
      }
      jobs.push(sql`UPDATE bty_clients SET bonus_balance = bonus_balance + ${Math.floor(sv.price * 0.05)} WHERE id = ${clients[spec.clientIdx].id}`);
    }
    if (prepay > 0) {
      jobs.push(sql`INSERT INTO bty_payments (business_id, appointment_id, client_id, master_id, amount, method, type, created_at)
        VALUES (${bid}, ${apptId}, ${clients[spec.clientIdx].id}, ${master.id}, ${prepay}, 'card', 'prepayment', ${daysAgoISO(1, 10)})`);
    }
    await Promise.all(jobs);
    return apptId;
  }
  for (let start = 0; start < apptSpecs.length; start += 8) {
    await Promise.all(apptSpecs.slice(start, start + 8).map(makeAppt));
  }
  // POS product sales (standalone)
  const posSpecs = [["BT-128", 2, 3], ["BT-135", 1, 5], ["BT-136", 2, 11], ["BT-132", 1, 18], ["BT-129", 3, 22]];
  await Promise.all(posSpecs.map(async ([sku, qty, ci], i) => {
    const prow = partBySku[sku];
    if (!prow) return;
    const gen = parts.find((x) => x.sku === sku);
    await sql`UPDATE bty_parts SET qty = GREATEST(qty - ${qty}, 0) WHERE id = ${prow.id}`;
    await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor, created_at)
      VALUES (${bid}, ${prow.id}, 'sale', ${-qty}, ${"Продажа в кассе"}, ${"Дмитрий Лис"}, ${daysAgoISO(i + 1, 15)})`;
    await sql`INSERT INTO bty_payments (business_id, part_id, client_id, amount, method, type, created_at)
      VALUES (${bid}, ${prow.id}, ${clients[ci % 40].id}, ${gen.salePrice * qty}, 'card', 'product', ${daysAgoISO(i + 1, 15)})`;
  }));

  // purchases
  async function makePurchaseB(number, supplierIdx, status, daysAgo, items, expectedInDays = null) {
    const [po] = await sql`INSERT INTO bty_purchase_orders (business_id, supplier_id, number, status, total, expected_at, created_by, created_at)
      VALUES (${bid}, ${supplierIds[supplierIdx]}, ${number}, ${status}, 0, ${expectedInDays != null ? inDaysISO(expectedInDays, 12) : null}, ${staff["Тимур Галеев"]}, ${daysAgoISO(daysAgo)}) RETURNING id`;
    let total = 0;
    await Promise.all(items.map(async ([sku, qty]) => {
      const prow = partBySku[sku]; const gen = parts.find((x) => x.sku === sku);
      total += gen.purchasePrice * qty;
      await sql`INSERT INTO bty_purchase_items (purchase_order_id, part_id, qty, price) VALUES (${po.id}, ${prow.id}, ${qty}, ${gen.purchasePrice})`;
      if (status === "received") {
        await sql`UPDATE bty_parts SET qty = qty + ${qty} WHERE id = ${prow.id}`;
        await sql`INSERT INTO bty_movements (business_id, part_id, type, qty, note, actor, created_at)
          VALUES (${bid}, ${prow.id}, 'receive', ${qty}, ${"Поставка " + number}, ${"Тимур Галеев"}, ${daysAgoISO(Math.max(0, daysAgo - 1), 10)})`;
      }
    }));
    await sql`UPDATE bty_purchase_orders SET total = ${Math.round(total)} WHERE id = ${po.id}`;
  }
  await Promise.all([
    makePurchaseB("ZP-B301", 0, "received", 5, [["BT-101", 12], ["BT-102", 10], ["BT-105", 20]]),
    makePurchaseB("ZP-B302", 4, "received", 3, [["BT-110", 15], ["BT-111", 15]]),
    makePurchaseB("ZP-B303", 3, "transit", 1, [["BT-128", 8], ["BT-131", 6]], 2),
    makePurchaseB("ZP-B304", 1, "confirmed", 0, [["BT-105", 6], ["BT-106", 6]], 1),
    makePurchaseB("ZP-B305", 2, "sent", 0, [["BT-107", 4]], 3),
    makePurchaseB("ZP-B306", 5, "draft", 0, [["BT-108", 5]]),
  ]);

  const notifDefs = [
    ["admin", "appt_new", "Новая запись на сегодня 15:00", "Елена Ковалёва записалась на женскую стрижку.", 40],
    ["master", "appt_arrived", "Клиент пришёл: Анна Соколова", "Парикмахер-стилист Анна Соколова готова начать услугу.", 12],
    ["warehouse", "stock_low", "Низкий остаток: масло для волос", "Остаток ниже минимального — сформирована закупка.", 65],
    ["owner", "day_summary", "Сводка дня", "Сегодня 5 записей, 3 мастера в работе.", 30],
    ["client", "appt_confirmed", "Запись подтверждена", "Ждём вас сегодня в 15:00. Мастер — Анна Соколова.", 25],
    ["cashier", "payment_pending", "Ожидает оплаты", "Завершённая услуга на 12:00 ждёт оплаты на кассе.", 18],
  ];
  const staffByKey = { owner: staff["Александра Рено"], manager: staff["Игорь Санин"], admin: staff["Ольга Миронова"], master: staff["Анна Соколова"], cashier: staff["Дмитрий Лис"], warehouse: staff["Тимур Галеев"] };
  await Promise.all(notifDefs.map(([key, type, title, body, m]) => key === "client"
    ? sql`INSERT INTO bty_notifications (business_id, client_id, type, title, body, created_at) VALUES (${bid}, ${clients[0].id}, ${type}, ${title}, ${body}, ${minsAgoISO(m)})`
    : sql`INSERT INTO bty_notifications (business_id, staff_id, type, title, body, created_at) VALUES (${bid}, ${staffByKey[key]}, ${type}, ${title}, ${body}, ${minsAgoISO(m)})`
  ));
  await Promise.all([
    addActivityB(sql, bid, { name: "Ольга Миронова", role: "admin" }, "Новая запись на сегодня 15:00"),
    addActivityB(sql, bid, { name: "Анна Соколова", role: "master" }, "Завершена услуга «Женская стрижка с укладкой»"),
    addActivityB(sql, bid, { name: "Дмитрий Лис", role: "cashier" }, "Принята оплата на кассе"),
  ]);
  await trackB(sql, workspaceId, "seed", { businessId: bid });
  return bid;
}

const _bizCache = new Map();
export async function ensureBeauty(sql, workspaceId) {
  const _cachedBiz = _bizCache.get(workspaceId);
  if (_cachedBiz) return _cachedBiz;
  await ensureBeautySchema(sql);
  const [found] = await sql`SELECT * FROM bty_businesses WHERE workspace_id = ${workspaceId}`;
  if (found) {
    const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM bty_services WHERE business_id = ${found.id}`;
    if (cnt && cnt.c === 0) await sql`DELETE FROM bty_businesses WHERE id = ${found.id}`;
    else { _bizCache.set(workspaceId, found); return found; }
  }
  try {
    const id = await seedBeauty(sql, workspaceId);
    const [row] = await sql`SELECT * FROM bty_businesses WHERE id = ${id}`;
    _bizCache.set(workspaceId, row);
    return row;
  } catch (e) {
    try {
      const [again] = await sql`SELECT * FROM bty_businesses WHERE workspace_id = ${workspaceId}`;
      if (again) await sql`DELETE FROM bty_businesses WHERE id = ${again.id}`;
    } catch { /* ignore cleanup errors */ }
    throw e;
  }
}

export async function resetBeauty(sql, workspaceId) {
  _bizCache.delete(workspaceId);
  await sql`DELETE FROM bty_businesses WHERE workspace_id = ${workspaceId}`;
  return ensureBeauty(sql, workspaceId);
}

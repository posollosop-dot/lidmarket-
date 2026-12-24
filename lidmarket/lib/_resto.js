// RESTO FLOW demo core: schema + seed for the restaurant demo (LidMarket).
// Tables are prefixed resto_ / separate names so they never clash with the
// education demo tables in _db.js. Workspaces isolate each visitor's demo.
import { sendPushToUser } from "./_db.js";

export const RESTO_ROLES = ["manager", "waiter", "cook", "storekeeper", "host", "cashier"];
export const ROLE_LABELS_R = {
  manager: "Управляющий", waiter: "Официант", cook: "Повар",
  storekeeper: "Кладовщик", host: "Администратор зала", cashier: "Кассир",
};
const minsAgoISO = (m) => new Date(Date.now() - m * 60000).toISOString();
const daysAheadISO = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

let schemaPromise = null;

// Каталог склада: 70 продуктов для кладовщика (сид + догрузка в существующие базы).
export const ING_CATALOG = [
  ["Кабачок", "Овощи", "кг", 14, 4, 160, "Фермерский двор", 9, "Склад А"],
  ["Баклажан", "Овощи", "кг", 9, 3, 240, "Фермерский двор", 8, "Склад А"],
  ["Помидоры черри", "Овощи", "кг", 11, 3, 380, "Рынок Прованс", 5, "Склад А"],
  ["Перец болгарский", "Овощи", "кг", 8, 2, 320, "Рынок Прованс", 7, "Склад А"],
  ["Оливковое масло", "Бакалея", "л", 6, 2, 950, "Delice Import", 120, "Склад Б"],
  ["Утиные ножки", "Мясо", "шт", 18, 8, 420, "Мясной дом", 3, "Холодильник"],
  ["Говядина (стейк)", "Мясо", "кг", 7.5, 3, 1650, "Мясной дом", 4, "Холодильник"],
  ["Лосось филе", "Рыба", "кг", 9, 3, 2100, "Рыбный ряд", 2, "Холодильник"],
  ["Буррата", "Молочная продукция", "шт", 4, 8, 520, "Fromage&Co", 4, "Холодильник"],
  ["Салат романо", "Овощи", "кг", 5, 2, 450, "Рынок Прованс", 4, "Холодильник"],
  ["Яйца", "Молочная продукция", "шт", 90, 30, 14, "Фермерский двор", 14, "Склад А"],
  ["Сливки 33%", "Молочная продукция", "л", 4, 1.5, 390, "Fromage&Co", 6, "Холодильник"],
  ["Шоколад тёмный", "Бакалея", "кг", 5, 2, 1200, "Delice Import", 60, "Склад Б"],
  ["Пармезан", "Молочная продукция", "кг", 3.2, 1.5, 2400, "Fromage&Co", 20, "Холодильник"],
  ["Кофе зерно", "Напитки", "кг", 3.5, 1, 1800, "Delice Import", 45, "Склад Б"],
  ["Лимон", "Фрукты", "кг", 4, 1.5, 300, "Рынок Прованс", 10, "Склад А"],
  ["Картофель", "Овощи", "кг", 22, 8, 90, "Фермерский двор", 21, "Склад А"],
  ["Лук репчатый", "Овощи", "кг", 12, 3, 70, "Фермерский двор", 30, "Склад А"],
  ["Чеснок", "Овощи", "кг", 2, 0.5, 420, "Рынок Прованс", 20, "Склад А"],
  ["Морковь", "Овощи", "кг", 10, 3, 80, "Фермерский двор", 14, "Склад А"],
  ["Свёкла", "Овощи", "кг", 6, 2, 90, "Фермерский двор", 21, "Склад А"],
  ["Огурцы", "Овощи", "кг", 7, 2, 190, "Рынок Прованс", 6, "Холодильник"],
  ["Томаты", "Овощи", "кг", 9, 3, 260, "Рынок Прованс", 5, "Холодильник"],
  ["Шпинат", "Овощи", "кг", 3, 1, 520, "Рынок Прованс", 3, "Холодильник"],
  ["Руккола", "Овощи", "кг", 2, 0.8, 640, "Рынок Прованс", 3, "Холодильник"],
  ["Брокколи", "Овощи", "кг", 5, 2, 340, "Рынок Прованс", 7, "Холодильник"],
  ["Грибы шампиньоны", "Овощи", "кг", 6, 2, 480, "Фермерский двор", 5, "Холодильник"],
  ["Авокадо", "Фрукты", "шт", 14, 6, 180, "Delice Import", 4, "Холодильник"],
  ["Яблоки", "Фрукты", "кг", 10, 3, 220, "Фермерский двор", 14, "Склад А"],
  ["Груши", "Фрукты", "кг", 6, 2, 340, "Рынок Прованс", 10, "Склад А"],
  ["Апельсины", "Фрукты", "кг", 8, 2, 280, "Delice Import", 12, "Склад А"],
  ["Клубника", "Фрукты", "кг", 4, 1.5, 780, "Рынок Прованс", 2, "Холодильник"],
  ["Черника", "Фрукты", "кг", 2, 0.8, 1100, "Рынок Прованс", 3, "Холодильник"],
  ["Малина", "Фрукты", "кг", 2, 0.8, 1050, "Рынок Прованс", 2, "Холодильник"],
  ["Манго", "Фрукты", "шт", 10, 4, 260, "Delice Import", 5, "Холодильник"],
  ["Куриное филе", "Мясо", "кг", 8, 3, 420, "Мясной дом", 3, "Холодильник"],
  ["Свинина корейка", "Мясо", "кг", 6, 2, 640, "Мясной дом", 4, "Холодильник"],
  ["Баранина", "Мясо", "кг", 5, 2, 980, "Мясной дом", 4, "Холодильник"],
  ["Утиная грудка", "Мясо", "шт", 10, 4, 560, "Мясной дом", 3, "Холодильник"],
  ["Бекон", "Мясо", "кг", 4, 1.5, 820, "Мясной дом", 12, "Холодильник"],
  ["Сибас", "Рыба и морепродукты", "кг", 5, 2, 1650, "Рыбный ряд", 2, "Холодильник"],
  ["Дорада", "Рыба и морепродукты", "кг", 5, 2, 1750, "Рыбный ряд", 2, "Холодильник"],
  ["Тунец", "Рыба и морепродукты", "кг", 4, 1.5, 2300, "Рыбный ряд", 2, "Холодильник"],
  ["Креветки", "Рыба и морепродукты", "кг", 4, 1.5, 1450, "Рыбный ряд", 2, "Холодильник"],
  ["Мидии", "Рыба и морепродукты", "кг", 6, 2, 690, "Рыбный ряд", 3, "Холодильник"],
  ["Кальмары", "Рыба и морепродукты", "кг", 5, 2, 890, "Рыбный ряд", 3, "Холодильник"],
  ["Масло сливочное", "Молочная продукция", "кг", 4, 1.5, 780, "Fromage&Co", 30, "Холодильник"],
  ["Молоко", "Молочная продукция", "л", 10, 4, 110, "Фермерский двор", 5, "Холодильник"],
  ["Сыр камамбер", "Молочная продукция", "шт", 6, 3, 640, "Fromage&Co", 12, "Холодильник"],
  ["Моцарелла", "Молочная продукция", "кг", 4, 1.5, 720, "Fromage&Co", 7, "Холодильник"],
  ["Йогурт греческий", "Молочная продукция", "кг", 3, 1.5, 420, "Fromage&Co", 9, "Холодильник"],
  ["Мука пшеничная", "Бакалея", "кг", 12, 4, 65, "Delice Import", 90, "Склад Б"],
  ["Паста спагетти", "Бакалея", "кг", 8, 3, 210, "Delice Import", 180, "Склад Б"],
  ["Рис", "Бакалея", "кг", 9, 3, 160, "Delice Import", 180, "Склад Б"],
  ["Сахар", "Бакалея", "кг", 6, 2, 85, "Delice Import", 180, "Склад Б"],
  ["Мёд", "Бакалея", "кг", 3, 1, 690, "Фермерский двор", 365, "Склад Б"],
  ["Миндаль", "Бакалея", "кг", 2.5, 1, 1250, "Delice Import", 90, "Склад Б"],
  ["Орехи грецкие", "Бакалея", "кг", 2.5, 1, 980, "Delice Import", 90, "Склад Б"],
  ["Базилик свежий", "Специи и травы", "кг", 1.2, 0.4, 850, "Рынок Прованс", 3, "Холодильник"],
  ["Петрушка", "Специи и травы", "кг", 1.5, 0.5, 380, "Рынок Прованс", 4, "Холодильник"],
  ["Розмарин", "Специи и травы", "кг", 0.6, 0.2, 920, "Рынок Прованс", 7, "Холодильник"],
  ["Тимьян", "Специи и травы", "кг", 0.6, 0.2, 880, "Рынок Прованс", 7, "Холодильник"],
  ["Ваниль стручки", "Специи и травы", "шт", 20, 8, 340, "Delice Import", 180, "Склад Б"],
  ["Корица", "Специи и травы", "кг", 0.8, 0.3, 1350, "Delice Import", 120, "Склад Б"],
  ["Паприка", "Специи и травы", "кг", 0.8, 0.3, 890, "Delice Import", 120, "Склад Б"],
  ["Соль морская", "Специи и травы", "кг", 2, 0.8, 140, "Delice Import", 365, "Склад Б"],
  ["Вино красное", "Напитки", "л", 6, 2, 1450, "Delice Import", 365, "Склад Б"],
  ["Вино белое", "Напитки", "л", 6, 2, 1350, "Delice Import", 365, "Склад Б"],
  ["Шампанское", "Напитки", "бут", 8, 3, 2150, "Delice Import", 365, "Склад Б"],
  ["Тоник", "Напитки", "л", 5, 2, 190, "Delice Import", 90, "Склад Б"],
];
const _catalogEnsured = new Set();
async function ensureIngredientCatalog(sql, rid) {
  if (!rid || _catalogEnsured.has(String(rid))) return;
  await sql`UPDATE resto_restaurants SET name = 'Maison Lumière' WHERE id = ${rid} AND name = 'Maison Lumière'`;
  await sql`UPDATE resto_tables SET zone = 'Зал Michelin' WHERE restaurant_id = ${rid} AND zone = 'Основной зал'`;
  for (const [name, cat, unit, qty, minQty, price, supplier, expDays, storage] of ING_CATALOG) {
    const [ex] = await sql`SELECT id FROM resto_ingredients WHERE restaurant_id = ${rid} AND name = ${name} LIMIT 1`;
    if (!ex) await sql`INSERT INTO resto_ingredients (restaurant_id, name, category, unit, qty, min_qty, price, supplier, expiry, storage) VALUES (${rid}, ${name}, ${cat}, ${unit}, ${qty}, ${minQty}, ${price}, ${supplier}, ${daysAheadISO(expDays)}, ${storage})`;
  }
  _catalogEnsured.add(String(rid));
}
export function ensureRestoSchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS resto_restaurants (
        id BIGSERIAL PRIMARY KEY, workspace_id BIGINT NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'Maison Lumière', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_staff (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        role TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#7A8B4F', station TEXT NOT NULL DEFAULT '')`;
      await sql`CREATE TABLE IF NOT EXISTS resto_tables (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        label TEXT NOT NULL, zone TEXT NOT NULL DEFAULT 'Зал Michelin', seats INT NOT NULL DEFAULT 4,
        status TEXT NOT NULL DEFAULT 'free', guests INT NOT NULL DEFAULT 0,
        waiter_id BIGINT REFERENCES resto_staff(id) ON DELETE SET NULL, opened_at TIMESTAMPTZ)`;
      await sql`CREATE TABLE IF NOT EXISTS resto_menu_items (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Основные', price INT NOT NULL DEFAULT 0,
        description TEXT NOT NULL DEFAULT '', station TEXT NOT NULL DEFAULT 'hot',
        prep_minutes INT NOT NULL DEFAULT 10, allergens TEXT NOT NULL DEFAULT '', available BOOLEAN NOT NULL DEFAULT true)`;
      await sql`CREATE TABLE IF NOT EXISTS resto_ingredients (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Прочее', unit TEXT NOT NULL DEFAULT 'кг',
        qty NUMERIC NOT NULL DEFAULT 0, min_qty NUMERIC NOT NULL DEFAULT 0, price NUMERIC NOT NULL DEFAULT 0,
        supplier TEXT NOT NULL DEFAULT '', expiry DATE, storage TEXT NOT NULL DEFAULT 'Склад А')`;
      await sql`CREATE TABLE IF NOT EXISTS resto_recipe_lines (
        id BIGSERIAL PRIMARY KEY, menu_item_id BIGINT NOT NULL REFERENCES resto_menu_items(id) ON DELETE CASCADE,
        ingredient_id BIGINT NOT NULL REFERENCES resto_ingredients(id) ON DELETE CASCADE,
        qty NUMERIC NOT NULL DEFAULT 0, UNIQUE (menu_item_id, ingredient_id))`;
      await sql`CREATE TABLE IF NOT EXISTS resto_orders (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        table_id BIGINT NOT NULL REFERENCES resto_tables(id) ON DELETE CASCADE,
        number TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
        waiter_id BIGINT REFERENCES resto_staff(id) ON DELETE SET NULL,
        guests INT NOT NULL DEFAULT 0, comment TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), closed_at TIMESTAMPTZ)`;
      await sql`CREATE TABLE IF NOT EXISTS resto_order_items (
        id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES resto_orders(id) ON DELETE CASCADE,
        menu_item_id BIGINT REFERENCES resto_menu_items(id) ON DELETE SET NULL,
        name TEXT NOT NULL, price INT NOT NULL DEFAULT 0, qty INT NOT NULL DEFAULT 1,
        comment TEXT NOT NULL DEFAULT '', station TEXT NOT NULL DEFAULT 'hot', status TEXT NOT NULL DEFAULT 'new',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), started_at TIMESTAMPTZ, ready_at TIMESTAMPTZ,
        stock_deducted BOOLEAN NOT NULL DEFAULT false)`;
      await sql`CREATE TABLE IF NOT EXISTS resto_payments (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        order_id BIGINT REFERENCES resto_orders(id) ON DELETE SET NULL,
        amount INT NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'card',
        cashier_id BIGINT REFERENCES resto_staff(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_movements (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        ingredient_id BIGINT NOT NULL REFERENCES resto_ingredients(id) ON DELETE CASCADE,
        type TEXT NOT NULL, qty NUMERIC NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_notifications (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        staff_id BIGINT NOT NULL REFERENCES resto_staff(id) ON DELETE CASCADE,
        type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', is_read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_chat (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        channel TEXT NOT NULL DEFAULT 'general', author_staff_id BIGINT REFERENCES resto_staff(id) ON DELETE SET NULL,
        author_name TEXT NOT NULL DEFAULT '', author_role TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_announcements (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        author_name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_bookings (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', time_text TEXT NOT NULL DEFAULT '', guests INT NOT NULL DEFAULT 2,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS resto_shifts (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        staff_id BIGINT NOT NULL REFERENCES resto_staff(id) ON DELETE CASCADE,
        date_text TEXT NOT NULL DEFAULT '', start_text TEXT NOT NULL DEFAULT '', end_text TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'planned')`;
      await sql`CREATE TABLE IF NOT EXISTS resto_activity (
        id BIGSERIAL PRIMARY KEY, restaurant_id BIGINT NOT NULL REFERENCES resto_restaurants(id) ON DELETE CASCADE,
        actor_name TEXT NOT NULL DEFAULT '', actor_role TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE INDEX IF NOT EXISTS idx_resto_orders_rest ON resto_orders(restaurant_id, status)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_resto_items_order ON resto_order_items(order_id, status)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_resto_notif_staff ON resto_notifications(staff_id, is_read)`;
    })().catch((e) => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

export async function seedResto(sql, workspaceId) {
  const [rest] = await sql`INSERT INTO resto_restaurants (workspace_id, name) VALUES (${workspaceId}, ${"Maison Lumière"}) RETURNING id`;
  const rid = rest.id;
  const staffDefs = [
    ["manager", "Александр Рено", "#C75B39", ""],
    ["host", "Клер Дюпон", "#7A8B4F", ""],
    ["waiter", "Жан Мартен", "#A9713F", ""],
    ["waiter", "Софи Лоран", "#4E7A6A", ""],
    ["cook", "Пьер Блан", "#8C4A2F", "hot"],
    ["cook", "Мари Фавр", "#5B7A99", "cold"],
    ["storekeeper", "Тома Ривьер", "#6B7C59", ""],
    ["cashier", "Элен Пикар", "#7A5C8C", ""],
  ];
  const staff = {};
  const staffList = [];
  const staffKeys = []; { let w = 0, c = 0; for (const [role] of staffDefs) staffKeys.push(role === "waiter" ? (w++ ? "w2" : "w1") : role === "cook" ? (c++ ? "cCold" : "cHot") : role); }
  const staffRows = await Promise.all(staffDefs.map(async ([role, name, color, station]) => {
    const [row] = await sql`INSERT INTO resto_staff (restaurant_id, role, name, color, station) VALUES (${rid}, ${role}, ${name}, ${color}, ${station}) RETURNING id`;
    return row.id;
  }));
  staffDefs.forEach(([, name], i) => { const key = staffKeys[i]; staff[key] = staffRows[i]; staffList.push({ key, id: staffRows[i], role: staffDefs[i][0], name }); });
  const ingDefs = ING_CATALOG;
  const ing = {};
  const ingRows = await Promise.all(ingDefs.map(async ([name, cat, unit, qty, minQty, price, supplier, expDays, storage]) => {
    const [row] = await sql`INSERT INTO resto_ingredients (restaurant_id, name, category, unit, qty, min_qty, price, supplier, expiry, storage)
      VALUES (${rid}, ${name}, ${cat}, ${unit}, ${qty}, ${minQty}, ${price}, ${supplier}, ${daysAheadISO(expDays)}, ${storage}) RETURNING id`;
    return row.id;
  }));
  ingDefs.forEach(([name], i) => { ing[name] = ingRows[i]; });
  const menuDefs = [
    ["Рататуй шефа", "Основные", 1450, "hot", 18, "", "Кабачок, баклажан и томаты, оливковое масло и травы Прованса", [["Кабачок", 0.1], ["Баклажан", 0.1], ["Помидоры черри", 0.15], ["Перец болгарский", 0.05], ["Оливковое масло", 0.02]]],
    ["Утиная ножка конфи", "Основные", 1890, "hot", 22, "", "Медленно томлёная утка с картофелем и апельсиновым соусом", [["Утиные ножки", 1], ["Картофель", 0.25], ["Оливковое масло", 0.02]]],
    ["Стейк фрит", "Основные", 2250, "hot", 20, "", "Говядина на гриле, картофель фри и соус беарнез", [["Говядина (стейк)", 0.25], ["Картофель", 0.3], ["Сливки 33%", 0.05]]],
    ["Жареный лосось", "Основные", 1990, "hot", 16, "рыба", "Лосось с лимонным маслом и сезонными овощами", [["Лосось филе", 0.22], ["Лимон", 0.05], ["Кабачок", 0.08]]],
    ["Луковый суп «Парижский»", "Супы", 690, "hot", 12, "глютен", "Классический луковый суп с гренкой и пармезаном", [["Пармезан", 0.04], ["Сливки 33%", 0.05]]],
    ["Салат «Нисуаз»", "Салаты", 890, "cold", 10, "яйцо, рыба", "Томаты, яйцо, романо и оливковое масло", [["Салат романо", 0.1], ["Яйца", 1], ["Помидоры черри", 0.1], ["Оливковое масло", 0.015]]],
    ["Тартар из лосося", "Закуски", 1190, "cold", 8, "рыба", "Лосось, лимон и травы, подаётся с гренками", [["Лосось филе", 0.15], ["Лимон", 0.03]]],
    ["Буррата с томатами", "Закуски", 990, "cold", 7, "молоко", "Буррата, томаты черри и базиликовое масло", [["Буррата", 1], ["Помидоры черри", 0.12], ["Оливковое масло", 0.015]]],
    ["Романо с пармезаном", "Салаты", 790, "cold", 8, "молоко, яйцо", "Хрустящий романо, пармезан и яйцо пашот", [["Салат романо", 0.12], ["Пармезан", 0.03], ["Яйца", 1]]],
    ["Крем-брюле", "Десерты", 590, "dessert", 6, "молоко, яйцо", "Ванильный крем с карамельной корочкой", [["Сливки 33%", 0.12], ["Яйца", 1]]],
    ["Шоколадный фондан", "Десерты", 640, "dessert", 14, "яйцо, молоко", "Тёплый фондан с жидким шоколадным центром", [["Шоколад тёмный", 0.08], ["Яйца", 1], ["Сливки 33%", 0.05]]],
    ["Лимонад маракуйя", "Напитки", 390, "bar", 4, "", "Маракуйя, лимон и содовая", [["Лимон", 0.06]]],
    ["Эспрессо", "Напитки", 250, "bar", 3, "", "Свежесваренный эспрессо", [["Кофе зерно", 0.018]]],
  ];
  const menu = {};
  await Promise.all(menuDefs.map(async ([name, cat, price, station, prep, allergens, desc, recipe]) => {
    const [row] = await sql`INSERT INTO resto_menu_items (restaurant_id, name, category, price, description, station, prep_minutes, allergens)
      VALUES (${rid}, ${name}, ${cat}, ${price}, ${desc}, ${station}, ${prep}, ${allergens}) RETURNING id`;
    menu[name] = { id: row.id, price };
    await Promise.all(recipe.map(([ingName, q]) => sql`INSERT INTO resto_recipe_lines (menu_item_id, ingredient_id, qty) VALUES (${row.id}, ${ing[ingName]}, ${q})`));
  }));
  const tableDefs = [
    ["1", "Зал Michelin", 2, "free", 0, null, null],
    ["2", "Зал Michelin", 4, "occupied", 2, "w2", 15],
    ["3", "Зал Michelin", 4, "cooking", 3, "w1", 12],
    ["4", "Зал Michelin", 6, "ready", 4, "w2", 9],
    ["5", "Терраса", 4, "occupied", 4, "w1", 22],
    ["6", "Терраса", 2, "free", 0, null, null],
    ["7", "Зал Michelin", 6, "bill", 3, "w1", 38],
    ["8", "Терраса", 4, "occupied", 2, "w2", 18],
  ];
  const tables = {};
  const tableRows = await Promise.all(tableDefs.map(async ([label, zone, seats, status, guests, wKey, openMins]) => {
    const [row] = await sql`INSERT INTO resto_tables (restaurant_id, label, zone, seats, status, guests, waiter_id, opened_at)
      VALUES (${rid}, ${label}, ${zone}, ${seats}, ${status}, ${guests}, ${wKey ? staff[wKey] : null}, ${openMins ? minsAgoISO(openMins) : null}) RETURNING id`;
    return row.id;
  }));
  tableDefs.forEach(([label], i) => { tables[label] = tableRows[i]; });
  async function makeOrder(tableLabel, waiterKey, createdMins, status, items, comment = "") {
    const number = "ORD-" + String(1040 + createdMins).slice(-4);
    const [ord] = await sql`INSERT INTO resto_orders (restaurant_id, table_id, number, status, waiter_id, guests, comment, created_at, closed_at)
      VALUES (${rid}, ${tables[tableLabel]}, ${number}, ${status}, ${waiterKey ? staff[waiterKey] : null}, ${status === "closed" ? 2 : 2}, ${comment}, ${minsAgoISO(createdMins)}, ${status === "closed" ? minsAgoISO(Math.max(createdMins - 25, 1)) : null}) RETURNING id`;
    let total = 0;
    await Promise.all(items.map(async (it) => {
      const m = menu[it.dish];
      total += m.price * it.qty;
      const st = it.status || "new";
      await sql`INSERT INTO resto_order_items (order_id, menu_item_id, name, price, qty, comment, station, status, created_at, started_at, ready_at, stock_deducted)
        VALUES (${ord.id}, ${m.id}, ${it.dish}, ${m.price}, ${it.qty}, ${it.comment || ""}, ${it.station}, ${st}, ${minsAgoISO(createdMins)},
          ${st === "cooking" || st === "ready" || st === "served" ? minsAgoISO(Math.max(createdMins - 4, 1)) : null},
          ${st === "ready" || st === "served" ? minsAgoISO(2) : null}, ${st === "ready" || st === "served"})`;
    }));
    return { id: ord.id, total };
  }
  await Promise.all([
    (async () => { const o = await makeOrder("1", "w2", 170, "closed", [
      { dish: "Салат «Нисуаз»", qty: 1, station: "cold", status: "served" },
      { dish: "Лимонад маракуйя", qty: 2, station: "bar", status: "served" },
    ]); await sql`INSERT INTO resto_payments (restaurant_id, order_id, amount, method, cashier_id, created_at) VALUES (${rid}, ${o.id}, ${o.total}, 'cash', ${staff.cashier}, ${minsAgoISO(145)})`; })(),
    (async () => { const o = await makeOrder("6", "w1", 110, "closed", [
      { dish: "Жареный лосось", qty: 1, station: "hot", status: "served" },
      { dish: "Крем-брюле", qty: 1, station: "dessert", status: "served" },
    ]); await sql`INSERT INTO resto_payments (restaurant_id, order_id, amount, method, cashier_id, created_at) VALUES (${rid}, ${o.id}, ${o.total}, 'card', ${staff.cashier}, ${minsAgoISO(82)})`; })(),
    (async () => { const o = await makeOrder("8", "w2", 75, "closed", [
      { dish: "Рататуй шефа", qty: 1, station: "hot", status: "served" },
      { dish: "Эспрессо", qty: 2, station: "bar", status: "served" },
    ]); await sql`INSERT INTO resto_payments (restaurant_id, order_id, amount, method, cashier_id, created_at) VALUES (${rid}, ${o.id}, ${o.total}, 'card', ${staff.cashier}, ${minsAgoISO(48)})`; })(),
  ]);

  await Promise.all([
  makeOrder("3", "w1", 12, "open", [
    { dish: "Рататуй шефа", qty: 1, station: "hot", status: "cooking", comment: "Острее обычного" },
    { dish: "Салат «Нисуаз»", qty: 1, station: "cold", status: "new" },
    { dish: "Лимонад маракуйя", qty: 2, station: "bar", status: "ready" },
  ], "Гость у окна, без спешки"),
  makeOrder("4", "w2", 9, "open", [
    { dish: "Стейк фрит", qty: 1, station: "hot", status: "ready" },
    { dish: "Буррата с томатами", qty: 1, station: "cold", status: "cooking" },
    { dish: "Эспрессо", qty: 1, station: "bar", status: "new" },
  ]),
  makeOrder("7", "w1", 38, "bill", [
    { dish: "Жареный лосось", qty: 1, station: "hot", status: "served" },
    { dish: "Рататуй шефа", qty: 1, station: "hot", status: "served" },
    { dish: "Крем-брюле", qty: 1, station: "dessert", status: "served" },
  ], "Гости попросили счёт"),
  ]);

  const byKey = Object.fromEntries(staffList.map((s) => [s.key, s]));
  const notifDefs = [
    ["w1", "order_ready", "Стол №3: лимонад готов", "Бар · Лимонад маракуйя ×2 готов к подаче", 3],
    ["w2", "order_ready", "Стол №4: стейк готов", "Горячий цех · Стейк фрит готов", 2],
    ["storekeeper", "stock_low", "Буррата ниже минимума", "Остаток 4 шт при минимуме 8 шт. Нужна закупка.", 20],
    ["cHot", "order_new", "Новый заказ, стол №3", "Рататуй шефа — принят на горячий цех", 8],
    ["cashier", "bill_requested", "Стол №7 запросил счёт", "Сумма будет готова к оплате в разделе «Касса».", 5],
  ];
  await Promise.all(notifDefs.map(([key, type, title, body, m]) => sql`INSERT INTO resto_notifications (restaurant_id, staff_id, type, title, body, created_at) VALUES (${rid}, ${staff[key]}, ${type}, ${title}, ${body}, ${minsAgoISO(m)})`));
  const chatDefs = [
    ["general", "manager", 42, "Всем привет! Сегодня шеф предлагает рататуй — он в меню. Смена до 23:00, передача — как обычно."],
    ["kitchen", "cHot", 18, "Пьер: рататуй для третьего стола уже на огне, через 10 минут будет готов."],
    ["waiters", "w2", 11, "Софи: четвёртый стол почти готов, скоро попросят счёт."],
    ["general", "storekeeper", 9, "Тома: бурраты осталось мало, заказал поставку на завтра утром."],
  ];
  await Promise.all(chatDefs.map(([channel, key, m, text]) => { const srow = byKey[key];
    return sql`INSERT INTO resto_chat (restaurant_id, channel, author_staff_id, author_name, author_role, text, created_at)
      VALUES (${rid}, ${channel}, ${srow.id}, ${srow.name}, ${ROLE_LABELS_R[srow.role]}, ${text}, ${minsAgoISO(m)})`;
  }));
  await sql`INSERT INTO resto_announcements (restaurant_id, author_name, text, created_at) VALUES (${rid}, ${"Александр Рено · Управляющий"}, ${"Сегодня в меню рататуй шефа. По буррате поставка завтра утром — следим за остатком."}, ${minsAgoISO(50)})`;
  await sql`INSERT INTO resto_bookings (restaurant_id, name, phone, time_text, guests) VALUES (${rid}, ${"Анна К."}, ${"+7 900 111-22-33"}, ${"19:00"}, 2)`;
  await sql`INSERT INTO resto_bookings (restaurant_id, name, phone, time_text, guests) VALUES (${rid}, ${"Игорь В."}, ${"+7 900 444-55-66"}, ${"19:30"}, 4)`;
  const today = new Date().toISOString().slice(0, 10);
  await Promise.all(staffList.map((srow) => { const working = ["manager", "waiter", "cook"].includes(srow.role);
    return sql`INSERT INTO resto_shifts (restaurant_id, staff_id, date_text, start_text, end_text, status)
      VALUES (${rid}, ${srow.id}, ${today}, ${working ? "10:00" : ""}, ${""}, ${working ? "working" : "planned"})`;
  }));
  await Promise.all([
    addActivity(sql, rid, byKey.manager, "Смена открыта, ресторан «Maison Lumière» работает"),
    addActivity(sql, rid, byKey.w1, "Стол №3: заказ отправлен на кухню"),
    addActivity(sql, rid, byKey.cHot, "Стол №4: стейк фрит готов"),
    addActivity(sql, rid, byKey.cashier, "Принят платёж по заказу на террасе (карта)"),
  ]);
  return rid;
}

const _bizCache = new Map();
export async function ensureResto(sql, workspaceId) {
  const _cachedBiz = _bizCache.get(workspaceId);
  if (_cachedBiz) return _cachedBiz;
  await ensureRestoSchema(sql);
  const [found] = await sql`SELECT * FROM resto_restaurants WHERE workspace_id = ${workspaceId}`;
  if (found) {
    const [cnt] = await sql`SELECT COUNT(*)::int AS c FROM resto_menu_items WHERE restaurant_id = ${found.id}`;
    if (cnt && cnt.c === 0) await sql`DELETE FROM resto_restaurants WHERE id = ${found.id}`;
    else { await ensureIngredientCatalog(sql, found.id); _bizCache.set(workspaceId, found); return found; }
  }
  try {
    const id = await seedResto(sql, workspaceId);
    const [row] = await sql`SELECT * FROM resto_restaurants WHERE id = ${id}`;
    _bizCache.set(workspaceId, row);
    return row;
  } catch (e) {
    console.error("resto seed failed:", e.message);
    try {
      const [again] = await sql`SELECT * FROM resto_restaurants WHERE workspace_id = ${workspaceId}`;
      if (again) await sql`DELETE FROM resto_restaurants WHERE id = ${again.id}`;
    } catch { /* ignore cleanup errors */ }
    throw e;
  }
}

export async function resetResto(sql, workspaceId) {
  _bizCache.delete(workspaceId);
  await sql`DELETE FROM resto_restaurants WHERE workspace_id = ${workspaceId}`;
  return ensureResto(sql, workspaceId);
}

export async function getStaffForRole(sql, restaurantId, role) {
  const [row] = await sql`SELECT * FROM resto_staff WHERE restaurant_id = ${restaurantId} AND role = ${role} ORDER BY id LIMIT 1`;
  return row || null;
}

export async function addActivity(sql, restaurantId, staffRow, text) {
  await sql`INSERT INTO resto_activity (restaurant_id, actor_name, actor_role, text) VALUES (${restaurantId}, ${staffRow ? staffRow.name : ""}, ${staffRow ? ROLE_LABELS_R[staffRow.role] || staffRow.role : ""}, ${text})`;
}

export async function notifyStaff(sql, restaurantId, staffId, type, title, body) {
  if (!staffId) return;
  await sql`INSERT INTO resto_notifications (restaurant_id, staff_id, type, title, body) VALUES (${restaurantId}, ${staffId}, ${type}, ${title}, ${body})`;
  try {
    const [r] = await sql`SELECT w.owner_user_id FROM resto_restaurants r JOIN workspaces w ON w.id = r.workspace_id WHERE r.id = ${restaurantId}`;
    if (r) await sendPushToUser(sql, r.owner_user_id, title, body);
  } catch { /* push is best-effort */ }
}

/** Recompute a table's display status from its active order. */
export async function recomputeTable(sql, tableId) {
  const [table] = await sql`SELECT * FROM resto_tables WHERE id = ${tableId}`;
  if (!table) return;
  const [ord] = await sql`SELECT * FROM resto_orders WHERE table_id = ${tableId} AND status != 'closed' ORDER BY created_at DESC LIMIT 1`;
  if (!ord) {
    await sql`UPDATE resto_tables SET status = 'free', guests = 0, waiter_id = NULL, opened_at = NULL WHERE id = ${tableId}`;
    return;
  }
  let status = "occupied";
  if (ord.status === "bill") status = "bill";
  else {
    const items = await sql`SELECT status FROM resto_order_items WHERE order_id = ${ord.id}`;
    if (items.some((i) => i.status === "ready")) status = "ready";
    else if (items.some((i) => i.status === "new" || i.status === "cooking")) status = "cooking";
  }
  await sql`UPDATE resto_tables SET status = ${status}, waiter_id = ${ord.waiter_id}, guests = ${Math.max(table.guests, ord.guests || 0)} WHERE id = ${tableId}`;
}

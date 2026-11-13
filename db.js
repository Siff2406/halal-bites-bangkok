const fs = require("node:fs");
const path = require("node:path");
const initSqlJs = require("sql.js");

const dataDirectory = path.join(__dirname, "data");
const databasePath = path.join(dataDirectory, "halal-bites.sqlite");

function createDatabaseApi(database) {
  function save() {
    fs.writeFileSync(databasePath, Buffer.from(database.export()));
  }

  function run(sql, values = []) {
    database.run(sql, values);
    save();
  }

  function get(sql, values = []) {
    const statement = database.prepare(sql);
    try {
      statement.bind(values);
      return statement.step() ? statement.getAsObject() : undefined;
    } finally {
      statement.free();
    }
  }

  function all(sql, values = []) {
    const statement = database.prepare(sql);
    try {
      statement.bind(values);
      const rows = [];
      while (statement.step()) rows.push(statement.getAsObject());
      return rows;
    } finally {
      statement.free();
    }
  }

  function upsertSession(sid, sessionData, expires) {
    database.run(
      `INSERT INTO sessions (sid, sess, expired)
       VALUES (?, ?, ?)
       ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired`,
      [sid, JSON.stringify(sessionData), expires]
    );
    save();
  }

  return { all, get, run, save, upsertSession };
}

async function openDatabase() {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const SQL = await initSqlJs({
    locateFile: (filename) => path.join(path.dirname(require.resolve("sql.js")), filename)
  });
  const database = fs.existsSync(databasePath)
    ? new SQL.Database(fs.readFileSync(databasePath))
    : new SQL.Database();
  const api = createDatabaseApi(database);

  database.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      image TEXT NOT NULL,
      popular_choices TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS restaurants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category_slug TEXT NOT NULL REFERENCES categories(slug),
      location TEXT NOT NULL,
      description TEXT NOT NULL,
      image TEXT NOT NULL,
      halal_note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expired INTEGER NOT NULL
    );
  `);

  if (api.get("SELECT COUNT(*) AS count FROM categories").count === 0) {
    const categories = [
      ["thai", "Thai Food", "Traditional Thai flavors prepared with halal ingredients.", "restaurant-thai.jpg", "Green Curry,Pad Thai,Tom Yum"],
      ["middle-eastern", "Middle Eastern", "Grilled meats, warm bread and rich Middle Eastern spices.", "restaurant-grill.jpg", "Kebab,Hummus,Chicken Shawarma"],
      ["cafe", "Café & Desserts", "Relaxing cafés with halal drinks, pastries and sweet treats.", "restaurant-cafe.jpg", "Coffee,Pancakes,Chocolate Cake"],
      ["street-food", "Street Food", "Quick and tasty halal dishes from Bangkok’s lively streets.", "restaurant-street.jpg", "Grilled Skewers,Fried Chicken,Roti"]
    ];
    for (const category of categories) {
      database.run(
        "INSERT INTO categories (slug, name, description, image, popular_choices) VALUES (?, ?, ?, ?, ?)",
        category
      );
    }
  }

  if (api.get("SELECT COUNT(*) AS count FROM restaurants").count === 0) {
    const restaurants = [
      ["Saffron Thai Kitchen", "thai", "Sukhumvit, Bangkok", "Enjoy fragrant Thai curries and comforting local favorites.", "restaurant-thai.jpg"],
      ["Istanbul Grill House", "middle-eastern", "Nana, Bangkok", "Try grilled kebabs, warm flatbreads, and rich Middle Eastern flavors.", "restaurant-grill.jpg"],
      ["Crescent Café", "cafe", "Siam, Bangkok", "Relax with freshly brewed coffee and a selection of sweet treats.", "restaurant-cafe.jpg"],
      ["Bangkok Halal Street", "street-food", "Ramkhamhaeng, Bangkok", "Explore tasty street snacks and quick bites for a casual meal.", "restaurant-street.jpg"],
      ["Green Curry House", "thai", "Pratunam, Bangkok", "Enjoy a comforting rice meal with fragrant Thai curry.", "restaurant-rice.jpg"],
      ["Anatolia Kebab", "middle-eastern", "Asok, Bangkok", "Discover savory kebabs served with fresh sides and warm bread.", "restaurant-kebab.jpg"]
    ];
    for (const restaurant of restaurants) {
      database.run(
        `INSERT INTO restaurants (name, category_slug, location, description, image, halal_note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [...restaurant, "Ask the restaurant about current certification and food preparation."]
      );
    }
  }

  api.save();
  return api;
}

module.exports = { openDatabase };

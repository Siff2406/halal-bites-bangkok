const crypto = require("node:crypto");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const express = require("express");
const session = require("express-session");
const { openDatabase } = require("./db");

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;

if (process.env.NODE_ENV === "production" && !SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production.");
}

class SqliteSessionStore extends session.Store {
  constructor(database) {
    super();
    this.database = database;
  }

  get(sid, callback) {
    try {
      const row = this.database.get(
        "SELECT sess FROM sessions WHERE sid = ? AND expired > ?",
        [sid, Date.now()]
      );
      callback(null, row ? JSON.parse(row.sess) : null);
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sessionData, callback = () => {}) {
    try {
      const expiresAt = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + 24 * 60 * 60 * 1000;
      this.database.upsertSession(sid, sessionData, expiresAt);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, sessionData, callback = () => {}) {
    this.set(sid, sessionData, callback);
  }

  destroy(sid, callback = () => {}) {
    try {
      this.database.run("DELETE FROM sessions WHERE sid = ?", [sid]);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  clearExpiredSessions() {
    this.database.run("DELETE FROM sessions WHERE expired <= ?", [Date.now()]);
  }
}

function requireAuth(req, res, next) {
  if (req.session.user) return next();
  req.session.returnTo = req.originalUrl;
  req.session.flash = { type: "warning", message: "Please sign in to access that page." };
  res.redirect("/login");
}

function takeFlash(req) {
  const flash = req.session.flash;
  delete req.session.flash;
  return flash;
}

function validCsrfToken(req) {
  const provided = req.body._csrf;
  const expected = req.session.csrfToken;
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

async function start() {
  const database = await openDatabase();
  const app = express();
  const sessionStore = new SqliteSessionStore(database);

  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));
  app.disable("x-powered-by");
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));
  app.use("/css", express.static(path.join(__dirname, "css")));
  app.use("/images", express.static(path.join(__dirname, "images")));
  app.use("/vendor", express.static(path.join(__dirname, "vendor")));
  app.use("/js", express.static(path.join(__dirname, "js")));
  app.use(session({
    name: "halal_bites.sid",
    secret: SESSION_SECRET || "local-development-secret-change-before-deploy",
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 24 * 60 * 60 * 1000
    }
  }));
  app.use((req, res, next) => {
    if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    res.locals.currentUser = req.session.user || null;
    res.locals.csrfToken = req.session.csrfToken;
    res.locals.activePath = req.path;
    res.locals.flash = takeFlash(req);
    next();
  });
  app.use((req, res, next) => {
    if (req.method === "POST" && !validCsrfToken(req)) {
      return res.status(403).render("pages/error", {
        title: "Request expired",
        message: "The form could not be verified. Refresh the page and try again."
      });
    }
    next();
  });

  app.get("/", (req, res) => {
    const restaurants = database.all(`
      SELECT restaurants.*, categories.name AS category_name
      FROM restaurants
      JOIN categories ON categories.slug = restaurants.category_slug
      ORDER BY restaurants.id
      LIMIT 3
    `);
    const restaurantCount = database.get("SELECT COUNT(*) AS count FROM restaurants").count;
    const categoryCount = database.get("SELECT COUNT(*) AS count FROM categories").count;
    res.render("pages/home", {
      title: "Halal Bites Bangkok",
      restaurants,
      restaurantCount,
      categoryCount
    });
  });

  app.get("/about", (req, res) => {
    res.render("pages/about", { title: "About | Halal Bites Bangkok" });
  });

  app.get("/register", (req, res) => {
    if (req.session.user) return res.redirect("/");
    res.render("pages/register", {
      title: "Create Account | Halal Bites Bangkok",
      errors: [],
      values: {}
    });
  });

  app.get("/login", (req, res) => {
    if (req.session.user) return res.redirect("/");
    res.render("pages/login", {
      title: "Sign In | Halal Bites Bangkok",
      errors: [],
      values: {}
    });
  });

  app.post("/register", async (req, res, next) => {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const confirmPassword = typeof req.body.confirmPassword === "string" ? req.body.confirmPassword : "";
    const errors = [];

    if (name.length < 2 || name.length > 80) errors.push("Name must be between 2 and 80 characters.");
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push("Enter a valid email address.");
    }
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      errors.push("Password must be at least 8 characters and no more than 72 UTF-8 bytes.");
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      errors.push("Password must include at least one letter and one number.");
    }
    if (password !== confirmPassword) errors.push("Passwords do not match.");
    if (email && database.get("SELECT id FROM users WHERE email = ?", [email])) {
      errors.push("An account with that email already exists.");
    }
    if (errors.length) {
      return res.status(400).render("pages/register", {
        title: "Create Account | Halal Bites Bangkok",
        errors,
        values: { name, email }
      });
    }

    try {
      const passwordHash = await bcrypt.hash(password, 12);
      database.run("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)", [
        name, email, passwordHash
      ]);
      const user = database.get("SELECT id, name, email FROM users WHERE email = ?", [email]);
      req.session.regenerate((error) => {
        if (error) return next(error);
        req.session.user = user;
        req.session.csrfToken = crypto.randomBytes(32).toString("hex");
        req.session.save((saveError) => saveError ? next(saveError) : res.redirect("/restaurants"));
      });
    } catch (error) {
      if (database.get("SELECT id FROM users WHERE email = ?", [email])) {
        return res.status(400).render("pages/register", {
          title: "Create Account | Halal Bites Bangkok",
          errors: ["An account with that email already exists."],
          values: { name, email }
        });
      }
      next(error);
    }
  });

  app.post("/login", async (req, res, next) => {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const user = database.get(
      "SELECT id, name, email, password_hash FROM users WHERE email = ?",
      [email]
    );
    const matches = user && Buffer.byteLength(password, "utf8") <= 72
      ? await bcrypt.compare(password, user.password_hash)
      : false;

    if (!matches) {
      return res.status(400).render("pages/login", {
        title: "Sign In | Halal Bites Bangkok",
        errors: ["Email or password is incorrect."],
        values: { email }
      });
    }

    const safeUser = { id: user.id, name: user.name, email: user.email };
    const returnTo = typeof req.session.returnTo === "string"
      && req.session.returnTo.startsWith("/")
      && !req.session.returnTo.startsWith("//")
      ? req.session.returnTo
      : "/restaurants";
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = safeUser;
      req.session.csrfToken = crypto.randomBytes(32).toString("hex");
      req.session.save((saveError) => saveError ? next(saveError) : res.redirect(returnTo));
    });
  });

  app.post("/logout", requireAuth, (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("halal_bites.sid", { httpOnly: true, sameSite: "lax" });
      res.redirect("/");
    });
  });

  app.get("/restaurants", requireAuth, (req, res) => {
    const categories = database.all("SELECT slug, name FROM categories ORDER BY id");
    const requestedCategory = typeof req.query.category === "string" ? req.query.category : "";
    const selectedCategory = categories.some((category) => category.slug === requestedCategory)
      ? requestedCategory
      : "";
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const conditions = [];
    const values = [];

    if (search) {
      conditions.push("(restaurants.name LIKE ? OR restaurants.location LIKE ? OR restaurants.description LIKE ?)");
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const restaurants = database.all(`
      SELECT restaurants.*, categories.name AS category_name
      FROM restaurants
      JOIN categories ON categories.slug = restaurants.category_slug
      ${where}
      ORDER BY restaurants.id
    `, values);

    res.render("pages/restaurants", {
      title: "Restaurants | Halal Bites Bangkok",
      restaurants,
      categories,
      selectedCategory,
      search
    });
  });

  app.get("/categories", requireAuth, (req, res) => {
    const categories = database.all("SELECT * FROM categories ORDER BY id")
      .map((category) => ({
        ...category,
        popular_choices: category.popular_choices.split(",")
      }));
    res.render("pages/categories", { title: "Categories | Halal Bites Bangkok", categories });
  });

  app.get("/halal-guide", requireAuth, (req, res) => {
    res.render("pages/guide", { title: "Halal Guide | Halal Bites Bangkok" });
  });

  app.use((req, res) => {
    res.status(404).render("pages/error", {
      title: "Page not found",
      message: "The page you are looking for does not exist."
    });
  });

  app.use((error, req, res, next) => {
    console.error(error);
    if (res.headersSent) return next(error);
    res.status(500).render("pages/error", {
      title: "Something went wrong",
      message: "The server could not complete your request. Please try again."
    });
  });

  setInterval(() => sessionStore.clearExpiredSessions(), 60 * 60 * 1000).unref();
  app.listen(PORT, () => console.log(`Halal Bites Bangkok is running at http://localhost:${PORT}`));
}

start().catch((error) => {
  console.error("Could not start the application:", error);
  process.exitCode = 1;
});

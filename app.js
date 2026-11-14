const crypto = require("node:crypto");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const express = require("express");
const session = require("express-session");
const { all, createDatabase, get, run } = require("./db");
const { mailConfigured, sendMailInBackground } = require("./mailer");

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;
// Links in emails are built from this fixed address, never from the request's Host header.
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
const CONTACT_TO = process.env.CONTACT_TO || process.env.SMTP_USER;
const RESET_LINK_MINUTES = 30;
const CONTACT_TOPICS = {
  "restaurant-suggestion": "Restaurant Suggestion",
  "website-feedback": "Website Feedback",
  "general-question": "General Question"
};

if (process.env.NODE_ENV === "production" && !SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production.");
}

class MysqlSessionStore extends session.Store {
  constructor(database) {
    super();
    this.database = database;
  }

  async get(sid, callback) {
    try {
      const row = await get(
        this.database,
        "SELECT sess FROM sessions WHERE sid = ? AND expired > ?",
        [sid, Date.now()]
      );
      callback(null, row ? JSON.parse(row.sess) : null);
    } catch (error) {
      callback(error);
    }
  }

  async set(sid, sessionData, callback = () => {}) {
    try {
      const expiresAt = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + 24 * 60 * 60 * 1000;
      await run(
        this.database,
        `INSERT INTO sessions (sid, sess, expired)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE sess = VALUES(sess), expired = VALUES(expired)`,
        [sid, JSON.stringify(sessionData), expiresAt]
      );
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  async touch(sid, sessionData, callback = () => {}) {
    await this.set(sid, sessionData, callback);
  }

  async destroy(sid, callback = () => {}) {
    try {
      await run(this.database, "DELETE FROM sessions WHERE sid = ?", [sid]);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  async clearExpiredSessions() {
    await run(this.database, "DELETE FROM sessions WHERE expired <= ?", [Date.now()]);
  }
}

const OCCASION_TAGS = ["Family meal", "With friends", "Café & chill", "Quick bite"];

function trimmedText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function requireAuth(req, res, next) {
  if (req.session.user) return next();
  // Only pages can be returned to; a form action would 404 as a GET after sign-in.
  if (req.method === "GET") req.session.returnTo = req.originalUrl;
  req.session.flash = { type: "warning", message: "Please sign in to access that page." };
  res.redirect("/login");
}

function takeFlash(req) {
  const flash = req.session.flash;
  delete req.session.flash;
  return flash;
}

function validCsrfToken(req) {
  const provided = req.body?._csrf;
  const expected = req.session.csrfToken;
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

// Failed sign-ins per IP address, kept in memory: { count, resetAt }.
const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginFailures = new Map();

function loginBlocked(ip) {
  const entry = loginFailures.get(ip);
  if (entry && entry.resetAt <= Date.now()) loginFailures.delete(ip);
  return loginFailures.has(ip) && loginFailures.get(ip).count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(ip) {
  const entry = loginFailures.get(ip) || { count: 0, resetAt: Date.now() + LOGIN_WINDOW_MS };
  entry.count += 1;
  loginFailures.set(ip, entry);
}

// Counts requests per IP address for one form and reports when the limit is passed.
function tooManyRequests(counters, ip, limit, windowMs) {
  const entry = counters.get(ip);
  if (!entry || entry.resetAt <= Date.now()) {
    counters.set(ip, { count: 1, resetAt: Date.now() + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}
const resetRequests = new Map();
const contactRequests = new Map();

function passwordErrors(password, confirmPassword) {
  const errors = [];
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    errors.push("Password must be at least 8 characters and no more than 72 UTF-8 bytes.");
  } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.push("Password must include at least one letter and one number.");
  }
  if (password !== confirmPassword) errors.push("Passwords do not match.");
  return errors;
}

function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function positiveIntegerId(value) {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

async function start() {
  const database = await createDatabase();
  const app = express();
  const sessionStore = new MysqlSessionStore(database);
  // Compared against when the email is unknown, so both cases take the same time.
  const dummyPasswordHash = await bcrypt.hash(crypto.randomBytes(16).toString("hex"), 12);

  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));
  app.disable("x-powered-by");
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
        + "script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin"
    });
    // Defaults so the error page can still render if a request fails before the session loads.
    Object.assign(res.locals, { currentUser: null, csrfToken: "", activePath: req.path, flash: null });
    next();
  });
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
    res.locals.occasionTags = OCCASION_TAGS;
    next();
  });
  app.use(async (req, res, next) => {
    if (!req.session.user) return next();
    const savedCount = await get(database,
      "SELECT COUNT(*) AS count FROM saved_restaurants WHERE user_id = ?",
      [req.session.user.id]
    );
    res.locals.savedCount = savedCount.count;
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

  app.get("/", async (req, res) => {
    const restaurants = req.session.user
      ? await all(database, `
        SELECT restaurants.*, categories.name AS category_name
        FROM restaurants
        JOIN categories ON categories.slug = restaurants.category_slug
        ORDER BY restaurants.id
        LIMIT 3
      `)
      : [];
    const restaurantCount = (await get(database, "SELECT COUNT(*) AS count FROM restaurants")).count;
    const categoryCount = (await get(database, "SELECT COUNT(*) AS count FROM categories")).count;
    res.render("pages/home", {
      title: "Halal Bites Bangkok",
      restaurants,
      restaurantCount,
      categoryCount
    });
  });

  app.get("/about", (req, res) => {
    res.render("pages/about", {
      title: "About | Halal Bites Bangkok",
      contactTopics: CONTACT_TOPICS,
      contactErrors: [],
      contactValues: {}
    });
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
    if (!validEmail(email)) errors.push("Enter a valid email address.");
    errors.push(...passwordErrors(password, confirmPassword));
    if (email && await get(database, "SELECT id FROM users WHERE email = ?", [email])) {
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
      await run(database, "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)", [
        name, email, passwordHash
      ]);
      const user = await get(database, "SELECT id, name, email FROM users WHERE email = ?", [email]);
      sendMailInBackground({
        to: email,
        subject: "Welcome to Halal Bites Bangkok",
        text: `Hi ${name},\n\nYour account is ready. Sign in any time to save restaurants, rate your visits and keep private notes:\n${APP_URL}/login\n\n`
          + "Restaurant details on the site come from public guides. Always confirm halal certification, ingredients and preparation with the restaurant.\n\n"
          + "If you did not create this account, you can ignore this email.\n\nHalal Bites Bangkok"
      });
      req.session.regenerate((error) => {
        if (error) return next(error);
        req.session.user = user;
        req.session.csrfToken = crypto.randomBytes(32).toString("hex");
        req.session.save((saveError) => saveError ? next(saveError) : res.redirect("/restaurants"));
      });
    } catch (error) {
      if (await get(database, "SELECT id FROM users WHERE email = ?", [email])) {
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
    if (loginBlocked(req.ip)) {
      return res.status(429).render("pages/login", {
        title: "Sign In | Halal Bites Bangkok",
        errors: ["Too many failed sign-in attempts. Please wait 15 minutes and try again."],
        values: { email }
      });
    }
    const user = await get(database,
      "SELECT id, name, email, password_hash FROM users WHERE email = ?",
      [email]
    );
    const matches = Buffer.byteLength(password, "utf8") <= 72
      && await bcrypt.compare(password, user ? user.password_hash : dummyPasswordHash)
      && Boolean(user);

    if (!matches) {
      recordLoginFailure(req.ip);
      return res.status(400).render("pages/login", {
        title: "Sign In | Halal Bites Bangkok",
        errors: ["Email or password is incorrect."],
        values: { email }
      });
    }

    loginFailures.delete(req.ip);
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

  app.get("/restaurants", requireAuth, async (req, res) => {
    const categories = await all(database, "SELECT slug, name FROM categories ORDER BY id");
    const requestedCategory = typeof req.query.category === "string" ? req.query.category : "";
    const selectedCategory = categories.some((category) => category.slug === requestedCategory)
      ? requestedCategory
      : "";
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const conditions = [];
    const values = [req.session.user.id];

    if (selectedCategory) {
      conditions.push("restaurants.category_slug = ?");
      values.push(selectedCategory);
    }
    if (search) {
      conditions.push("(restaurants.name LIKE ? OR restaurants.location LIKE ? OR restaurants.description LIKE ?)");
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const restaurants = await all(database, `
      SELECT restaurants.*, categories.name AS category_name,
             saved_restaurants.status AS saved_status
      FROM restaurants
      JOIN categories ON categories.slug = restaurants.category_slug
      LEFT JOIN saved_restaurants
        ON saved_restaurants.restaurant_id = restaurants.id
       AND saved_restaurants.user_id = ?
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

  app.get("/categories", requireAuth, async (req, res) => {
    const categories = (await all(database, "SELECT * FROM categories ORDER BY id"))
      .map((category) => ({
        ...category,
        popular_choices: category.popular_choices.split(",")
      }));
    res.render("pages/categories", { title: "Categories | Halal Bites Bangkok", categories });
  });

  app.get("/restaurants/:id", requireAuth, async (req, res) => {
    const restaurantId = positiveIntegerId(req.params.id);
    if (!restaurantId) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }

    const restaurant = await get(database, `
      SELECT restaurants.*, categories.name AS category_name
      FROM restaurants
      JOIN categories ON categories.slug = restaurants.category_slug
      WHERE restaurants.id = ?
    `, [restaurantId]);

    if (!restaurant) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }
    res.render("pages/restaurant-detail", {
      title: `${restaurant.name} | Halal Bites Bangkok`,
      restaurant,
      savedRestaurant: await get(database, `
        SELECT status, note, rating, must_order, occasion_tag, personal_halal_note
        FROM saved_restaurants
        WHERE user_id = ? AND restaurant_id = ?
      `, [req.session.user.id, restaurantId])
    });
  });

  // One-click save from the restaurant list. Never overwrites an existing entry.
  app.post("/restaurants/:id/quick-save", requireAuth, async (req, res) => {
    const restaurantId = positiveIntegerId(req.params.id);
    if (!restaurantId
      || !await get(database, "SELECT id FROM restaurants WHERE id = ?", [restaurantId])) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }
    await run(database, `
      INSERT INTO saved_restaurants (user_id, restaurant_id, status)
      VALUES (?, ?, 'want_to_try')
      ON DUPLICATE KEY UPDATE status = status
    `, [req.session.user.id, restaurantId]);
    req.session.flash = { type: "success", message: "Saved to your list as “Want to try”." };
    res.redirect("/restaurants");
  });

  app.post("/restaurants/:id/save", requireAuth, async (req, res) => {
    const restaurantId = positiveIntegerId(req.params.id);
    if (!restaurantId) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }

    const status = req.body.status;
    const note = trimmedText(req.body.note);
    const mustOrder = trimmedText(req.body.must_order);
    const occasionTag = trimmedText(req.body.occasion_tag);
    const personalHalalNote = trimmedText(req.body.personal_halal_note);
    const ratingText = trimmedText(req.body.rating);
    const rating = /^[1-5]$/.test(ratingText) ? Number(ratingText) : null;
    const backTo = req.body.from === "my-list" ? "/my-list" : `/restaurants/${restaurantId}`;
    const errors = [];

    if (!["want_to_try", "visited"].includes(status)) errors.push("Choose a valid visit status.");
    if (Array.from(note).length > 500) errors.push("Keep your note within 500 characters.");
    if (Array.from(mustOrder).length > 150) errors.push("Keep “Must order” within 150 characters.");
    if (Array.from(personalHalalNote).length > 100) errors.push("Keep your halal check note within 100 characters.");
    if (occasionTag && !OCCASION_TAGS.includes(occasionTag)) errors.push("Choose an occasion from the list.");
    if (ratingText && rating === null) errors.push("Rating must be a whole number from 1 to 5.");
    if (rating !== null && status !== "visited") errors.push("You can rate a restaurant only after you have visited it.");
    if (errors.length) {
      req.session.flash = { type: "danger", message: errors.join(" ") };
      return res.redirect(backTo);
    }
    if (!await get(database, "SELECT id FROM restaurants WHERE id = ?", [restaurantId])) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }
    await run(database, `
      INSERT INTO saved_restaurants
        (user_id, restaurant_id, status, note, rating, must_order, occasion_tag, personal_halal_note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        status = VALUES(status), note = VALUES(note), rating = VALUES(rating),
        must_order = VALUES(must_order), occasion_tag = VALUES(occasion_tag),
        personal_halal_note = VALUES(personal_halal_note)
    `, [
      req.session.user.id, restaurantId, status, note, rating,
      mustOrder || null, occasionTag || null, personalHalalNote || null
    ]);
    req.session.flash = { type: "success", message: "Restaurant saved to your personal list." };
    res.redirect(backTo);
  });

  app.post("/restaurants/:id/unsave", requireAuth, async (req, res) => {
    const restaurantId = positiveIntegerId(req.params.id);
    if (!restaurantId) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }
    if (!await get(database, "SELECT id FROM restaurants WHERE id = ?", [restaurantId])) {
      return res.status(404).render("pages/error", {
        title: "Restaurant not found",
        message: "That restaurant does not exist."
      });
    }
    await run(database,
      "DELETE FROM saved_restaurants WHERE user_id = ? AND restaurant_id = ?",
      [req.session.user.id, restaurantId]
    );
    req.session.flash = { type: "success", message: "Restaurant removed from your personal list." };
    res.redirect("/my-list");
  });

  app.get("/my-list", requireAuth, async (req, res) => {
    const requestedStatus = typeof req.query.status === "string" ? req.query.status : "";
    const selectedStatus = ["want_to_try", "visited"].includes(requestedStatus)
      ? requestedStatus
      : "";
    // One query for the member's whole list; stats and the status filter are worked out here.
    const saved = await all(database, `
      SELECT restaurants.*, categories.name AS category_name,
             saved_restaurants.status AS saved_status,
             saved_restaurants.note AS saved_note,
             saved_restaurants.rating AS saved_rating,
             saved_restaurants.must_order AS saved_must_order,
             saved_restaurants.occasion_tag AS saved_occasion_tag,
             saved_restaurants.personal_halal_note AS saved_halal_note
      FROM saved_restaurants
      JOIN restaurants ON restaurants.id = saved_restaurants.restaurant_id
      JOIN categories ON categories.slug = restaurants.category_slug
      WHERE saved_restaurants.user_id = ?
      ORDER BY saved_restaurants.updated_at DESC, saved_restaurants.id DESC
    `, [req.session.user.id]);

    const visitedCount = saved.filter((item) => item.saved_status === "visited").length;
    const categoryCounts = {};
    let topCategory = "";
    for (const item of saved) {
      categoryCounts[item.category_name] = (categoryCounts[item.category_name] || 0) + 1;
      if (!topCategory || categoryCounts[item.category_name] > categoryCounts[topCategory]) {
        topCategory = item.category_name;
      }
    }
    const passport = {
      total: saved.length,
      visited: visitedCount,
      percent: saved.length ? Math.round((visitedCount / saved.length) * 100) : 0,
      topCategory,
      fiveStar: saved.filter((item) => item.saved_rating === 5).length
    };
    const randomChoices = saved.map((item) => ({
      name: item.name,
      meta: `${item.category_name} · ${item.location}`,
      image: `/images/${item.image}`,
      status: item.saved_status,
      mustOrder: item.saved_must_order || "",
      note: item.saved_note || "",
      link: `/restaurants/${item.id}`
    }));

    res.render("pages/my-list", {
      title: "My List | Halal Bites Bangkok",
      restaurants: selectedStatus
        ? saved.filter((item) => item.saved_status === selectedStatus)
        : saved,
      selectedStatus,
      passport,
      // "<" is escaped so member text cannot close the JSON script tag.
      randomJson: JSON.stringify(randomChoices).replace(/</g, "\\u003c")
    });
  });

  app.post("/contact", async (req, res) => {
    const values = {
      name: trimmedText(req.body.name),
      email: trimmedText(req.body.email).toLowerCase(),
      topic: trimmedText(req.body.topic),
      message: trimmedText(req.body.message)
    };
    const errors = [];

    if (values.name.length < 2 || values.name.length > 80) errors.push("Name must be between 2 and 80 characters.");
    if (!validEmail(values.email)) errors.push("Enter a valid email address.");
    if (!Object.hasOwn(CONTACT_TOPICS, values.topic)) errors.push("Choose a topic from the list.");
    if (values.message.length < 10 || Array.from(values.message).length > 1000) {
      errors.push("Message must be between 10 and 1000 characters.");
    }
    if (!errors.length && tooManyRequests(contactRequests, req.ip, 5, 60 * 60 * 1000)) {
      errors.push("You have sent several messages already. Please try again in an hour.");
    }
    if (errors.length) {
      return res.status(400).render("pages/about", {
        title: "About | Halal Bites Bangkok",
        contactTopics: CONTACT_TOPICS,
        contactErrors: errors,
        contactValues: values
      });
    }

    await run(database,
      "INSERT INTO contact_messages (name, email, topic, message) VALUES (?, ?, ?, ?)",
      [values.name, values.email, values.topic, values.message]
    );
    if (CONTACT_TO) {
      sendMailInBackground({
        to: CONTACT_TO,
        replyTo: values.email,
        subject: `[Halal Bites] ${CONTACT_TOPICS[values.topic]} from ${values.name.replace(/[\r\n]+/g, " ")}`,
        text: `Name: ${values.name}\nEmail: ${values.email}\nTopic: ${CONTACT_TOPICS[values.topic]}\n\n${values.message}`
      });
    }
    req.session.flash = { type: "success", message: "Thank you. Your message has been sent." };
    res.redirect("/about#contact");
  });

  app.get("/forgot-password", (req, res) => {
    res.render("pages/forgot-password", {
      title: "Forgot Password | Halal Bites Bangkok",
      errors: [],
      values: {},
      sent: false
    });
  });

  app.post("/forgot-password", async (req, res) => {
    const email = trimmedText(req.body.email).toLowerCase();
    const page = { title: "Forgot Password | Halal Bites Bangkok", errors: [], values: { email }, sent: false };

    if (!validEmail(email)) {
      page.errors.push("Enter a valid email address.");
      return res.status(400).render("pages/forgot-password", page);
    }
    if (tooManyRequests(resetRequests, req.ip, 5, 15 * 60 * 1000)) {
      page.errors.push("Too many reset requests. Please wait 15 minutes and try again.");
      return res.status(429).render("pages/forgot-password", page);
    }

    const user = await get(database, "SELECT id, name, email FROM users WHERE email = ?", [email]);
    if (user) {
      // Only the hash is stored, so a copy of the database cannot be used to reset passwords.
      const token = crypto.randomBytes(32).toString("hex");
      await run(database, "DELETE FROM password_resets WHERE user_id = ? OR expires_at <= ?", [user.id, Date.now()]);
      await run(database,
        "INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
        [user.id, hashToken(token), Date.now() + RESET_LINK_MINUTES * 60 * 1000]
      );
      sendMailInBackground({
        to: user.email,
        subject: "Reset your Halal Bites Bangkok password",
        text: `Hi ${user.name},\n\nUse this link to choose a new password. It works once and expires in ${RESET_LINK_MINUTES} minutes:\n`
          + `${APP_URL}/reset-password/${token}\n\n`
          + "If you did not ask for this, ignore this email and your password stays the same.\n\nHalal Bites Bangkok"
      });
    }
    // Same answer whether or not the account exists, so emails cannot be guessed here.
    page.sent = true;
    res.render("pages/forgot-password", page);
  });

  async function findPasswordReset(token) {
    if (!/^[0-9a-f]{64}$/.test(token)) return null;
    return get(database, `
      SELECT password_resets.user_id, users.name, users.email
      FROM password_resets
      JOIN users ON users.id = password_resets.user_id
      WHERE password_resets.token_hash = ? AND password_resets.expires_at > ?
    `, [hashToken(token), Date.now()]);
  }

  function renderExpiredReset(res) {
    res.status(400).render("pages/error", {
      title: "Reset link not valid",
      message: "This reset link has expired or was already used. Request a new one from the “Forgot password?” link on the sign-in page."
    });
  }

  app.get("/reset-password/:token", async (req, res) => {
    if (!await findPasswordReset(req.params.token)) return renderExpiredReset(res);
    res.render("pages/reset-password", {
      title: "New Password | Halal Bites Bangkok",
      token: req.params.token,
      errors: []
    });
  });

  app.post("/reset-password/:token", async (req, res, next) => {
    const reset = await findPasswordReset(req.params.token);
    if (!reset) return renderExpiredReset(res);

    const password = typeof req.body.password === "string" ? req.body.password : "";
    const confirmPassword = typeof req.body.confirmPassword === "string" ? req.body.confirmPassword : "";
    const errors = passwordErrors(password, confirmPassword);
    if (errors.length) {
      return res.status(400).render("pages/reset-password", {
        title: "New Password | Halal Bites Bangkok",
        token: req.params.token,
        errors
      });
    }

    await run(database, "UPDATE users SET password_hash = ? WHERE id = ?", [
      await bcrypt.hash(password, 12), reset.user_id
    ]);
    await run(database, "DELETE FROM password_resets WHERE user_id = ?", [reset.user_id]);
    // Sign the member out everywhere; whoever had the old password loses access.
    await run(database, "DELETE FROM sessions WHERE sess LIKE ?", [`%"user":{"id":${reset.user_id},%`]);
    sendMailInBackground({
      to: reset.email,
      subject: "Your Halal Bites Bangkok password was changed",
      text: `Hi ${reset.name},\n\nYour password was just changed. If this was not you, reset it again right away:\n${APP_URL}/forgot-password\n\nHalal Bites Bangkok`
    });
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.flash = { type: "success", message: "Password updated. Sign in with your new password." };
      req.session.save((saveError) => saveError ? next(saveError) : res.redirect("/login"));
    });
  });

  app.get("/halal-guide", (req, res) => {
    res.render("pages/guide", { title: "Halal Guide | Halal Bites Bangkok" });
  });

  app.use((req, res) => {
    res.status(404).render("pages/error", {
      title: "Page not found",
      message: "The page you are looking for does not exist."
    });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    // Malformed or oversized form bodies are the sender's mistake, not a server fault.
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).render("pages/error", {
        title: "Request not accepted",
        message: "The request could not be read. Go back and try again."
      });
    }
    console.error(error);
    res.status(500).render("pages/error", {
      title: "Something went wrong",
      message: "The server could not complete your request. Please try again."
    });
  });

  setInterval(() => {
    sessionStore.clearExpiredSessions().catch((error) => {
      console.error("Could not remove expired sessions:", error);
    });
    for (const counters of [loginFailures, resetRequests, contactRequests]) {
      for (const [ip, entry] of counters) {
        if (entry.resetAt <= Date.now()) counters.delete(ip);
      }
    }
  }, 60 * 60 * 1000).unref();
  if (!mailConfigured) console.warn("SMTP_USER and SMTP_PASS are not set: emails will not be sent.");
  if (process.env.NODE_ENV === "production" && !process.env.APP_URL) {
    console.warn("APP_URL is not set: links in emails will point to localhost.");
  }
  app.listen(PORT, () => console.log(`Halal Bites Bangkok is running at http://localhost:${PORT}`));
}

start().catch((error) => {
  console.error("Could not start the application:", error);
  process.exitCode = 1;
});

const mysql = require("mysql2/promise");

async function createDatabase() {
  const requiredVariables = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];
  const missingVariables = requiredVariables.filter((name) => !process.env[name]);
  if (missingVariables.length) {
    throw new Error(`Missing database configuration: ${missingVariables.join(", ")}`);
  }

  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true
  });

  try {
    await pool.query("SELECT 1");
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

async function get(database, sql, values = []) {
  const [rows] = await database.execute(sql, values);
  return rows[0];
}

async function all(database, sql, values = []) {
  const [rows] = await database.execute(sql, values);
  return rows;
}

async function run(database, sql, values = []) {
  const [result] = await database.execute(sql, values);
  return result;
}

module.exports = { all, createDatabase, get, run };

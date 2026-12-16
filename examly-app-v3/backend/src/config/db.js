const mysql = require("mysql2/promise");
require("dotenv").config();

const isRemoteDB =
  process.env.DB_SSL === "true" ||
  (process.env.DB_HOST &&
    process.env.DB_HOST !== "127.0.0.1" &&
    process.env.DB_HOST !== "localhost");

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD ?? "",
  database: process.env.DB_NAME || "examly_db",
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  timezone: "Z",
  dateStrings: false,
  ...(isRemoteDB && {
    ssl: {
      minVersion: "TLSv1.2",
      rejectUnauthorized: true,
    },
  }),
});

pool.on("connection", (conn) => {
  conn.query("SET time_zone = '+00:00'");
});

async function testConnection() {
  try {
    const conn = await pool.getConnection();
    await conn.query("SET time_zone = '+00:00'");
    console.log(
      "✅ Kết nối MySQL thành công tới CSDL:",
      process.env.DB_NAME || "examly_db",
    );
    conn.release();
    return true;
  } catch (err) {
    console.error("❌ Lỗi kết nối MySQL:", err.message);
    return false;
  }
}

module.exports = { pool, testConnection };

const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

async function initDatabase() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD ?? "",
    multipleStatements: true,
  });

  try {
    const schemaPath = path.resolve(__dirname, "../../../database/schema.sql");
    const seedPath = path.resolve(__dirname, "../../../database/seed.sql");

    console.log("📦 Đang khởi tạo cấu trúc 13 bảng CSDL (schema.sql)...");
    const schemaSql = fs.readFileSync(schemaPath, "utf8");
    await conn.query(schemaSql);

    console.log("🌱 Đang nạp dữ liệu mẫu học thuật PTIT (seed.sql)...");
    const seedSql = fs.readFileSync(seedPath, "utf8");
    await conn.query(seedSql);

    // Băm mật khẩu chuẩn bằng bcryptjs cho toàn bộ tài khoản mẫu
    const hash = await bcrypt.hash("Examly@123", 10);
    await conn.query("UPDATE examly_db.USER SET password = ?", [hash]);

    console.log("✅ Khởi tạo CSDL examly_db v3.0 hoàn tất!");
    console.log("   - Giảng viên : gv.nguyen001@ptithcm.edu.vn / Examly@123");
    console.log(
      "   - Sinh viên  : n24dccn159@student.ptithcm.edu.vn / Examly@123",
    );
  } catch (err) {
    console.error("❌ Lỗi khởi tạo CSDL:", err);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

initDatabase();

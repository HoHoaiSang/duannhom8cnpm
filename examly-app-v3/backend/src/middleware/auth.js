const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");

const JWT_SECRET =
  process.env.JWT_SECRET || "examly_ptit_v2_super_secret_key_2026_change_in_prod";

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : req.query.token || null;

    if (!token) {
      return res
        .status(401)
        .json({ message: "Vui lòng đăng nhập để tiếp tục." });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const [rows] = await pool.query(
      `SELECT user_id, username, full_name, email, student_code, phone, role, is_active
       FROM USER
       WHERE user_id = ?`,
      [decoded.user_id]
    );

    if (!rows.length) {
      return res.status(401).json({ message: "Tài khoản không tồn tại." });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res
        .status(403)
        .json({ message: "Tài khoản đã bị vô hiệu hóa." });
    }

    req.user = user;
    next();
  } catch (err) {
    return res
      .status(401)
      .json({ message: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ." });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền truy cập chức năng này." });
    }
    next();
  };
}

module.exports = {
  requireAuth,
  authenticate: requireAuth,
  requireRole,
  JWT_SECRET,
};

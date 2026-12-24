const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");
const { JWT_SECRET } = require("../middleware/auth");
const {
  isValidEmail,
  isStrongPassword,
  isValidPhone,
  generateOtp,
  generateUniqueUsername,
} = require("../utils/helpers");

const OTP_MINUTES = Number(process.env.OTP_EXPIRE_MINUTES || 5);
const DEMO_SHOW_OTP = String(process.env.DEMO_SHOW_OTP || "true") === "true";

const DEMO_ACCOUNTS = [
  "gv.nguyen001@ptithcm.edu.vn",
  "n24dccn159@student.ptithcm.edu.vn",
];

function signUserToken(user) {
  return jwt.sign(
    { user_id: user.user_id, role: user.role, email: user.email },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" },
  );
}

function sanitizeUser(u) {
  return {
    user_id: u.user_id,
    username: u.username,
    full_name: u.full_name,
    email: u.email,
    student_code: u.student_code,
    phone: u.phone,
    role: u.role,
  };
}

function normalizeVietnameseWord(word = "") {
  return String(word)
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

const STUDENT_EMAIL_RE =
  /^n(\d+)([a-z]+)(00[1-9]|0[1-9]\d|[1-9]\d{2})@student\.ptithcm\.edu\.vn$/;
const LECTURER_EMAIL_RE =
  /^gv\.([a-z]+)(00[1-9]|0[1-9]\d|[1-9]\d{2})@ptithcm\.edu\.vn$/;
const STUDENT_CODE_RE = /^N(\d+)([A-Z]+)(00[1-9]|0[1-9]\d|[1-9]\d{2})$/;
const LECTURER_CODE_RE = /^GV0(00[1-9]|0[1-9]\d|[1-9]\d{2})$/;

function validateRegisterIdentity({ role, full_name, email, student_code }) {
  const name = String(full_name || "").trim();
  const mail = String(email || "").trim();
  const code = String(student_code || "").trim();

  if (!name) {
    return "Vui lòng nhập đầy đủ Họ và tên!";
  }

  if (role === "Student") {
    const emailMatch = mail.match(STUDENT_EMAIL_RE);
    if (!emailMatch) {
      return "Email sinh viên sai định dạng! Mẫu đúng: n + số tự nhiên + mã ngành viết thường + số 001–999 + @student.ptithcm.edu.vn (vd: n24dccn159@student.ptithcm.edu.vn).";
    }
    const expectedCode = `N${emailMatch[1]}${emailMatch[2].toUpperCase()}${emailMatch[3]}`;
    if (!STUDENT_CODE_RE.test(code)) {
      return `MSSV sai định dạng! Mẫu đúng: N + số tự nhiên + mã ngành in HOA + số 001–999 (vd: ${expectedCode}).`;
    }
    if (code !== expectedCode) {
      return `MSSV bắt buộc phải khớp với email (phải là ${expectedCode})!`;
    }
    return null;
  }

  if (role === "Lecturer") {
    const nameParts = name.split(/\s+/).filter(Boolean);
    const lastWord = normalizeVietnameseWord(nameParts[nameParts.length - 1]);
    if (!lastWord || !/^[a-z]+$/.test(lastWord)) {
      return "Họ và tên giảng viên không hợp lệ (từ cuối của tên phải chỉ gồm chữ cái)!";
    }
    const emailMatch = mail.match(LECTURER_EMAIL_RE);
    if (!emailMatch) {
      return `Email giảng viên sai định dạng! Mẫu đúng: gv.${lastWord} + số 001–999 + @ptithcm.edu.vn (vd: gv.${lastWord}001@ptithcm.edu.vn).`;
    }
    if (emailMatch[1] !== lastWord) {
      return `Tên trong email ("${emailMatch[1]}") phải viết thường không dấu và trùng với từ cuối của Họ và tên ("${lastWord}")!`;
    }
    const expectedCode = `GV0${emailMatch[2]}`;
    if (!LECTURER_CODE_RE.test(code)) {
      return `Mã giảng viên sai định dạng! Mẫu đúng: GV0001–GV0999 (vd: ${expectedCode}).`;
    }
    if (code !== expectedCode) {
      return `Mã giảng viên bắt buộc phải khớp với email (phải là ${expectedCode})!`;
    }
    return null;
  }

  return "Vai trò tài khoản không hợp lệ!";
}

function getCodeDuplicateMessage(role) {
  if (role === "Lecturer") return "Mã GV này đã có tài khoản";
  if (role === "Student") return "MSSV này đã có tài khoản";
  return "Mã GV/MSSV này đã có tài khoản";
}

function getLecturerCodeDigits(role, cleanCode) {
  if (role !== "Lecturer") return null;
  const match = String(cleanCode || "").match(LECTURER_CODE_RE);
  return match ? match[1] : null;
}

async function findExistingRegisterRows(db, cleanEmail, cleanCode, role) {
  const lecturerDigits = getLecturerCodeDigits(role, cleanCode);
  if (lecturerDigits) {
    const emailLikePattern = `gv.%${lecturerDigits}@ptithcm.edu.vn`;
    const [rows] = await db.query(
      `SELECT email, student_code FROM USER
       WHERE LOWER(TRIM(email)) = LOWER(?)
          OR UPPER(TRIM(student_code)) = UPPER(?)
          OR LOWER(TRIM(email)) LIKE ?`,
      [cleanEmail, cleanCode, emailLikePattern],
    );
    return rows;
  }

  const [rows] = await db.query(
    `SELECT email, student_code FROM USER
     WHERE LOWER(TRIM(email)) = LOWER(?)
        OR UPPER(TRIM(student_code)) = UPPER(?)`,
    [cleanEmail, cleanCode],
  );
  return rows;
}

function getDuplicateRegisterMessage(
  existingRows,
  cleanEmail,
  cleanCode,
  role,
) {
  if (!existingRows.length) return null;

  const emailTaken = existingRows.some(
    (u) =>
      String(u.email || "")
        .trim()
        .toLowerCase() === cleanEmail,
  );
  if (emailTaken) {
    return "Email này đã có tài khoản";
  }

  const codeTaken = existingRows.some(
    (u) =>
      String(u.student_code || "")
        .trim()
        .toUpperCase() === cleanCode,
  );
  if (codeTaken) {
    return getCodeDuplicateMessage(role);
  }

  const lecturerDigits = getLecturerCodeDigits(role, cleanCode);
  if (lecturerDigits) {
    const lecturerEmailNumTaken = existingRows.some((u) => {
      const em = String(u.email || "")
        .trim()
        .toLowerCase();
      const match = em.match(LECTURER_EMAIL_RE);
      return Boolean(match && match[2] === lecturerDigits);
    });
    if (lecturerEmailNumTaken) {
      return "Mã GV này đã có tài khoản";
    }
  }

  return null;
}

// POST /api/auth/check-register (Kiểm tra định dạng & trùng tài khoản ngay từ Bước 1)
exports.checkRegister = async (req, res) => {
  // Bỏ dấu // dòng dưới để tạm khóa đăng ký từ phía backend:
  // return res.status(403).json({ ok: false, message: "Không còn trong thời gian đăng kí" });

  const { full_name, email, role, student_code } = req.body || {};

  if (!["Student", "Lecturer"].includes(role)) {
    return res
      .status(400)
      .json({ message: "Vai trò chỉ chấp nhận Sinh viên hoặc Giảng viên." });
  }

  const rawName = String(full_name || "").trim();
  const rawEmail = String(email || "").trim();
  const rawCode = String(student_code || "").trim();

  const identityError = validateRegisterIdentity({
    role,
    full_name: rawName,
    email: rawEmail,
    student_code: rawCode,
  });
  if (identityError) {
    return res.status(400).json({ message: identityError });
  }

  const cleanEmail = rawEmail.toLowerCase();
  const cleanCode = rawCode.toUpperCase();

  try {
    const existing = await findExistingRegisterRows(
      pool,
      cleanEmail,
      cleanCode,
      role,
    );
    const dupMessage = getDuplicateRegisterMessage(
      existing,
      cleanEmail,
      cleanCode,
      role,
    );
    if (dupMessage) {
      return res.status(409).json({ ok: false, message: dupMessage });
    }

    res.json({
      ok: true,
      message: "Thông tin hợp lệ, có thể tiếp tục xác thực OTP.",
    });
  } catch (err) {
    console.error("Check register error:", err);
    res
      .status(500)
      .json({ message: "Lỗi hệ thống khi kiểm tra thông tin đăng ký." });
  }
};

// POST /api/auth/register (BM01)
exports.register = async (req, res) => {
  // Bỏ dấu // dòng dưới để tạm khóa đăng ký từ phía backend:
  // return res.status(403).json({ ok: false, message: "Không còn trong thời gian đăng kí" });

  const {
    full_name,
    email,
    password,
    confirm_password,
    role,
    student_code,
    phone,
  } = req.body || {};

  if (
    !String(full_name || "").trim() ||
    !String(email || "").trim() ||
    !String(student_code || "").trim() ||
    !password ||
    !confirm_password ||
    !role
  ) {
    return res
      .status(400)
      .json({ message: "Vui lòng điền đầy đủ tất cả thông tin bắt buộc." });
  }
  if (!["Student", "Lecturer"].includes(role)) {
    return res
      .status(400)
      .json({ message: "Vai trò chỉ chấp nhận Sinh viên hoặc Giảng viên." });
  }

  const rawEmail = String(email).trim();
  const cleanName = String(full_name).trim();
  const rawCode = String(student_code).trim();
  const cleanPhone =
    phone && String(phone).trim() ? String(phone).trim() : null;

  const identityError = validateRegisterIdentity({
    role,
    full_name: cleanName,
    email: rawEmail,
    student_code: rawCode,
  });
  if (identityError) {
    return res.status(400).json({ message: identityError });
  }

  const cleanEmail = rawEmail.toLowerCase();
  const cleanCode = rawCode.toUpperCase();

  if (!isValidEmail(cleanEmail)) {
    return res
      .status(400)
      .json({ message: "Địa chỉ Email không đúng định dạng." });
  }
  if (!isValidPhone(cleanPhone)) {
    return res.status(400).json({ message: "Số điện thoại không hợp lệ." });
  }
  if (!isStrongPassword(password)) {
    return res.status(400).json({
      message:
        "Mật khẩu tối thiểu 8 ký tự, bao gồm chữ hoa, chữ thường và chữ số.",
    });
  }
  if (password !== confirm_password) {
    return res.status(400).json({ message: "Mật khẩu xác nhận không khớp." });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const existing = await findExistingRegisterRows(
      conn,
      cleanEmail,
      cleanCode,
      role,
    );
    const dupMessage = getDuplicateRegisterMessage(
      existing,
      cleanEmail,
      cleanCode,
      role,
    );
    if (dupMessage) {
      await conn.rollback();
      return res.status(409).json({ ok: false, message: dupMessage });
    }

    const username = await generateUniqueUsername(conn, cleanEmail);
    const passwordHash = await bcrypt.hash(password, 10);

    const [insertRes] = await conn.query(
      `INSERT INTO USER (username, full_name, email, student_code, phone, password, role, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
      [
        username,
        cleanName,
        cleanEmail,
        cleanCode,
        cleanPhone,
        passwordHash,
        role,
      ],
    );

    const [rows] = await conn.query(
      "SELECT user_id, username, full_name, email, student_code, phone, role FROM USER WHERE user_id = ?",
      [insertRes.insertId],
    );
    await conn.commit();

    const user = rows[0];
    const token = signUserToken(user);

    res.status(201).json({
      message: "Đăng ký tài khoản thành công!",
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    await conn.rollback();
    if (err.code === "ER_DUP_ENTRY") {
      const errMsg = String(err.sqlMessage || err.message || "").toLowerCase();
      const keyPart = errMsg.split("for key")[1] || errMsg;
      if (keyPart.includes("email")) {
        return res
          .status(409)
          .json({ ok: false, message: "Email này đã có tài khoản" });
      }
      if (keyPart.includes("student_code")) {
        return res
          .status(409)
          .json({ ok: false, message: getCodeDuplicateMessage(role) });
      }
      return res.status(409).json({
        ok: false,
        message: "Email hoặc Mã GV/MSSV này đã có tài khoản",
      });
    }
    console.error("Register error:", err);
    res.status(500).json({ message: "Lỗi hệ thống khi đăng ký tài khoản." });
  } finally {
    conn.release();
  }
};

// POST /api/auth/login (BM02)
exports.login = async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập đầy đủ Email và Mật khẩu." });
  }

  const cleanEmail = email.trim().toLowerCase();
  try {
    const [rows] = await pool.query(
      "SELECT * FROM USER WHERE email = ? OR username = ? LIMIT 1",
      [cleanEmail, cleanEmail],
    );
    if (!rows.length) {
      return res
        .status(401)
        .json({ message: "Email hoặc mật khẩu không chính xác." });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({ message: "Tài khoản đã bị vô hiệu hóa." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res
        .status(401)
        .json({ message: "Email hoặc mật khẩu không chính xác." });
    }

    const token = signUserToken(user);
    res.json({
      message: "Đăng nhập thành công!",
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ message: "Lỗi đăng nhập hệ thống." });
  }
};

// POST /api/auth/demo-login (1-Click Demo cho buổi chấm đồ án)
exports.demoLogin = async (req, res) => {
  if (!DEMO_SHOW_OTP) {
    return res
      .status(403)
      .json({ message: "Chế độ đăng nhập nhanh Demo đang bị tắt." });
  }

  const cleanEmail = String(req.body?.email || "")
    .trim()
    .toLowerCase();
  if (!DEMO_ACCOUNTS.includes(cleanEmail)) {
    return res
      .status(400)
      .json({ message: "Tài khoản không thuộc danh sách Demo được cấp phép." });
  }

  try {
    const [rows] = await pool.query(
      "SELECT * FROM USER WHERE email = ? AND is_active = TRUE LIMIT 1",
      [cleanEmail],
    );
    if (!rows.length) {
      return res.status(404).json({
        message: "Chưa khởi tạo dữ liệu mẫu. Hãy chạy `npm run init-db` trước.",
      });
    }

    const user = rows[0];
    const token = signUserToken(user);
    res.json({
      message: `Đăng nhập nhanh thành công (${user.full_name})!`,
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error("Demo login error:", err);
    res.status(500).json({ message: "Lỗi đăng nhập nhanh Demo." });
  }
};

// POST /api/auth/forgot-password (BM03 - Sinh OTP 6 số lưu trực tiếp vào bảng USER)
exports.forgotPassword = async (req, res) => {
  const { email } = req.body || {};
  if (!email || !isValidEmail(email)) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập địa chỉ Email hợp lệ." });
  }

  const cleanEmail = email.trim().toLowerCase();
  try {
    const [rows] = await pool.query(
      "SELECT user_id, full_name FROM USER WHERE email = ? AND is_active = TRUE",
      [cleanEmail],
    );
    if (!rows.length) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy tài khoản nào gắn với Email này." });
    }

    const otpCode = generateOtp();
    const expiresAt = new Date(Date.now() + OTP_MINUTES * 60 * 1000);

    await pool.query(
      "UPDATE USER SET otp_code = ?, otp_expires_at = ? WHERE user_id = ?",
      [otpCode, expiresAt, rows[0].user_id],
    );

    console.log(
      `\n📧 [EXAMLY OTP - KHÔI PHỤC MẬT KHẨU] Email: ${cleanEmail} | Mã OTP: ${otpCode} (Hết hạn sau ${OTP_MINUTES} phút)\n`,
    );

    res.json({
      message: `Đã gửi mã OTP 6 số tới ${cleanEmail} (hiệu lực ${OTP_MINUTES} phút).`,
      email: cleanEmail,
      expires_in_seconds: OTP_MINUTES * 60,
      resend_cooldown_seconds: 60,
      ...(DEMO_SHOW_OTP ? { dev_otp: otpCode } : {}),
    });
  } catch (err) {
    console.error("Forgot password error:", err);
    res.status(500).json({ message: "Lỗi khi tạo mã OTP khôi phục mật khẩu." });
  }
};

// POST /api/auth/verify-otp (Kiểm tra hợp lệ OTP 6 số trước khi sang bước đặt mật khẩu mới)
exports.verifyOtp = async (req, res) => {
  const { email, otp_code } = req.body || {};
  if (!email || !otp_code) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập Email và mã OTP 6 số." });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanOtp = String(otp_code).trim();

  try {
    const [rows] = await pool.query(
      "SELECT user_id, otp_code, otp_expires_at FROM USER WHERE email = ? AND is_active = TRUE",
      [cleanEmail],
    );
    if (!rows.length || !rows[0].otp_code || rows[0].otp_code !== cleanOtp) {
      return res.status(400).json({ message: "Mã OTP không chính xác." });
    }
    if (
      !rows[0].otp_expires_at ||
      new Date(rows[0].otp_expires_at) < new Date()
    ) {
      return res.status(400).json({
        message: `Mã OTP đã hết hạn (quá ${OTP_MINUTES} phút). Vui lòng yêu cầu gửi lại mã.`,
      });
    }

    res.json({
      valid: true,
      message: "Xác thực OTP thành công! Hãy đặt mật khẩu mới.",
    });
  } catch (err) {
    console.error("Verify OTP error:", err);
    res.status(500).json({ message: "Lỗi xác thực mã OTP." });
  }
};

// POST /api/auth/reset-password (BM03 - Đặt lại mật khẩu sau khi xác thực OTP)
exports.resetPassword = async (req, res) => {
  const { email, otp_code, new_password, confirm_password } = req.body || {};
  if (!email || !otp_code || !new_password || !confirm_password) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập đầy đủ thông tin khôi phục mật khẩu." });
  }
  if (!isStrongPassword(new_password)) {
    return res.status(400).json({
      message:
        "Mật khẩu mới tối thiểu 8 ký tự, gồm chữ hoa, chữ thường và chữ số.",
    });
  }
  if (new_password !== confirm_password) {
    return res
      .status(400)
      .json({ message: "Xác nhận mật khẩu mới không khớp." });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanOtp = String(otp_code).trim();

  try {
    const [rows] = await pool.query(
      "SELECT user_id, otp_code, otp_expires_at FROM USER WHERE email = ? AND is_active = TRUE",
      [cleanEmail],
    );
    if (!rows.length || !rows[0].otp_code || rows[0].otp_code !== cleanOtp) {
      return res.status(400).json({ message: "Mã OTP không chính xác." });
    }
    if (
      !rows[0].otp_expires_at ||
      new Date(rows[0].otp_expires_at) < new Date()
    ) {
      return res.status(400).json({
        message: "Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.",
      });
    }

    const hash = await bcrypt.hash(new_password, 10);
    const [upd] = await pool.query(
      `UPDATE USER
       SET password = ?, otp_code = NULL, otp_expires_at = NULL
       WHERE user_id = ? AND otp_code = ? AND otp_expires_at >= ?`,
      [hash, rows[0].user_id, cleanOtp, new Date()],
    );
    if (upd.affectedRows === 0) {
      return res.status(400).json({
        message: "Mã OTP không chính xác hoặc đã hết hạn. Vui lòng thử lại.",
      });
    }

    res.json({
      message:
        "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập ngay bây giờ.",
    });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ message: "Lỗi khi đặt lại mật khẩu." });
  }
};

// GET /api/auth/me
exports.getMe = (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
};

// PUT /api/auth/profile (BM05 - Cập nhật thông tin cá nhân, giữ nguyên email và MSSV/Mã GV)
exports.updateProfile = async (req, res) => {
  const { full_name, phone } = req.body || {};
  if (typeof full_name !== "string" || !full_name.trim()) {
    return res.status(400).json({ message: "Họ và tên không được để trống." });
  }

  const cleanName = full_name.trim();
  const cleanPhone =
    phone && String(phone).trim() ? String(phone).trim() : null;

  if (!isValidPhone(cleanPhone)) {
    return res.status(400).json({ message: "Số điện thoại không hợp lệ." });
  }

  try {
    await pool.query(
      "UPDATE USER SET full_name = ?, phone = ? WHERE user_id = ?",
      [cleanName, cleanPhone, req.user.user_id],
    );

    const [rows] = await pool.query(
      "SELECT user_id, username, full_name, email, student_code, phone, role FROM USER WHERE user_id = ?",
      [req.user.user_id],
    );

    res.json({
      message: "Cập nhật hồ sơ cá nhân thành công!",
      user: sanitizeUser(rows[0]),
    });
  } catch (err) {
    console.error("Update profile error:", err);
    res.status(500).json({ message: "Lỗi cập nhật thông tin cá nhân." });
  }
};

// PUT /api/auth/change-password (BM04)
exports.changePassword = async (req, res) => {
  const { current_password, new_password, confirm_password } = req.body || {};
  if (
    typeof current_password !== "string" ||
    typeof new_password !== "string" ||
    typeof confirm_password !== "string" ||
    !current_password ||
    !new_password ||
    !confirm_password
  ) {
    return res
      .status(400)
      .json({ message: "Vui lòng điền đầy đủ thông tin đổi mật khẩu." });
  }
  if (!isStrongPassword(new_password)) {
    return res.status(400).json({
      message:
        "Mật khẩu mới phải có tối thiểu 8 ký tự, gồm chữ hoa, chữ thường và chữ số.",
    });
  }
  if (new_password !== confirm_password) {
    return res.status(400).json({ message: "Mật khẩu xác nhận không khớp." });
  }

  try {
    const [rows] = await pool.query(
      "SELECT password FROM USER WHERE user_id = ?",
      [req.user.user_id],
    );
    if (!rows.length) {
      return res.status(404).json({ message: "Không tìm thấy tài khoản." });
    }
    const isMatch = await bcrypt.compare(current_password, rows[0].password);
    if (!isMatch) {
      return res.status(400).json({ message: "Mật khẩu hiện tại không đúng." });
    }
    if (current_password === new_password) {
      return res
        .status(400)
        .json({ message: "Mật khẩu mới phải khác mật khẩu hiện tại." });
    }

    const hash = await bcrypt.hash(new_password, 10);
    await pool.query("UPDATE USER SET password = ? WHERE user_id = ?", [
      hash,
      req.user.user_id,
    ]);

    res.json({ message: "Đổi mật khẩu thành công!" });
  } catch (err) {
    console.error("Change password error:", err);
    res.status(500).json({ message: "Lỗi khi đổi mật khẩu." });
  }
};

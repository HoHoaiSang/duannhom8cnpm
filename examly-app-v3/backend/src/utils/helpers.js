const crypto = require("crypto");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const PHONE_REGEX = /^[0-9+\-\s()]{8,20}$/;

function isValidEmail(email) {
  return typeof email === "string" && EMAIL_REGEX.test(email.trim());
}

function isStrongPassword(password) {
  return typeof password === "string" && PASSWORD_REGEX.test(password);
}

function isValidPhone(phone) {
  if (!phone || !String(phone).trim()) return true;
  return PHONE_REGEX.test(String(phone).trim());
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateJoinCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 5; i++) {
    suffix += chars[crypto.randomInt(0, chars.length)];
  }
  return `EXM-${suffix}`;
}

function generateExamCode() {
  const num = crypto.randomInt(1000, 9999);
  return `EXM-DE${num}`;
}

function generateStudentCode() {
  const num = crypto.randomInt(100, 999);
  return `N24DCCN${num}`;
}

async function generateUniqueUsername(conn, email) {
  const base =
    email
      .split("@")[0]
      .replace(/[^a-zA-Z0-9._-]/g, "")
      .slice(0, 60) || "user";
  let candidate = base;
  let counter = 1;
  while (true) {
    const [rows] = await conn.query(
      "SELECT user_id FROM USER WHERE username = ?",
      [candidate],
    );
    if (rows.length === 0) return candidate;
    candidate = `${base}${counter++}`;
  }
}

async function generateUniqueStudentCode(conn) {
  for (let i = 0; i < 30; i++) {
    const code = `N24DCCN${crypto.randomInt(100, 999)}`;
    const [rows] = await conn.query(
      "SELECT user_id FROM USER WHERE student_code = ?",
      [code],
    );
    if (!rows.length) return code;
  }
  return `SV${Date.now().toString().slice(-6)}`;
}

/**
 * Xáo trộn ngẫu nhiên bằng crypto (dùng khi bốc câu hỏi tự động)
 */
function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Xáo trộn nhất quán theo seed (attempt_id) bằng PRNG Mulberry32.
 * Đảm bảo khi sinh viên bấm F5 tải lại trang, thứ tự câu hỏi không bị xáo lại.
 */
function seededShuffle(arr, seed) {
  const copy = [...arr];
  let a = (Number(seed) || 1) >>> 0;
  function nextRand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatDateTimeSQL(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(
    d.getUTCDate(),
  )} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(
    d.getUTCSeconds(),
  )}`;
}

function parseJsonArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(Number).filter((n) => n > 0);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed)
        ? parsed.map(Number).filter((n) => n > 0)
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

module.exports = {
  isValidEmail,
  isStrongPassword,
  isValidPhone,
  generateOtp,
  generateJoinCode,
  generateExamCode,
  generateStudentCode,
  generateUniqueUsername,
  generateUniqueStudentCode,
  shuffleArray,
  seededShuffle,
  formatDateTimeSQL,
  parseJsonArray,
};

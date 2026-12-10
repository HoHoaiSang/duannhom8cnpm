function requireFields(fields) {
  return (req, res, next) => {
    const missing = [];
    for (const f of fields) {
      const val = req.body?.[f];
      if (
        val === undefined ||
        val === null ||
        (typeof val === "string" && val.trim() === "")
      ) {
        missing.push(f);
      }
    }
    if (missing.length > 0) {
      return res.status(400).json({
        message: "Vui lòng điền đầy đủ các trường thông tin bắt buộc.",
        missing_fields: missing,
      });
    }
    next();
  };
}

function parsePositiveInt(val) {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

module.exports = { requireFields, parsePositiveInt };

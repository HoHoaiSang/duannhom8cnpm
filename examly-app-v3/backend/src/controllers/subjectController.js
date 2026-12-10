const { pool } = require("../config/db");
const { parsePositiveInt } = require("../middleware/validate");

// GET /api/subjects
exports.listSubjects = async (req, res) => {
  try {
    const [subjects] = await pool.query(
      "SELECT * FROM SUBJECT ORDER BY subject_id ASC"
    );
    const [chapters] = await pool.query(
      "SELECT * FROM CHAPTER ORDER BY subject_id ASC, chapter_order ASC, chapter_id ASC"
    );

    let countByChapter = new Map();
    let classBySubject = new Map();
    let examBySubject = new Map();

    if (req.user.role === "Lecturer") {
      const [qCounts] = await pool.query(
        `SELECT chapter_id, COUNT(*) AS cnt
         FROM QUESTION
         WHERE lecturer_id = ?
         GROUP BY chapter_id`,
        [req.user.user_id]
      );
      for (const r of qCounts) {
        countByChapter.set(r.chapter_id, Number(r.cnt));
      }

      const [cCounts] = await pool.query(
        `SELECT subject_id, COUNT(*) AS cnt
         FROM CLASS
         WHERE lecturer_id = ?
         GROUP BY subject_id`,
        [req.user.user_id]
      );
      for (const r of cCounts) {
        classBySubject.set(r.subject_id, Number(r.cnt));
      }

      const [eCounts] = await pool.query(
        `SELECT subject_id, COUNT(*) AS cnt
         FROM EXAM
         WHERE lecturer_id = ?
         GROUP BY subject_id`,
        [req.user.user_id]
      );
      for (const r of eCounts) {
        examBySubject.set(r.subject_id, Number(r.cnt));
      }
    }

    const chapterMap = new Map();
    for (const ch of chapters) {
      if (!chapterMap.has(ch.subject_id)) chapterMap.set(ch.subject_id, []);
      chapterMap.get(ch.subject_id).push({
        ...ch,
        question_count: countByChapter.get(ch.chapter_id) || 0,
      });
    }

    const result = subjects.map((s) => {
      const chs = chapterMap.get(s.subject_id) || [];
      return {
        ...s,
        chapters: chs,
        question_count: chs.reduce((sum, c) => sum + c.question_count, 0),
        class_count: classBySubject.get(s.subject_id) || 0,
        exam_count: examBySubject.get(s.subject_id) || 0,
      };
    });

    res.json({ subjects: result });
  } catch (err) {
    console.error("Get subjects error:", err);
    res.status(500).json({ message: "Không thể tải danh sách môn học." });
  }
};

// POST /api/subjects (Lecturer)
exports.createSubject = async (req, res) => {
  const { subject_name, subject_code } = req.body;
  if (!subject_name || !subject_name.trim()) {
    return res.status(400).json({ message: "Tên môn học không được để trống." });
  }

  try {
    const [ins] = await pool.query(
      "INSERT INTO SUBJECT (subject_code, subject_name) VALUES (?, ?)",
      [
        subject_code && subject_code.trim()
          ? subject_code.trim().toUpperCase()
          : null,
        subject_name.trim(),
      ]
    );
    const [rows] = await pool.query(
      "SELECT * FROM SUBJECT WHERE subject_id = ?",
      [ins.insertId]
    );
    res.status(201).json({
      message: "Thêm môn học mới thành công!",
      subject: { ...rows[0], chapters: [], question_count: 0, class_count: 0, exam_count: 0 },
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res
        .status(409)
        .json({ message: "Tên môn học hoặc mã học phần đã tồn tại." });
    }
    console.error("Create subject error:", err);
    res.status(500).json({ message: "Lỗi khi thêm môn học." });
  }
};

// PUT /api/subjects/:subjectId (Lecturer)
exports.updateSubject = async (req, res) => {
  const subjectId = parsePositiveInt(req.params.subjectId);
  const { subject_name, subject_code } = req.body;

  if (!subjectId) {
    return res.status(400).json({ message: "Mã môn học không hợp lệ." });
  }
  if (!subject_name || !subject_name.trim()) {
    return res.status(400).json({ message: "Tên môn học không được để trống." });
  }

  try {
    const [exists] = await pool.query(
      "SELECT subject_id FROM SUBJECT WHERE subject_id = ?",
      [subjectId]
    );
    if (!exists.length) {
      return res.status(404).json({ message: "Không tìm thấy môn học." });
    }

    await pool.query(
      "UPDATE SUBJECT SET subject_code = ?, subject_name = ? WHERE subject_id = ?",
      [
        subject_code && subject_code.trim()
          ? subject_code.trim().toUpperCase()
          : null,
        subject_name.trim(),
        subjectId,
      ]
    );

    const [rows] = await pool.query(
      "SELECT * FROM SUBJECT WHERE subject_id = ?",
      [subjectId]
    );
    const [chapters] = await pool.query(
      "SELECT * FROM CHAPTER WHERE subject_id = ? ORDER BY chapter_order ASC, chapter_id ASC",
      [subjectId]
    );

    res.json({
      message: "Cập nhật môn học thành công!",
      subject: { ...rows[0], chapters },
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res
        .status(409)
        .json({ message: "Tên môn học hoặc mã học phần đã tồn tại." });
    }
    console.error("Update subject error:", err);
    res.status(500).json({ message: "Lỗi khi cập nhật môn học." });
  }
};

// DELETE /api/subjects/:subjectId (Lecturer)
exports.deleteSubject = async (req, res) => {
  const subjectId = parsePositiveInt(req.params.subjectId);
  if (!subjectId) {
    return res.status(400).json({ message: "Mã môn học không hợp lệ." });
  }

  const conn = await pool.getConnection();
  try {
    const [exists] = await conn.query(
      "SELECT subject_id, subject_name FROM SUBJECT WHERE subject_id = ?",
      [subjectId]
    );
    if (!exists.length) {
      return res.status(404).json({ message: "Không tìm thấy môn học." });
    }

    const [[qRef]] = await conn.query(
      `SELECT COUNT(*) AS cnt
       FROM QUESTION q
       JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
       WHERE ch.subject_id = ?`,
      [subjectId]
    );
    const [[cRef]] = await conn.query(
      "SELECT COUNT(*) AS cnt FROM CLASS WHERE subject_id = ?",
      [subjectId]
    );
    const [[eRef]] = await conn.query(
      "SELECT COUNT(*) AS cnt FROM EXAM WHERE subject_id = ?",
      [subjectId]
    );

    const blockers = [];
    if (Number(qRef.cnt) > 0) blockers.push(`${qRef.cnt} câu hỏi`);
    if (Number(cRef.cnt) > 0) blockers.push(`${cRef.cnt} lớp học`);
    if (Number(eRef.cnt) > 0) blockers.push(`${eRef.cnt} đề thi`);

    if (blockers.length > 0) {
      return res.status(400).json({
        message: `Không thể xóa môn học vì vẫn đang có dữ liệu liên kết: ${blockers.join(", ")}.`,
      });
    }

    await conn.beginTransaction();
    await conn.query("DELETE FROM CHAPTER WHERE subject_id = ?", [subjectId]);
    await conn.query("DELETE FROM SUBJECT WHERE subject_id = ?", [subjectId]);
    await conn.commit();

    res.json({ message: "Đã xóa môn học thành công!" });
  } catch (err) {
    await conn.rollback();
    console.error("Delete subject error:", err);
    res.status(500).json({ message: "Lỗi khi xóa môn học." });
  } finally {
    conn.release();
  }
};

// POST /api/subjects/:subjectId/chapters (Lecturer)
exports.createChapter = async (req, res) => {
  const subjectId = parsePositiveInt(req.params.subjectId);
  const { chapter_name, chapter_order } = req.body;

  if (!subjectId) {
    return res.status(400).json({ message: "Mã môn học không hợp lệ." });
  }
  if (!chapter_name || !chapter_name.trim()) {
    return res.status(400).json({ message: "Tên chương không được để trống." });
  }

  try {
    const [sub] = await pool.query(
      "SELECT subject_id FROM SUBJECT WHERE subject_id = ?",
      [subjectId]
    );
    if (!sub.length) {
      return res.status(404).json({ message: "Không tìm thấy môn học." });
    }

    const [cnt] = await pool.query(
      "SELECT COUNT(*) AS total FROM CHAPTER WHERE subject_id = ?",
      [subjectId]
    );
    const order = Number(chapter_order) || Number(cnt[0].total) + 1;

    const [ins] = await pool.query(
      "INSERT INTO CHAPTER (chapter_name, chapter_order, subject_id) VALUES (?, ?, ?)",
      [chapter_name.trim(), order, subjectId]
    );
    const [rows] = await pool.query(
      "SELECT * FROM CHAPTER WHERE chapter_id = ?",
      [ins.insertId]
    );

    res.status(201).json({
      message: "Thêm chương mới thành công!",
      chapter: { ...rows[0], question_count: 0 },
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res
        .status(409)
        .json({ message: "Chương này đã tồn tại trong môn học." });
    }
    console.error("Create chapter error:", err);
    res.status(500).json({ message: "Lỗi khi thêm chương học." });
  }
};

// PUT /api/subjects/:subjectId/chapters/:chapterId (hoặc /api/subjects/chapters/:chapterId)
exports.updateChapter = async (req, res) => {
  const chapterId = parsePositiveInt(req.params.chapterId);
  const subjectId = req.params.subjectId ? parsePositiveInt(req.params.subjectId) : null;
  const { chapter_name, chapter_order } = req.body;

  if (!chapterId) {
    return res.status(400).json({ message: "Mã chương không hợp lệ." });
  }
  if (!chapter_name || !chapter_name.trim()) {
    return res.status(400).json({ message: "Tên chương không được để trống." });
  }

  try {
    const [existing] = await pool.query(
      "SELECT * FROM CHAPTER WHERE chapter_id = ?",
      [chapterId]
    );
    if (!existing.length) {
      return res.status(404).json({ message: "Không tìm thấy chương học." });
    }
    if (subjectId && Number(existing[0].subject_id) !== subjectId) {
      return res.status(400).json({ message: "Chương không thuộc môn học này." });
    }

    const nextOrder =
      chapter_order !== undefined && chapter_order !== null && chapter_order !== ""
        ? Number(chapter_order) || existing[0].chapter_order
        : existing[0].chapter_order;

    await pool.query(
      "UPDATE CHAPTER SET chapter_name = ?, chapter_order = ? WHERE chapter_id = ?",
      [chapter_name.trim(), nextOrder, chapterId]
    );

    const [rows] = await pool.query(
      "SELECT * FROM CHAPTER WHERE chapter_id = ?",
      [chapterId]
    );
    res.json({
      message: "Cập nhật chương học thành công!",
      chapter: rows[0],
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res
        .status(409)
        .json({ message: "Tên chương đã tồn tại trong môn học." });
    }
    console.error("Update chapter error:", err);
    res.status(500).json({ message: "Lỗi khi cập nhật chương học." });
  }
};

// DELETE /api/subjects/:subjectId/chapters/:chapterId (hoặc /api/subjects/chapters/:chapterId)
exports.deleteChapter = async (req, res) => {
  const chapterId = parsePositiveInt(req.params.chapterId);
  const subjectId = req.params.subjectId ? parsePositiveInt(req.params.subjectId) : null;

  if (!chapterId) {
    return res.status(400).json({ message: "Mã chương không hợp lệ." });
  }

  try {
    const [existing] = await pool.query(
      "SELECT * FROM CHAPTER WHERE chapter_id = ?",
      [chapterId]
    );
    if (!existing.length) {
      return res.status(404).json({ message: "Không tìm thấy chương học." });
    }
    if (subjectId && Number(existing[0].subject_id) !== subjectId) {
      return res.status(400).json({ message: "Chương không thuộc môn học này." });
    }

    const [[qRef]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM QUESTION WHERE chapter_id = ?",
      [chapterId]
    );
    const [[eRef]] = await pool.query(
      `SELECT COUNT(DISTINCT ed.exam_id) AS cnt
       FROM EXAM_DETAIL ed
       JOIN QUESTION q ON q.question_id = ed.question_id
       WHERE q.chapter_id = ?`,
      [chapterId]
    );

    if (Number(qRef.cnt) > 0 || Number(eRef.cnt) > 0) {
      const parts = [];
      if (Number(qRef.cnt) > 0) parts.push(`${qRef.cnt} câu hỏi`);
      if (Number(eRef.cnt) > 0) parts.push(`${eRef.cnt} đề thi`);
      return res.status(400).json({
        message: `Không thể xóa chương "${existing[0].chapter_name}" vì vẫn đang được sử dụng bởi ${parts.join(" và ")}.`,
      });
    }

    await pool.query("DELETE FROM CHAPTER WHERE chapter_id = ?", [chapterId]);
    res.json({ message: "Đã xóa chương học thành công!" });
  } catch (err) {
    console.error("Delete chapter error:", err);
    res.status(500).json({ message: "Lỗi khi xóa chương học." });
  }
};

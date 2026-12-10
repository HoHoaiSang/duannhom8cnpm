const { pool } = require("../config/db");
const { generateExamCode, shuffleArray } = require("../utils/helpers");
const { parsePositiveInt } = require("../middleware/validate");

async function getUniqueExamCode(conn) {
  for (let i = 0; i < 20; i++) {
    const code = generateExamCode();
    const [exists] = await conn.query(
      "SELECT exam_id FROM EXAM WHERE exam_code = ?",
      [code]
    );
    if (!exists.length) return code;
  }
  return `EXM-DE${Date.now().toString().slice(-4)}`;
}

// GET /api/exams (Lecturer)
exports.listExams = async (req, res) => {
  try {
    const { subject_id, search } = req.query;
    let sql = `
      SELECT e.*, s.subject_name, s.subject_code,
        (SELECT COUNT(*) FROM EXAM_DETAIL ed WHERE ed.exam_id = e.exam_id) AS question_count,
        (SELECT COUNT(*) FROM EXAM_ASSIGNMENT ea WHERE ea.exam_id = e.exam_id AND ea.status <> 'CANCELLED') AS assignment_count,
        (SELECT COUNT(*) FROM EXAM_ATTEMPT atp WHERE atp.exam_id = e.exam_id) AS attempt_count
      FROM EXAM e
      JOIN SUBJECT s ON s.subject_id = e.subject_id
      WHERE e.lecturer_id = ?
    `;
    const params = [req.user.user_id];

    if (subject_id && subject_id !== "ALL") {
      sql += " AND e.subject_id = ?";
      params.push(Number(subject_id));
    }
    if (search && search.trim()) {
      sql += " AND (e.exam_name LIKE ? OR e.exam_code LIKE ? OR s.subject_name LIKE ?)";
      const kw = `%${search.trim()}%`;
      params.push(kw, kw, kw);
    }

    sql += " ORDER BY e.created_at DESC, e.exam_id DESC";
    const [exams] = await pool.query(sql, params);
    res.json({ exams });
  } catch (err) {
    console.error("List exams error:", err);
    res.status(500).json({ message: "Không thể tải danh sách đề thi." });
  }
};

// GET /api/exams/:examId (Lecturer)
exports.getExamDetail = async (req, res) => {
  const examId = parsePositiveInt(req.params.examId);
  if (!examId) {
    return res.status(400).json({ message: "Mã đề thi không hợp lệ." });
  }

  try {
    const [examRows] = await pool.query(
      `SELECT e.*, s.subject_name, s.subject_code
       FROM EXAM e
       JOIN SUBJECT s ON s.subject_id = e.subject_id
       WHERE e.exam_id = ? AND e.lecturer_id = ?`,
      [examId, req.user.user_id]
    );
    if (!examRows.length) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy đề thi hoặc bạn không có quyền xem." });
    }

    const [questions] = await pool.query(
      `SELECT ed.question_order, ed.points, q.*, ch.chapter_name
       FROM EXAM_DETAIL ed
       JOIN QUESTION q ON q.question_id = ed.question_id
       JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
       WHERE ed.exam_id = ?
       ORDER BY ed.question_order ASC`,
      [examId]
    );

    const qIds = questions.map((q) => q.question_id);
    const ansMap = new Map();
    if (qIds.length > 0) {
      const [answers] = await pool.query(
        "SELECT * FROM ANSWER WHERE question_id IN (?) ORDER BY answer_order ASC, answer_id ASC",
        [qIds]
      );
      for (const a of answers) {
        if (!ansMap.has(a.question_id)) ansMap.set(a.question_id, []);
        ansMap.get(a.question_id).push({
          ...a,
          is_correct: Boolean(a.is_correct),
        });
      }
    }

    const [assignments] = await pool.query(
      `SELECT ea.*, c.class_name, c.join_code, c.semester
       FROM EXAM_ASSIGNMENT ea
       JOIN CLASS c ON c.class_id = ea.class_id
       WHERE ea.exam_id = ? AND ea.status <> 'CANCELLED'
       ORDER BY ea.start_time DESC`,
      [examId]
    );

    res.json({
      exam: examRows[0],
      questions: questions.map((q) => ({
        ...q,
        display_code: `#Q${1000 + Number(q.question_id)}`,
        answers: ansMap.get(q.question_id) || [],
      })),
      assignments,
    });
  } catch (err) {
    console.error("Get exam detail error:", err);
    res.status(500).json({ message: "Không thể tải chi tiết đề thi." });
  }
};

// POST /api/exams/manual (Lecturer - BM10 Thủ công)
exports.createManualExam = async (req, res) => {
  const { exam_name, subject_id, duration_minutes, question_ids } = req.body;
  const dur = Number(duration_minutes);

  if (!exam_name || !exam_name.trim() || !parsePositiveInt(subject_id)) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập Tên đề thi và chọn Môn học." });
  }
  if (!Number.isInteger(dur) || dur < 5 || dur > 300) {
    return res
      .status(400)
      .json({ message: "Thời lượng đề thi phải từ 5 đến 300 phút." });
  }
  if (!Array.isArray(question_ids) || question_ids.length < 1) {
    return res
      .status(400)
      .json({ message: "Vui lòng chọn ít nhất 1 câu hỏi cho đề thi." });
  }

  const uniqueQIds = [...new Set(question_ids.map(Number).filter((n) => n > 0))];
  if (!uniqueQIds.length) {
    return res.status(400).json({ message: "Danh sách câu hỏi không hợp lệ." });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Kiểm tra câu hỏi thuộc sở hữu giảng viên & đúng môn học
    const [validRows] = await conn.query(
      `SELECT q.question_id
       FROM QUESTION q
       JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
       WHERE q.question_id IN (?) AND q.lecturer_id = ? AND ch.subject_id = ?`,
      [uniqueQIds, req.user.user_id, Number(subject_id)]
    );
    if (validRows.length !== uniqueQIds.length) {
      await conn.rollback();
      return res.status(400).json({
        message:
          "Một số câu hỏi không hợp lệ hoặc không thuộc môn học đã chọn.",
      });
    }

    const examCode = await getUniqueExamCode(conn);
    const [ins] = await conn.query(
      `INSERT INTO EXAM (exam_code, exam_name, duration_minutes, subject_id, lecturer_id)
       VALUES (?, ?, ?, ?, ?)`,
      [examCode, exam_name.trim(), dur, Number(subject_id), req.user.user_id]
    );
    const examId = ins.insertId;
    const ptsPerQuestion = Number((10 / uniqueQIds.length).toFixed(2));

    for (let i = 0; i < uniqueQIds.length; i++) {
      await conn.query(
        "INSERT INTO EXAM_DETAIL (exam_id, question_id, question_order, points) VALUES (?, ?, ?, ?)",
        [examId, uniqueQIds[i], i + 1, ptsPerQuestion]
      );
    }

    await conn.commit();
    res.status(201).json({
      message: `Tạo đề thi "${exam_name.trim()}" (${uniqueQIds.length} câu hỏi) thành công!`,
      exam_id: examId,
      exam_code: examCode,
    });
  } catch (err) {
    await conn.rollback();
    console.error("Create manual exam error:", err);
    res.status(500).json({ message: "Lỗi khi tạo đề thi thủ công." });
  } finally {
    conn.release();
  }
};

// GET /api/exams/pool-stats (Lecturer - Đếm số câu hỏi khả dụng theo độ khó & chương cho ma trận BM10)
exports.getPoolStats = async (req, res) => {
  const subjectId = parsePositiveInt(req.query.subject_id);
  if (!subjectId) {
    return res.status(400).json({ message: "Vui lòng chọn môn học." });
  }

  const chapterIds = req.query.chapter_ids
    ? String(req.query.chapter_ids)
        .split(",")
        .map(Number)
        .filter((n) => n > 0)
    : [];

  try {
    let sql = `
      SELECT q.difficulty_level, COUNT(*) AS cnt
      FROM QUESTION q
      JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
      WHERE q.lecturer_id = ? AND ch.subject_id = ?
    `;
    const params = [req.user.user_id, subjectId];
    if (chapterIds.length > 0) {
      sql += " AND q.chapter_id IN (?)";
      params.push(chapterIds);
    }
    sql += " GROUP BY q.difficulty_level";

    const [rows] = await pool.query(sql, params);
    const counts = { Easy: 0, Medium: 0, Hard: 0 };
    for (const r of rows) {
      counts[r.difficulty_level] = Number(r.cnt);
    }
    res.json({
      counts,
      total: counts.Easy + counts.Medium + counts.Hard,
    });
  } catch (err) {
    console.error("Get pool stats error:", err);
    res.status(500).json({ message: "Không thể thống kê ngân hàng câu hỏi." });
  }
};

// POST /api/exams/auto-preview (Lecturer - BM10 Sinh đề tự động theo ma trận và Xem trước)
exports.previewAutoExam = async (req, res) => {
  const {
    subject_id,
    chapter_ids = [],
    easy_count = 0,
    medium_count = 0,
    hard_count = 0,
  } = req.body;

  const subjectId = parsePositiveInt(subject_id);
  const easyN = Number(easy_count) || 0;
  const medN = Number(medium_count) || 0;
  const hardN = Number(hard_count) || 0;
  const totalNeeded = easyN + medN + hardN;

  if (!subjectId) {
    return res.status(400).json({ message: "Vui lòng chọn môn học." });
  }
  if (easyN < 0 || medN < 0 || hardN < 0 || totalNeeded < 1) {
    return res.status(400).json({
      message: "Tổng số câu hỏi cần sinh phải lớn hơn 0 và không được âm.",
    });
  }

  const chIds = Array.isArray(chapter_ids)
    ? chapter_ids.map(Number).filter((n) => n > 0)
    : [];

  try {
    let sql = `
      SELECT q.*, ch.chapter_name
      FROM QUESTION q
      JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
      WHERE q.lecturer_id = ? AND ch.subject_id = ?
    `;
    const params = [req.user.user_id, subjectId];
    if (chIds.length > 0) {
      sql += " AND q.chapter_id IN (?)";
      params.push(chIds);
    }

    const [poolQuestions] = await pool.query(sql, params);
    const byDiff = { Easy: [], Medium: [], Hard: [] };
    for (const q of poolQuestions) {
      if (byDiff[q.difficulty_level]) byDiff[q.difficulty_level].push(q);
    }

    const shortages = [];
    if (easyN > byDiff.Easy.length) {
      shortages.push(`Dễ (cần ${easyN}, hiện có ${byDiff.Easy.length})`);
    }
    if (medN > byDiff.Medium.length) {
      shortages.push(`Trung bình (cần ${medN}, hiện có ${byDiff.Medium.length})`);
    }
    if (hardN > byDiff.Hard.length) {
      shortages.push(`Khó (cần ${hardN}, hiện có ${byDiff.Hard.length})`);
    }

    if (shortages.length > 0) {
      return res.status(400).json({
        message: `Ngân hàng câu hỏi không đủ số lượng yêu cầu: ${shortages.join(", ")}.`,
        available: {
          Easy: byDiff.Easy.length,
          Medium: byDiff.Medium.length,
          Hard: byDiff.Hard.length,
        },
      });
    }

    const picked = [
      ...shuffleArray(byDiff.Easy).slice(0, easyN),
      ...shuffleArray(byDiff.Medium).slice(0, medN),
      ...shuffleArray(byDiff.Hard).slice(0, hardN),
    ];

    const pickedIds = picked.map((q) => q.question_id);
    const ansMap = new Map();
    if (pickedIds.length > 0) {
      const [answers] = await pool.query(
        "SELECT * FROM ANSWER WHERE question_id IN (?) ORDER BY answer_order ASC, answer_id ASC",
        [pickedIds]
      );
      for (const a of answers) {
        if (!ansMap.has(a.question_id)) ansMap.set(a.question_id, []);
        ansMap.get(a.question_id).push({
          ...a,
          is_correct: Boolean(a.is_correct),
        });
      }
    }

    res.json({
      questions: picked.map((q) => ({
        ...q,
        display_code: `#Q${1000 + Number(q.question_id)}`,
        answers: ansMap.get(q.question_id) || [],
      })),
      available: {
        Easy: byDiff.Easy.length,
        Medium: byDiff.Medium.length,
        Hard: byDiff.Hard.length,
      },
    });
  } catch (err) {
    console.error("Preview auto exam error:", err);
    res.status(500).json({ message: "Lỗi khi sinh danh sách câu hỏi xem trước." });
  }
};

// POST /api/exams/swap-question (Lecturer - Đổi 1 câu hỏi khác cùng độ khó trong màn hình Preview)
exports.swapPreviewQuestion = async (req, res) => {
  const { subject_id, chapter_ids = [], difficulty_level, exclude_ids = [] } =
    req.body;
  const subjectId = parsePositiveInt(subject_id);
  if (!subjectId || !["Easy", "Medium", "Hard"].includes(difficulty_level)) {
    return res.status(400).json({ message: "Tham số đổi câu hỏi không hợp lệ." });
  }

  const chIds = Array.isArray(chapter_ids)
    ? chapter_ids.map(Number).filter((n) => n > 0)
    : [];
  const exIds = Array.isArray(exclude_ids)
    ? exclude_ids.map(Number).filter((n) => n > 0)
    : [];

  try {
    let sql = `
      SELECT q.*, ch.chapter_name
      FROM QUESTION q
      JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
      WHERE q.lecturer_id = ? AND ch.subject_id = ? AND q.difficulty_level = ?
    `;
    const params = [req.user.user_id, subjectId, difficulty_level];
    if (chIds.length > 0) {
      sql += " AND q.chapter_id IN (?)";
      params.push(chIds);
    }
    if (exIds.length > 0) {
      sql += " AND q.question_id NOT IN (?)";
      params.push(exIds);
    }

    const [candidates] = await pool.query(sql, params);
    if (!candidates.length) {
      return res.status(404).json({
        message: "Không còn câu hỏi dự phòng cùng độ khó trong ngân hàng để thay thế.",
      });
    }

    const replacement = shuffleArray(candidates)[0];
    const [answers] = await pool.query(
      "SELECT * FROM ANSWER WHERE question_id = ? ORDER BY answer_order ASC, answer_id ASC",
      [replacement.question_id]
    );

    res.json({
      question: {
        ...replacement,
        display_code: `#Q${1000 + Number(replacement.question_id)}`,
        answers: answers.map((a) => ({ ...a, is_correct: Boolean(a.is_correct) })),
      },
    });
  } catch (err) {
    console.error("Swap preview question error:", err);
    res.status(500).json({ message: "Lỗi khi đổi câu hỏi thay thế." });
  }
};

// POST /api/exams/auto (Lecturer - Lưu đề thi sau khi sinh tự động)
exports.createAutoExam = async (req, res) => {
  const {
    exam_name,
    subject_id,
    duration_minutes,
    question_ids,
    chapter_ids = [],
    easy_count = 0,
    medium_count = 0,
    hard_count = 0,
  } = req.body;

  // Nếu frontend gửi sẵn question_ids từ bước Preview -> dùng luôn logic lưu chuẩn
  if (Array.isArray(question_ids) && question_ids.length > 0) {
    return exports.createManualExam(req, res);
  }

  const subjectId = parsePositiveInt(subject_id);
  const dur = Number(duration_minutes);
  const easyN = Number(easy_count) || 0;
  const medN = Number(medium_count) || 0;
  const hardN = Number(hard_count) || 0;

  if (!exam_name || !exam_name.trim() || !subjectId) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập Tên đề thi và chọn Môn học." });
  }
  if (!Number.isInteger(dur) || dur < 5 || dur > 300) {
    return res
      .status(400)
      .json({ message: "Thời lượng đề thi phải từ 5 đến 300 phút." });
  }
  if (easyN + medN + hardN < 1) {
    return res
      .status(400)
      .json({ message: "Tổng số câu hỏi cần sinh phải lớn hơn 0." });
  }

  const chIds = Array.isArray(chapter_ids)
    ? chapter_ids.map(Number).filter((n) => n > 0)
    : [];

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    let sql = `
      SELECT q.question_id, q.difficulty_level
      FROM QUESTION q
      JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
      WHERE q.lecturer_id = ? AND ch.subject_id = ?
    `;
    const params = [req.user.user_id, subjectId];
    if (chIds.length > 0) {
      sql += " AND q.chapter_id IN (?)";
      params.push(chIds);
    }

    const [poolRows] = await conn.query(sql, params);
    const byDiff = { Easy: [], Medium: [], Hard: [] };
    for (const r of poolRows) {
      if (byDiff[r.difficulty_level]) byDiff[r.difficulty_level].push(r.question_id);
    }

    if (
      easyN > byDiff.Easy.length ||
      medN > byDiff.Medium.length ||
      hardN > byDiff.Hard.length
    ) {
      await conn.rollback();
      return res.status(400).json({
        message: "Ngân hàng câu hỏi không đủ số lượng theo ma trận độ khó yêu cầu.",
      });
    }

    const pickedIds = [
      ...shuffleArray(byDiff.Easy).slice(0, easyN),
      ...shuffleArray(byDiff.Medium).slice(0, medN),
      ...shuffleArray(byDiff.Hard).slice(0, hardN),
    ];

    const examCode = await getUniqueExamCode(conn);
    const [ins] = await conn.query(
      `INSERT INTO EXAM (exam_code, exam_name, duration_minutes, subject_id, lecturer_id)
       VALUES (?, ?, ?, ?, ?)`,
      [examCode, exam_name.trim(), dur, subjectId, req.user.user_id]
    );
    const examId = ins.insertId;
    const pts = Number((10 / pickedIds.length).toFixed(2));

    for (let i = 0; i < pickedIds.length; i++) {
      await conn.query(
        "INSERT INTO EXAM_DETAIL (exam_id, question_id, question_order, points) VALUES (?, ?, ?, ?)",
        [examId, pickedIds[i], i + 1, pts]
      );
    }

    await conn.commit();
    res.status(201).json({
      message: `Sinh đề thi tự động "${exam_name.trim()}" (${pickedIds.length} câu hỏi) thành công!`,
      exam_id: examId,
      exam_code: examCode,
    });
  } catch (err) {
    await conn.rollback();
    console.error("Create auto exam error:", err);
    res.status(500).json({ message: "Lỗi khi sinh đề thi tự động." });
  } finally {
    conn.release();
  }
};

// DELETE /api/exams/:examId (Lecturer)
exports.deleteExam = async (req, res) => {
  const examId = parsePositiveInt(req.params.examId);
  if (!examId) {
    return res.status(400).json({ message: "Mã đề thi không hợp lệ." });
  }

  try {
    const [examRows] = await pool.query(
      "SELECT exam_id FROM EXAM WHERE exam_id = ? AND lecturer_id = ?",
      [examId, req.user.user_id]
    );
    if (!examRows.length) {
      return res
        .status(404)
        .json({ message: "Đề thi không tồn tại hoặc bạn không có quyền xóa." });
    }

    const [[attemptCnt]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM EXAM_ATTEMPT WHERE exam_id = ?",
      [examId]
    );
    if (Number(attemptCnt.cnt) > 0) {
      return res.status(409).json({
        message: `Không thể xóa đề thi này vì đã có ${attemptCnt.cnt} lượt sinh viên làm bài.`,
      });
    }

    await pool.query("DELETE FROM EXAM WHERE exam_id = ?", [examId]);
    res.json({ message: "Đã xóa đề thi thành công." });
  } catch (err) {
    console.error("Delete exam error:", err);
    res.status(500).json({ message: "Lỗi khi xóa đề thi." });
  }
};

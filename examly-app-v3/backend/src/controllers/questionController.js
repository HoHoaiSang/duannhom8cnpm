const { pool } = require("../config/db");
const { parsePositiveInt } = require("../middleware/validate");

async function getQuestionUsageFlags(conn, questionId) {
  const [[attemptUsage]] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM EXAM_DETAIL ed
     JOIN EXAM_ATTEMPT ea ON ea.exam_id = ed.exam_id
     WHERE ed.question_id = ?`,
    [questionId]
  );
  const [[ongoingUsage]] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM EXAM_DETAIL ed
     JOIN EXAM_ASSIGNMENT asg ON asg.exam_id = ed.exam_id
     WHERE ed.question_id = ?
       AND asg.status = 'OPEN'
       AND UTC_TIMESTAMP() BETWEEN asg.start_time AND asg.end_time`,
    [questionId]
  );
  const [[examUsage]] = await conn.query(
    "SELECT COUNT(*) AS cnt FROM EXAM_DETAIL WHERE question_id = ?",
    [questionId]
  );
  return {
    hasAttempts: Number(attemptUsage.cnt) > 0,
    inOngoingExam: Number(ongoingUsage.cnt) > 0,
    inAnyExam: Number(examUsage.cnt) > 0,
    attemptCount: Number(attemptUsage.cnt),
    examCount: Number(examUsage.cnt),
  };
}

// GET /api/questions (Lecturer)
exports.listQuestions = async (req, res) => {
  try {
    const { subject_id, chapter_id, difficulty_level, difficulty, search } = req.query;
    const diffFilter = difficulty_level || difficulty;
    let sql = `
      SELECT q.*, ch.chapter_name, s.subject_id, s.subject_name, s.subject_code,
        (SELECT COUNT(*) FROM EXAM_DETAIL ed
          JOIN EXAM_ATTEMPT ea ON ea.exam_id = ed.exam_id
          WHERE ed.question_id = q.question_id) AS attempt_count,
        (SELECT COUNT(*) FROM EXAM_DETAIL ed
          JOIN EXAM_ASSIGNMENT asg ON asg.exam_id = ed.exam_id
          WHERE ed.question_id = q.question_id
            AND asg.status = 'OPEN'
            AND UTC_TIMESTAMP() BETWEEN asg.start_time AND asg.end_time) AS ongoing_count,
        (SELECT COUNT(*) FROM EXAM_DETAIL ed
          WHERE ed.question_id = q.question_id) AS exam_count
      FROM QUESTION q
      JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
      JOIN SUBJECT s ON s.subject_id = ch.subject_id
      WHERE q.lecturer_id = ?
    `;
    const params = [req.user.user_id];

    if (subject_id && subject_id !== "ALL") {
      sql += " AND s.subject_id = ?";
      params.push(Number(subject_id));
    }
    if (chapter_id && chapter_id !== "ALL") {
      sql += " AND q.chapter_id = ?";
      params.push(Number(chapter_id));
    }
    if (diffFilter && diffFilter !== "ALL") {
      sql += " AND q.difficulty_level = ?";
      params.push(diffFilter);
    }
    if (search && search.trim()) {
      const raw = search.trim();
      const idMatch = raw.match(/^#?Q?(\d+)$/i);
      if (idMatch) {
        const num = Number(idMatch[1]);
        const normalizedId = num >= 1000 ? num - 1000 : num;
        sql += " AND (q.question_id = ? OR q.question_id = ? OR q.content LIKE ?)";
        params.push(num, normalizedId, `%${raw}%`);
      } else {
        sql += " AND (q.content LIKE ? OR ch.chapter_name LIKE ? OR q.explanation LIKE ?)";
        const kw = `%${raw}%`;
        params.push(kw, kw, kw);
      }
    }

    sql += " ORDER BY q.question_id DESC";
    const [questions] = await pool.query(sql, params);

    if (!questions.length) {
      return res.json({ questions: [] });
    }

    const qIds = questions.map((q) => q.question_id);
    const [answers] = await pool.query(
      "SELECT * FROM ANSWER WHERE question_id IN (?) ORDER BY answer_order ASC, answer_id ASC",
      [qIds]
    );

    const ansMap = new Map();
    for (const a of answers) {
      if (!ansMap.has(a.question_id)) ansMap.set(a.question_id, []);
      ansMap.get(a.question_id).push({
        ...a,
        is_correct: Boolean(a.is_correct),
      });
    }

    const data = questions.map((q) => ({
      ...q,
      display_code: `#Q${1000 + Number(q.question_id)}`,
      is_locked: Number(q.attempt_count) > 0 || Number(q.ongoing_count) > 0,
      answers: ansMap.get(q.question_id) || [],
    }));

    res.json({ questions: data });
  } catch (err) {
    console.error("Get questions error:", err);
    res.status(500).json({ message: "Không thể tải ngân hàng câu hỏi." });
  }
};

// POST /api/questions (Lecturer - BM08)
exports.createQuestion = async (req, res) => {
  const { content, difficulty_level, chapter_id, explanation, answers } =
    req.body;

  if (!content || !content.trim()) {
    return res
      .status(400)
      .json({ message: "Nội dung câu hỏi không được để trống." });
  }
  if (!["Easy", "Medium", "Hard"].includes(difficulty_level)) {
    return res.status(400).json({ message: "Mức độ khó không hợp lệ." });
  }
  if (!parsePositiveInt(chapter_id)) {
    return res.status(400).json({ message: "Vui lòng chọn chương học." });
  }
  if (!Array.isArray(answers) || answers.length < 2 || answers.length > 6) {
    return res
      .status(400)
      .json({ message: "Mỗi câu hỏi phải có từ 2 đến 6 phương án trả lời." });
  }

  const cleanedAnswers = answers.map((a, idx) => ({
    content: String(a.content || "").trim(),
    is_correct: Boolean(a.is_correct),
    answer_order: idx + 1,
  }));

  if (cleanedAnswers.some((a) => !a.content)) {
    return res
      .status(400)
      .json({ message: "Nội dung các phương án trả lời không được để trống." });
  }

  const correctCount = cleanedAnswers.filter((a) => a.is_correct).length;
  if (correctCount < 1) {
    return res
      .status(400)
      .json({ message: "Câu hỏi phải có ít nhất 1 đáp án đúng." });
  }

  // Tự động nhận diện loại câu hỏi theo số đáp án đúng
  const questionType = correctCount > 1 ? "multiple" : "single";

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [insQ] = await conn.query(
      `INSERT INTO QUESTION (content, difficulty_level, question_type, explanation, chapter_id, lecturer_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        content.trim(),
        difficulty_level,
        questionType,
        explanation && explanation.trim() ? explanation.trim() : null,
        Number(chapter_id),
        req.user.user_id,
      ]
    );
    const questionId = insQ.insertId;

    for (const a of cleanedAnswers) {
      await conn.query(
        "INSERT INTO ANSWER (content, is_correct, answer_order, question_id) VALUES (?, ?, ?, ?)",
        [a.content, a.is_correct, a.answer_order, questionId]
      );
    }

    await conn.commit();
    res.status(201).json({
      message: "Thêm câu hỏi vào ngân hàng thành công!",
      question_id: questionId,
      question_type: questionType,
    });
  } catch (err) {
    await conn.rollback();
    console.error("Create question error:", err);
    res.status(500).json({ message: "Lỗi khi thêm câu hỏi mới." });
  } finally {
    conn.release();
  }
};

// PUT /api/questions/:questionId (Lecturer - BM09)
exports.updateQuestion = async (req, res) => {
  const questionId = parsePositiveInt(req.params.questionId);
  if (!questionId) {
    return res.status(400).json({ message: "Mã câu hỏi không hợp lệ." });
  }

  const { content, difficulty_level, chapter_id, explanation, answers } =
    req.body;

  if (!content || !content.trim()) {
    return res
      .status(400)
      .json({ message: "Nội dung câu hỏi không được để trống." });
  }
  if (!["Easy", "Medium", "Hard"].includes(difficulty_level)) {
    return res.status(400).json({ message: "Mức độ khó không hợp lệ." });
  }
  if (!parsePositiveInt(chapter_id)) {
    return res.status(400).json({ message: "Vui lòng chọn chương học." });
  }
  if (!Array.isArray(answers) || answers.length < 2 || answers.length > 6) {
    return res
      .status(400)
      .json({ message: "Mỗi câu hỏi phải có từ 2 đến 6 phương án trả lời." });
  }

  const cleanedAnswers = answers.map((a, idx) => ({
    answer_id: a.answer_id ? Number(a.answer_id) : null,
    content: String(a.content || "").trim(),
    is_correct: Boolean(a.is_correct),
    answer_order: idx + 1,
  }));

  if (cleanedAnswers.some((a) => !a.content)) {
    return res
      .status(400)
      .json({ message: "Nội dung các phương án trả lời không được để trống." });
  }

  const correctCount = cleanedAnswers.filter((a) => a.is_correct).length;
  if (correctCount < 1) {
    return res
      .status(400)
      .json({ message: "Câu hỏi phải có ít nhất 1 đáp án đúng." });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [qRows] = await conn.query(
      "SELECT * FROM QUESTION WHERE question_id = ? AND lecturer_id = ?",
      [questionId, req.user.user_id]
    );
    if (!qRows.length) {
      await conn.rollback();
      return res
        .status(404)
        .json({ message: "Câu hỏi không tồn tại hoặc bạn không có quyền chỉnh sửa." });
    }

    const usage = await getQuestionUsageFlags(conn, questionId);
    const isLocked = usage.hasAttempts || usage.inOngoingExam;

    const [oldAnswers] = await conn.query(
      "SELECT * FROM ANSWER WHERE question_id = ? ORDER BY answer_order ASC, answer_id ASC",
      [questionId]
    );

    if (isLocked) {
      // Kiểm tra tuyệt đối không cho thay đổi tập đáp án đúng
      const oldCorrectIds = new Set(
        oldAnswers.filter((a) => Boolean(a.is_correct)).map((a) => a.answer_id)
      );
      const newCorrectIds = new Set(
        cleanedAnswers
          .filter((a) => a.is_correct && a.answer_id)
          .map((a) => a.answer_id)
      );
      const hasNewUnsavedCorrect = cleanedAnswers.some(
        (a) => a.is_correct && !a.answer_id
      );

      const sameCorrectSet =
        !hasNewUnsavedCorrect &&
        oldCorrectIds.size === newCorrectIds.size &&
        [...oldCorrectIds].every((id) => newCorrectIds.has(id));

      if (!sameCorrectSet) {
        await conn.rollback();
        return res.status(409).json({
          message:
            "Không thể sửa đáp án đúng vì câu hỏi này đã thuộc đề thi đang diễn ra hoặc đã có sinh viên làm bài. Bạn chỉ được chỉnh sửa văn bản câu hỏi hoặc lời giải thích.",
        });
      }

      // Bảo toàn toàn bộ answer_id cũ đang liên kết với ATTEMPT_DETAIL
      await conn.query(
        "UPDATE QUESTION SET content = ?, difficulty_level = ?, explanation = ?, chapter_id = ? WHERE question_id = ?",
        [
          content.trim(),
          difficulty_level,
          explanation && explanation.trim() ? explanation.trim() : null,
          Number(chapter_id),
          questionId,
        ]
      );

      for (const a of cleanedAnswers) {
        if (a.answer_id) {
          await conn.query(
            "UPDATE ANSWER SET content = ?, answer_order = ? WHERE answer_id = ? AND question_id = ?",
            [a.content, a.answer_order, a.answer_id, questionId]
          );
        } else {
          await conn.query(
            "INSERT INTO ANSWER (content, is_correct, answer_order, question_id) VALUES (?, FALSE, ?, ?)",
            [a.content, a.answer_order, questionId]
          );
        }
      }
    } else {
      const questionType = correctCount > 1 ? "multiple" : "single";
      await conn.query(
        `UPDATE QUESTION
         SET content = ?, difficulty_level = ?, question_type = ?, explanation = ?, chapter_id = ?
         WHERE question_id = ?`,
        [
          content.trim(),
          difficulty_level,
          questionType,
          explanation && explanation.trim() ? explanation.trim() : null,
          Number(chapter_id),
          questionId,
        ]
      );

      await conn.query("DELETE FROM ANSWER WHERE question_id = ?", [questionId]);
      for (const a of cleanedAnswers) {
        await conn.query(
          "INSERT INTO ANSWER (content, is_correct, answer_order, question_id) VALUES (?, ?, ?, ?)",
          [a.content, a.is_correct, a.answer_order, questionId]
        );
      }
    }

    await conn.commit();
    res.json({ message: "Cập nhật câu hỏi thành công!" });
  } catch (err) {
    await conn.rollback();
    console.error("Update question error:", err);
    res.status(500).json({ message: "Lỗi khi cập nhật câu hỏi." });
  } finally {
    conn.release();
  }
};

// DELETE /api/questions/:questionId (Lecturer - Chặn xóa nếu đã dùng trong đề có bài làm)
exports.deleteQuestion = async (req, res) => {
  const questionId = parsePositiveInt(req.params.questionId);
  if (!questionId) {
    return res.status(400).json({ message: "Mã câu hỏi không hợp lệ." });
  }

  const conn = await pool.getConnection();
  try {
    const [qRows] = await conn.query(
      "SELECT question_id FROM QUESTION WHERE question_id = ? AND lecturer_id = ?",
      [questionId, req.user.user_id]
    );
    if (!qRows.length) {
      return res
        .status(404)
        .json({ message: "Câu hỏi không tồn tại hoặc bạn không có quyền xóa." });
    }

    const usage = await getQuestionUsageFlags(conn, questionId);
    if (usage.hasAttempts) {
      return res.status(409).json({
        message: `Không thể xóa câu hỏi vì đang thuộc đề thi đã có ${usage.attemptCount} lượt sinh viên làm bài.`,
      });
    }
    if (usage.inAnyExam) {
      return res.status(409).json({
        message: `Không thể xóa câu hỏi vì đang được sử dụng trong ${usage.examCount} đề thi. Hãy xóa đề thi liên quan trước.`,
      });
    }

    await conn.query("DELETE FROM QUESTION WHERE question_id = ?", [questionId]);
    res.json({ message: "Đã xóa câu hỏi khỏi ngân hàng thành công." });
  } catch (err) {
    console.error("Delete question error:", err);
    res.status(500).json({ message: "Lỗi khi xóa câu hỏi." });
  } finally {
    conn.release();
  }
};

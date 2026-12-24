const { pool } = require("../config/db");
const { seededShuffle, parseJsonArray } = require("../utils/helpers");
const {
  gradeAndFinalizeAttempt,
  extractSelectedAnswerSet,
} = require("../utils/grading");
const { parsePositiveInt } = require("../middleware/validate");

const NETWORK_GRACE_SECONDS = 5;

function toIsoUtc(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function computeDeadline(attemptStart, durationMinutes, assignmentEnd) {
  const byDuration = new Date(
    new Date(attemptStart).getTime() + Number(durationMinutes) * 60 * 1000,
  );
  const byAssignment = new Date(assignmentEnd);
  return byDuration < byAssignment ? byDuration : byAssignment;
}

function normalizeAttempt(attempt) {
  if (!attempt) return attempt;
  return {
    ...attempt,
    start_time: toIsoUtc(attempt.start_time),
    end_time: toIsoUtc(attempt.end_time),
  };
}

// POST /api/attempts/start (Student - Bắt đầu hoặc tiếp tục phiên làm bài)
exports.startAttempt = async (req, res) => {
  const assignmentId = parsePositiveInt(req.body?.assignment_id);
  if (!assignmentId) {
    return res.status(400).json({ message: "Mã ca thi không hợp lệ." });
  }

  const conn = await pool.getConnection();
  try {
    const [asgRows] = await conn.query(
      `SELECT ea.*, e.exam_name, e.exam_code, s.subject_name, c.class_name
       FROM EXAM_ASSIGNMENT ea
       JOIN EXAM e ON e.exam_id = ea.exam_id
       JOIN SUBJECT s ON s.subject_id = e.subject_id
       JOIN CLASS c ON c.class_id = ea.class_id
       WHERE ea.assignment_id = ?`,
      [assignmentId],
    );
    if (!asgRows.length) {
      return res.status(404).json({ message: "Ca thi không tồn tại." });
    }
    const asg = asgRows[0];

    // Kiểm tra sinh viên thuộc lớp
    const [enr] = await conn.query(
      "SELECT 1 FROM ENROLLMENT WHERE class_id = ? AND user_id = ?",
      [asg.class_id, req.user.user_id],
    );
    if (!enr.length) {
      return res
        .status(403)
        .json({ message: "Bạn chưa tham gia lớp học của bài thi này." });
    }

    // Tìm attempt đã có (nếu đang làm dở hoặc đã nộp)
    const [existingRows] = await conn.query(
      "SELECT * FROM EXAM_ATTEMPT WHERE user_id = ? AND assignment_id = ?",
      [req.user.user_id, assignmentId],
    );

    const now = new Date();
    let attempt = existingRows[0] || null;

    if (!attempt) {
      if (asg.status !== "OPEN") {
        return res.status(400).json({ message: "Ca thi đã đóng hoặc bị hủy." });
      }
      if (now < new Date(asg.start_time)) {
        return res.status(400).json({
          message: "Chưa đến giờ mở đề thi. Vui lòng quay lại sau.",
        });
      }
      if (now > new Date(asg.end_time)) {
        return res.status(400).json({
          message: "Ca thi đã quá hạn đóng bài. Không thể bắt đầu làm bài.",
        });
      }

      try {
        const [ins] = await conn.query(
          `INSERT INTO EXAM_ATTEMPT (user_id, exam_id, assignment_id, class_id, start_time, status)
           VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), 'In Progress')`,
          [req.user.user_id, asg.exam_id, assignmentId, asg.class_id],
        );
        const [created] = await conn.query(
          "SELECT * FROM EXAM_ATTEMPT WHERE attempt_id = ?",
          [ins.insertId],
        );
        attempt = created[0];
      } catch (insertErr) {
        if (insertErr.code !== "ER_DUP_ENTRY") throw insertErr;
        const [retryRows] = await conn.query(
          "SELECT * FROM EXAM_ATTEMPT WHERE user_id = ? AND assignment_id = ?",
          [req.user.user_id, assignmentId],
        );
        if (!retryRows.length) throw insertErr;
        attempt = retryRows[0];
      }
    }

    // Nếu đã hoàn thành trước đó
    if (attempt.status !== "In Progress") {
      const [resRows] = await conn.query(
        "SELECT * FROM RESULT WHERE attempt_id = ?",
        [attempt.attempt_id],
      );
      return res.json({
        already_completed: true,
        attempt: {
          ...attempt,
          start_time: toIsoUtc(attempt.start_time),
          end_time: toIsoUtc(attempt.end_time),
        },
        show_result_immediately: Boolean(asg.show_result_immediately),
        result: asg.show_result_immediately ? resRows[0] || null : null,
      });
    }

    // Kiểm tra xem attempt đang làm dở có bị quá giờ chưa
    const deadline = computeDeadline(
      attempt.start_time,
      asg.duration_minutes,
      asg.end_time,
    );
    const remainingSeconds = Math.floor(
      (deadline.getTime() - now.getTime()) / 1000,
    );

    if (remainingSeconds <= 0) {
      const finalized = await gradeAndFinalizeAttempt(
        attempt.attempt_id,
        "Overdue",
      );
      return res.json({
        already_completed: true,
        auto_submitted: true,
        message:
          "Thời gian làm bài đã hết. Hệ thống đã tự động thu bài và chấm điểm.",
        attempt: normalizeAttempt(finalized.attempt),
        show_result_immediately: Boolean(asg.show_result_immediately),
        result: asg.show_result_immediately ? finalized.result : null,
      });
    }

    // Nạp danh sách câu hỏi & đáp án (TUYỆT ĐỐI KHÔNG gửi is_correct hay explanation khi đang thi)
    const [qRows] = await conn.query(
      `SELECT ed.question_order, ed.points, q.question_id, q.content, q.difficulty_level, q.question_type, ch.chapter_name
       FROM EXAM_DETAIL ed
       JOIN QUESTION q ON q.question_id = ed.question_id
       JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
       WHERE ed.exam_id = ?
       ORDER BY ed.question_order ASC`,
      [asg.exam_id],
    );

    const orderedQuestions = asg.shuffle_questions
      ? seededShuffle(qRows, attempt.attempt_id)
      : qRows;

    const qIds = orderedQuestions.map((q) => q.question_id);
    const ansMap = new Map();
    if (qIds.length > 0) {
      const [ansRows] = await conn.query(
        `SELECT answer_id, content, answer_order, question_id
         FROM ANSWER
         WHERE question_id IN (?)
         ORDER BY answer_order ASC, answer_id ASC`,
        [qIds],
      );
      for (const a of ansRows) {
        if (!ansMap.has(a.question_id)) ansMap.set(a.question_id, []);
        ansMap.get(a.question_id).push(a);
      }
    }

    // Nạp trạng thái đáp án đã lưu & gắn cờ Xem lại câu hỏi từ ATTEMPT_DETAIL
    const [detailRows] = await conn.query(
      `SELECT question_id, selected_answer_id, selected_answer_ids, is_flagged
       FROM ATTEMPT_DETAIL
       WHERE attempt_id = ?`,
      [attempt.attempt_id],
    );
    const savedAnswers = {};
    const flaggedIds = [];
    for (const d of detailRows) {
      const set = extractSelectedAnswerSet(d);
      if (set.size > 0) savedAnswers[d.question_id] = [...set];
      if (d.is_flagged) flaggedIds.push(Number(d.question_id));
    }

    res.json({
      already_completed: false,
      attempt: {
        attempt_id: attempt.attempt_id,
        assignment_id: asg.assignment_id,
        exam_id: asg.exam_id,
        exam_name: asg.exam_name,
        exam_code: asg.exam_code,
        subject_name: asg.subject_name,
        class_name: asg.class_name,
        duration_minutes: asg.duration_minutes,
        shuffle_questions: Boolean(asg.shuffle_questions),
        show_result_immediately: Boolean(asg.show_result_immediately),
        start_time: toIsoUtc(attempt.start_time),
        server_time: now.toISOString(),
        deadline: deadline.toISOString(),
        remaining_seconds: remainingSeconds,
      },
      questions: orderedQuestions.map((q, idx) => ({
        ...q,
        display_index: idx + 1,
        answers: ansMap.get(q.question_id) || [],
      })),
      saved_answers: savedAnswers,
      flagged_question_ids: flaggedIds,
    });
  } catch (err) {
    console.error("Start attempt error:", err);
    res.status(500).json({ message: "Không thể khởi tạo phiên làm bài thi." });
  } finally {
    conn.release();
  }
};

// PUT /api/attempts/:attemptId/answer (Student - Lưu đáp án theo thời gian thực)
exports.saveAnswer = async (req, res) => {
  const attemptId = parsePositiveInt(req.params.attemptId);
  const questionId = parsePositiveInt(req.body?.question_id);

  if (!attemptId || !questionId) {
    return res
      .status(400)
      .json({ message: "Thiếu mã lượt thi hoặc mã câu hỏi." });
  }

  let selectedIds = [];
  if (Array.isArray(req.body?.selected_answer_ids)) {
    selectedIds = [
      ...new Set(req.body.selected_answer_ids.map(Number).filter((n) => n > 0)),
    ];
  } else if (req.body?.selected_answer_id) {
    const single = Number(req.body.selected_answer_id);
    if (single > 0) selectedIds = [single];
  }

  try {
    const [rows] = await pool.query(
      `SELECT atp.*, ea.duration_minutes, ea.end_time AS assignment_end_time,
              ea.show_result_immediately
       FROM EXAM_ATTEMPT atp
       JOIN EXAM_ASSIGNMENT ea ON ea.assignment_id = atp.assignment_id
       WHERE atp.attempt_id = ? AND atp.user_id = ?`,
      [attemptId, req.user.user_id],
    );
    if (!rows.length) {
      return res.status(404).json({ message: "Không tìm thấy lượt làm bài." });
    }
    const atp = rows[0];
    if (atp.status !== "In Progress") {
      return res.status(409).json({
        message: "Bài thi đã được nộp, không thể thay đổi đáp án.",
        status: atp.status,
      });
    }

    const deadline = computeDeadline(
      atp.start_time,
      atp.duration_minutes,
      atp.assignment_end_time,
    );
    const now = new Date();
    if (now.getTime() > deadline.getTime() + NETWORK_GRACE_SECONDS * 1000) {
      const finalized = await gradeAndFinalizeAttempt(attemptId, "Overdue");
      const showResult = Boolean(atp.show_result_immediately);
      return res.status(409).json({
        expired: true,
        message:
          "Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài của bạn.",
        attempt: normalizeAttempt(finalized.attempt),
        show_result_immediately: showResult,
        result: showResult ? finalized.result : null,
      });
    }

    // Xác thực question_id thuộc đề thi của lượt làm bài
    const [inExam] = await pool.query(
      "SELECT 1 FROM EXAM_DETAIL WHERE exam_id = ? AND question_id = ?",
      [atp.exam_id, questionId],
    );
    if (!inExam.length) {
      return res
        .status(400)
        .json({ message: "Câu hỏi không thuộc đề thi của lượt làm bài này." });
    }

    // Xác thực các answer_id thuộc đúng question_id
    if (selectedIds.length > 0) {
      const [validAns] = await pool.query(
        "SELECT answer_id FROM ANSWER WHERE question_id = ? AND answer_id IN (?)",
        [questionId, selectedIds],
      );
      if (validAns.length !== selectedIds.length) {
        return res
          .status(400)
          .json({ message: "Đáp án không hợp lệ đối với câu hỏi này." });
      }
    }

    const primaryAnswerId = selectedIds.length > 0 ? selectedIds[0] : null;
    await pool.query(
      `INSERT INTO ATTEMPT_DETAIL (attempt_id, question_id, selected_answer_id, selected_answer_ids)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         selected_answer_id = VALUES(selected_answer_id),
         selected_answer_ids = VALUES(selected_answer_ids),
         updated_at = UTC_TIMESTAMP()`,
      [attemptId, questionId, primaryAnswerId, JSON.stringify(selectedIds)],
    );

    res.json({
      saved: true,
      question_id: questionId,
      selected_answer_ids: selectedIds,
      saved_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Save answer error:", err);
    res.status(500).json({ message: "Lỗi lưu đáp án. Vui lòng thử lại." });
  }
};

// PUT /api/attempts/:attemptId/flag (Student - Gắn cờ / bỏ gắn cờ Xem lại câu hỏi thời gian thực)
exports.toggleFlag = async (req, res) => {
  const attemptId = parsePositiveInt(req.params.attemptId);
  const questionId = parsePositiveInt(req.body?.question_id);
  const isFlagged = Boolean(req.body?.is_flagged);

  if (!attemptId || !questionId) {
    return res
      .status(400)
      .json({ message: "Thiếu mã lượt thi hoặc mã câu hỏi." });
  }

  try {
    const [rows] = await pool.query(
      `SELECT atp.*, ea.duration_minutes, ea.end_time AS assignment_end_time,
              ea.show_result_immediately
       FROM EXAM_ATTEMPT atp
       JOIN EXAM_ASSIGNMENT ea ON ea.assignment_id = atp.assignment_id
       WHERE atp.attempt_id = ? AND atp.user_id = ?`,
      [attemptId, req.user.user_id],
    );
    if (!rows.length) {
      return res.status(404).json({ message: "Không tìm thấy lượt làm bài." });
    }
    const atp = rows[0];
    if (atp.status !== "In Progress") {
      return res.status(409).json({
        message: "Bài thi đã kết thúc.",
        status: atp.status,
      });
    }

    const deadline = computeDeadline(
      atp.start_time,
      atp.duration_minutes,
      atp.assignment_end_time,
    );
    if (Date.now() > deadline.getTime() + NETWORK_GRACE_SECONDS * 1000) {
      const finalized = await gradeAndFinalizeAttempt(attemptId, "Overdue");
      const showResult = Boolean(atp.show_result_immediately);
      return res.status(409).json({
        expired: true,
        message:
          "Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài của bạn.",
        attempt: normalizeAttempt(finalized.attempt),
        show_result_immediately: showResult,
        result: showResult ? finalized.result : null,
      });
    }

    const [inExam] = await pool.query(
      "SELECT 1 FROM EXAM_DETAIL WHERE exam_id = ? AND question_id = ?",
      [atp.exam_id, questionId],
    );
    if (!inExam.length) {
      return res
        .status(400)
        .json({ message: "Câu hỏi không thuộc đề thi của lượt làm bài này." });
    }

    await pool.query(
      `INSERT INTO ATTEMPT_DETAIL (attempt_id, question_id, selected_answer_id, selected_answer_ids, is_flagged)
       VALUES (?, ?, NULL, '[]', ?)
       ON DUPLICATE KEY UPDATE
         is_flagged = VALUES(is_flagged),
         updated_at = UTC_TIMESTAMP()`,
      [attemptId, questionId, isFlagged],
    );

    res.json({
      saved: true,
      question_id: questionId,
      is_flagged: isFlagged,
    });
  } catch (err) {
    console.error("Toggle flag error:", err);
    res.status(500).json({ message: "Lỗi lưu trạng thái gắn cờ câu hỏi." });
  }
};

// POST /api/attempts/:attemptId/submit (Student - Nộp bài & Chấm tự động)
exports.submitAttempt = async (req, res) => {
  const attemptId = parsePositiveInt(req.params.attemptId);
  if (!attemptId) {
    return res.status(400).json({ message: "Mã lượt thi không hợp lệ." });
  }

  const autoSubmit = Boolean(req.body?.auto_submit);

  try {
    const [rows] = await pool.query(
      `SELECT atp.*, ea.duration_minutes, ea.end_time AS assignment_end_time,
              ea.show_result_immediately
       FROM EXAM_ATTEMPT atp
       JOIN EXAM_ASSIGNMENT ea ON ea.assignment_id = atp.assignment_id
       WHERE atp.attempt_id = ? AND atp.user_id = ?`,
      [attemptId, req.user.user_id],
    );
    if (!rows.length) {
      return res.status(404).json({ message: "Không tìm thấy lượt làm bài." });
    }

    const atp = rows[0];
    const deadline = computeDeadline(
      atp.start_time,
      atp.duration_minutes,
      atp.assignment_end_time,
    );
    const isOverdue =
      autoSubmit ||
      Date.now() > deadline.getTime() + NETWORK_GRACE_SECONDS * 1000;

    const finalStatus = isOverdue ? "Overdue" : "Submitted";
    const finalized = await gradeAndFinalizeAttempt(attemptId, finalStatus);

    const showResult = Boolean(atp.show_result_immediately);
    const finalizedIsOverdue = finalized.attempt?.status === "Overdue";
    res.json({
      message: finalizedIsOverdue
        ? "Đã hết giờ làm bài. Hệ thống đã tự động nộp bài và chấm điểm!"
        : "Nộp bài thi thành công!",
      attempt: normalizeAttempt(finalized.attempt),
      show_result_immediately: showResult,
      result: showResult ? finalized.result : null,
    });
  } catch (err) {
    console.error("Submit attempt error:", err);
    res.status(500).json({ message: "Lỗi hệ thống khi nộp bài thi." });
  }
};

// GET /api/attempts/my-history (Student - BM13 Lịch sử & Kết quả làm bài)
exports.getMyHistory = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT atp.attempt_id, atp.assignment_id, atp.exam_id, atp.class_id,
              atp.start_time, atp.end_time, atp.status,
              e.exam_name, e.exam_code, s.subject_name,
              c.class_name, c.semester,
              ea.duration_minutes, ea.show_result_immediately,
              r.total_score, r.correct_count, r.incorrect_count, r.unanswered_count, r.total_questions, r.graded_at
       FROM EXAM_ATTEMPT atp
       JOIN EXAM e ON e.exam_id = atp.exam_id
       JOIN SUBJECT s ON s.subject_id = e.subject_id
       JOIN CLASS c ON c.class_id = atp.class_id
       JOIN EXAM_ASSIGNMENT ea ON ea.assignment_id = atp.assignment_id
       LEFT JOIN RESULT r ON r.attempt_id = atp.attempt_id
       WHERE atp.user_id = ? AND atp.status <> 'In Progress'
       ORDER BY atp.end_time DESC, atp.attempt_id DESC`,
      [req.user.user_id],
    );

    const history = rows.map((h) => {
      const show = Boolean(h.show_result_immediately);
      const durSeconds =
        h.start_time && h.end_time
          ? Math.max(
              1,
              Math.round(
                (new Date(h.end_time).getTime() -
                  new Date(h.start_time).getTime()) /
                  1000,
              ),
            )
          : null;
      return {
        ...h,
        start_time: toIsoUtc(h.start_time),
        end_time: toIsoUtc(h.end_time),
        graded_at: toIsoUtc(h.graded_at),
        show_result_immediately: show,
        duration_used_seconds: durSeconds,
        total_score: show ? h.total_score : null,
        correct_count: show ? h.correct_count : null,
        incorrect_count: show ? h.incorrect_count : null,
        unanswered_count: show ? h.unanswered_count : null,
      };
    });

    res.json({ history });
  } catch (err) {
    console.error("Get my history error:", err);
    res.status(500).json({ message: "Không thể tải lịch sử làm bài." });
  }
};

// GET /api/attempts/:attemptId/review (Student hoặc Giảng viên xem chi tiết bài làm)
exports.getAttemptReview = async (req, res) => {
  const attemptId = parsePositiveInt(req.params.attemptId);
  if (!attemptId) {
    return res.status(400).json({ message: "Mã lượt thi không hợp lệ." });
  }

  try {
    const [rows] = await pool.query(
      `SELECT atp.*, e.exam_name, e.exam_code, s.subject_name,
              c.class_name, c.lecturer_id, c.semester,
              ea.duration_minutes, ea.shuffle_questions, ea.show_result_immediately,
              u.full_name AS student_name, u.student_code, u.email AS student_email,
              r.total_score, r.correct_count, r.incorrect_count, r.unanswered_count, r.total_questions, r.graded_at
       FROM EXAM_ATTEMPT atp
       JOIN EXAM e ON e.exam_id = atp.exam_id
       JOIN SUBJECT s ON s.subject_id = e.subject_id
       JOIN CLASS c ON c.class_id = atp.class_id
       JOIN EXAM_ASSIGNMENT ea ON ea.assignment_id = atp.assignment_id
       JOIN USER u ON u.user_id = atp.user_id
       LEFT JOIN RESULT r ON r.attempt_id = atp.attempt_id
       WHERE atp.attempt_id = ?`,
      [attemptId],
    );
    if (!rows.length) {
      return res.status(404).json({ message: "Không tìm thấy bài thi." });
    }
    const info = rows[0];

    const isOwnerStudent =
      req.user.role === "Student" && info.user_id === req.user.user_id;
    const isOwnerLecturer =
      req.user.role === "Lecturer" && info.lecturer_id === req.user.user_id;

    if (!isOwnerStudent && !isOwnerLecturer) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền xem chi tiết bài làm này." });
    }
    if (info.status === "In Progress") {
      return res
        .status(400)
        .json({ message: "Bài thi chưa nộp, chưa thể xem đáp án." });
    }
    if (isOwnerStudent && !info.show_result_immediately) {
      return res.status(403).json({
        message:
          "Giảng viên đã tắt chế độ xem kết quả và đáp án ngay sau khi nộp cho ca thi này.",
      });
    }

    const [qRows] = await pool.query(
      `SELECT ed.question_order, ed.points, q.question_id, q.content, q.difficulty_level,
              q.question_type, q.explanation, ch.chapter_name
       FROM EXAM_DETAIL ed
       JOIN QUESTION q ON q.question_id = ed.question_id
       JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
       WHERE ed.exam_id = ?
       ORDER BY ed.question_order ASC`,
      [info.exam_id],
    );

    const orderedQuestions = info.shuffle_questions
      ? seededShuffle(qRows, info.attempt_id)
      : qRows;

    const qIds = orderedQuestions.map((q) => q.question_id);
    const ansMap = new Map();
    if (qIds.length > 0) {
      const [ansRows] = await pool.query(
        "SELECT * FROM ANSWER WHERE question_id IN (?) ORDER BY answer_order ASC, answer_id ASC",
        [qIds],
      );
      for (const a of ansRows) {
        if (!ansMap.has(a.question_id)) ansMap.set(a.question_id, []);
        ansMap.get(a.question_id).push({
          ...a,
          is_correct: Boolean(a.is_correct),
        });
      }
    }

    const [detailRows] = await pool.query(
      "SELECT * FROM ATTEMPT_DETAIL WHERE attempt_id = ?",
      [attemptId],
    );
    const detailMap = new Map();
    for (const d of detailRows) {
      detailMap.set(d.question_id, {
        selected: extractSelectedAnswerSet(d),
        is_flagged: Boolean(d.is_flagged),
      });
    }

    const reviewQuestions = orderedQuestions.map((q, idx) => {
      const answers = ansMap.get(q.question_id) || [];
      const correctIds = new Set(
        answers.filter((a) => a.is_correct).map((a) => Number(a.answer_id)),
      );
      const det = detailMap.get(q.question_id) || {
        selected: new Set(),
        is_flagged: false,
      };
      const selectedIds = det.selected;
      const isUnanswered = selectedIds.size === 0;
      const isCorrect =
        !isUnanswered &&
        correctIds.size > 0 &&
        selectedIds.size === correctIds.size &&
        [...correctIds].every((id) => selectedIds.has(id));

      return {
        ...q,
        display_index: idx + 1,
        selected_answer_ids: [...selectedIds],
        is_flagged: det.is_flagged,
        is_unanswered: isUnanswered,
        is_correct: isCorrect,
        answers: answers.map((a) => ({
          ...a,
          is_selected: selectedIds.has(Number(a.answer_id)),
        })),
      };
    });

    res.json({
      attempt: {
        attempt_id: info.attempt_id,
        exam_name: info.exam_name,
        exam_code: info.exam_code,
        subject_name: info.subject_name,
        class_name: info.class_name,
        semester: info.semester,
        student_name: info.student_name,
        student_code: info.student_code,
        student_email: info.student_email,
        start_time: toIsoUtc(info.start_time),
        end_time: toIsoUtc(info.end_time),
        status: info.status,
        duration_minutes: info.duration_minutes,
        total_score: info.total_score,
        correct_count: info.correct_count,
        incorrect_count: info.incorrect_count,
        unanswered_count: info.unanswered_count,
        total_questions: info.total_questions,
      },
      questions: reviewQuestions,
    });
  } catch (err) {
    console.error("Get attempt review error:", err);
    res.status(500).json({ message: "Không thể tải chi tiết bài làm." });
  }
};

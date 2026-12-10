const { pool } = require("../config/db");
const { parseJsonArray } = require("./helpers");

/**
 * Trích xuất tập hợp đáp án sinh viên đã chọn từ 1 dòng ATTEMPT_DETAIL
 */
function extractSelectedAnswerSet(detailRow) {
  if (!detailRow) return new Set();
  const ids = parseJsonArray(detailRow.selected_answer_ids);
  if (ids.length > 0) return new Set(ids);
  if (detailRow.selected_answer_id) {
    return new Set([Number(detailRow.selected_answer_id)]);
  }
  return new Set();
}

/**
 * Chấm điểm tự động một lượt làm bài (attempt_id) và lưu vào bảng RESULT.
 * - Hỗ trợ chính xác cả câu 1 đáp án ('single') và nhiều đáp án ('multiple') — phải chọn đúng & đủ.
 * - Câu chưa trả lời tính là không đúng và được thống kê riêng vào unanswered_count.
 * - Thang điểm 10 chuẩn: ROUND((correct_count / total_questions) * 10, 2)
 */
async function gradeAndFinalizeAttempt(
  attemptId,
  finalStatus = "Submitted",
  existingConn = null
) {
  const conn = existingConn || (await pool.getConnection());
  const manageTx = !existingConn;

  try {
    if (manageTx) await conn.beginTransaction();

    const [attempts] = await conn.query(
      "SELECT * FROM EXAM_ATTEMPT WHERE attempt_id = ? FOR UPDATE",
      [attemptId]
    );
    if (!attempts.length) {
      throw new Error("Không tìm thấy lượt làm bài.");
    }
    const attempt = attempts[0];

    // Idempotent: nếu đã nộp/chấm trước đó thì trả kết quả luôn
    if (attempt.status !== "In Progress") {
      const [existingResult] = await conn.query(
        "SELECT * FROM RESULT WHERE attempt_id = ?",
        [attemptId]
      );
      if (manageTx) await conn.commit();
      return { attempt, result: existingResult[0] || null };
    }

    // Lấy toàn bộ câu hỏi của đề thi
    const [examQuestions] = await conn.query(
      `SELECT ed.question_id, ed.points, q.question_type
       FROM EXAM_DETAIL ed
       JOIN QUESTION q ON q.question_id = ed.question_id
       WHERE ed.exam_id = ?
       ORDER BY ed.question_order ASC`,
      [attempt.exam_id]
    );

    const questionIds = examQuestions.map((q) => q.question_id);
    const totalQuestions = questionIds.length;

    // Lấy tập đáp án đúng của từng câu hỏi
    const correctMap = new Map();
    if (questionIds.length > 0) {
      const [correctRows] = await conn.query(
        `SELECT question_id, answer_id
         FROM ANSWER
         WHERE question_id IN (?) AND is_correct = TRUE`,
        [questionIds]
      );
      for (const row of correctRows) {
        if (!correctMap.has(row.question_id)) {
          correctMap.set(row.question_id, new Set());
        }
        correctMap.get(row.question_id).add(Number(row.answer_id));
      }
    }

    // Lấy các đáp án sinh viên đã chọn
    const [detailRows] = await conn.query(
      `SELECT question_id, selected_answer_id, selected_answer_ids
       FROM ATTEMPT_DETAIL
       WHERE attempt_id = ?`,
      [attemptId]
    );
    const selectedMap = new Map();
    for (const row of detailRows) {
      selectedMap.set(row.question_id, extractSelectedAnswerSet(row));
    }

    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;

    for (const qId of questionIds) {
      const expected = correctMap.get(qId) || new Set();
      const chosen = selectedMap.get(qId) || new Set();

      if (chosen.size === 0) {
        unansweredCount++;
        incorrectCount++;
      } else {
        const isExactMatch =
          expected.size > 0 &&
          chosen.size === expected.size &&
          [...expected].every((ansId) => chosen.has(ansId));
        if (isExactMatch) {
          correctCount++;
        } else {
          incorrectCount++;
        }
      }
    }

    const totalScore =
      totalQuestions > 0
        ? Number(((correctCount / totalQuestions) * 10).toFixed(2))
        : 0.0;

    const now = new Date();
    await conn.query(
      "UPDATE EXAM_ATTEMPT SET status = ?, end_time = ? WHERE attempt_id = ?",
      [finalStatus, now, attemptId]
    );

    await conn.query(
      `INSERT INTO RESULT (attempt_id, total_score, correct_count, incorrect_count, unanswered_count, total_questions, graded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_score = VALUES(total_score),
         correct_count = VALUES(correct_count),
         incorrect_count = VALUES(incorrect_count),
         unanswered_count = VALUES(unanswered_count),
         total_questions = VALUES(total_questions),
         graded_at = VALUES(graded_at)`,
      [
        attemptId,
        totalScore,
        correctCount,
        incorrectCount,
        unansweredCount,
        totalQuestions,
        now,
      ]
    );

    const [resRows] = await conn.query(
      "SELECT * FROM RESULT WHERE attempt_id = ?",
      [attemptId]
    );

    if (manageTx) await conn.commit();
    return {
      attempt: { ...attempt, status: finalStatus, end_time: now },
      result: resRows[0],
    };
  } catch (err) {
    if (manageTx) await conn.rollback();
    throw err;
  } finally {
    if (manageTx) conn.release();
  }
}

module.exports = { gradeAndFinalizeAttempt, extractSelectedAnswerSet };

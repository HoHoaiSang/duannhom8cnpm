const ExcelJS = require("exceljs");
const { pool } = require("../config/db");
const { extractSelectedAnswerSet } = require("../utils/grading");
const { parsePositiveInt } = require("../middleware/validate");

// Helper tính toán trọn bộ thống kê của một ca thi (dùng chung cho API xem & API xuất Excel)
async function buildAssignmentAnalytics(assignmentId, lecturerId) {
  const [asgRows] = await pool.query(
    `SELECT ea.*, e.exam_name, e.exam_code, s.subject_name, s.subject_code,
            c.class_name, c.join_code, c.semester, c.major
     FROM EXAM_ASSIGNMENT ea
     JOIN EXAM e ON e.exam_id = ea.exam_id
     JOIN SUBJECT s ON s.subject_id = e.subject_id
     JOIN CLASS c ON c.class_id = ea.class_id
     WHERE ea.assignment_id = ? AND c.lecturer_id = ?`,
    [assignmentId, lecturerId]
  );
  if (!asgRows.length) return null;
  const assignment = asgRows[0];

  // Danh sách toàn bộ sinh viên trong lớp (LEFT JOIN với bài làm và điểm)
  const [studentRows] = await pool.query(
    `SELECT u.user_id, u.full_name, u.student_code, u.email, en.join_date,
            atp.attempt_id, atp.start_time, atp.end_time, atp.status AS attempt_status,
            r.total_score, r.correct_count, r.incorrect_count, r.unanswered_count, r.total_questions
     FROM ENROLLMENT en
     JOIN USER u ON u.user_id = en.user_id
     LEFT JOIN EXAM_ATTEMPT atp ON atp.user_id = en.user_id AND atp.assignment_id = ?
     LEFT JOIN RESULT r ON r.attempt_id = atp.attempt_id
     WHERE en.class_id = ?
     ORDER BY (r.total_score IS NULL) ASC, r.total_score DESC, u.full_name ASC`,
    [assignmentId, assignment.class_id]
  );

  // Cũng bao gồm các sinh viên đã thi nhưng về sau bị gỡ khỏi ENROLLMENT (bảo toàn kết quả lịch sử)
  const enrolledIds = new Set(studentRows.map((s) => s.user_id));
  const [extraAttempts] = await pool.query(
    `SELECT u.user_id, u.full_name, u.student_code, u.email, NULL AS join_date,
            atp.attempt_id, atp.start_time, atp.end_time, atp.status AS attempt_status,
            r.total_score, r.correct_count, r.incorrect_count, r.unanswered_count, r.total_questions
     FROM EXAM_ATTEMPT atp
     JOIN USER u ON u.user_id = atp.user_id
     LEFT JOIN RESULT r ON r.attempt_id = atp.attempt_id
     WHERE atp.assignment_id = ? AND atp.status <> 'In Progress'`,
    [assignmentId]
  );
  for (const ex of extraAttempts) {
    if (!enrolledIds.has(ex.user_id)) {
      studentRows.push(ex);
    }
  }

  const scoreboard = studentRows.map((s) => {
    const isCompleted =
      s.attempt_status === "Submitted" || s.attempt_status === "Overdue";
    const score = isCompleted && s.total_score !== null ? Number(s.total_score) : null;
    const durationMin =
      isCompleted && s.start_time && s.end_time
        ? Math.max(
            1,
            Math.round(
              (new Date(s.end_time).getTime() - new Date(s.start_time).getTime()) /
                60000
            )
          )
        : null;
    let displayStatus = "Chưa thi";
    if (s.attempt_status === "Submitted") displayStatus = "Đã nộp";
    else if (s.attempt_status === "Overdue") displayStatus = "Quá hạn (Tự nộp)";
    else if (s.attempt_status === "In Progress") displayStatus = "Đang làm bài";

    return {
      user_id: s.user_id,
      student_code: s.student_code || "—",
      full_name: s.full_name,
      email: s.email,
      attempt_id: s.attempt_id || null,
      attempt_status: s.attempt_status || "NOT_TAKEN",
      display_status: displayStatus,
      start_time: s.start_time,
      end_time: s.end_time,
      duration_used_minutes: durationMin,
      total_score: score,
      correct_count: isCompleted ? Number(s.correct_count || 0) : null,
      incorrect_count: isCompleted ? Number(s.incorrect_count || 0) : null,
      unanswered_count: isCompleted ? Number(s.unanswered_count || 0) : null,
      total_questions: isCompleted ? Number(s.total_questions || 0) : null,
      passed: score !== null ? score >= 5.0 : null,
    };
  });

  const submitted = scoreboard.filter((s) => s.total_score !== null);
  const scores = submitted.map((s) => s.total_score);
  const totalStudents = scoreboard.length;
  const submittedCount = submitted.length;
  const passCount = submitted.filter((s) => s.total_score >= 5.0).length;
  const failCount = submittedCount - passCount;

  const avgScore =
    scores.length > 0
      ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2))
      : 0;
  const maxScore = scores.length > 0 ? Math.max(...scores) : 0;
  const minScore = scores.length > 0 ? Math.min(...scores) : 0;
  const passRate =
    submittedCount > 0 ? Number(((passCount / submittedCount) * 100).toFixed(1)) : 0;

  // So sánh điểm trung bình với ca thi liền trước trong cùng lớp học
  const [prevRows] = await pool.query(
    `SELECT ea.assignment_id, e.exam_name, ROUND(AVG(r.total_score), 2) AS prev_avg
     FROM EXAM_ASSIGNMENT ea
     JOIN EXAM e ON e.exam_id = ea.exam_id
     JOIN EXAM_ATTEMPT atp ON atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress'
     JOIN RESULT r ON r.attempt_id = atp.attempt_id
     WHERE ea.class_id = ? AND ea.assignment_id <> ? AND ea.start_time < ?
     GROUP BY ea.assignment_id, e.exam_name, ea.start_time
     ORDER BY ea.start_time DESC
     LIMIT 1`,
    [assignment.class_id, assignmentId, assignment.start_time]
  );
  const prevAvgScore = prevRows.length ? Number(prevRows[0].prev_avg) : null;
  const prevExamName = prevRows.length ? prevRows[0].exam_name : null;
  const scoreDelta =
    prevAvgScore !== null && scores.length > 0
      ? Number((avgScore - prevAvgScore).toFixed(2))
      : null;

  // Phân bố phổ điểm theo 6 khoảng chuẩn đồ án: 0-2, 2-4, 4-6, 6-8, 8-9, 9-10
  const buckets = [
    { label: "0 – 2", min: 0, max: 2, count: 0 },
    { label: "2 – 4", min: 2, max: 4, count: 0 },
    { label: "4 – 6", min: 4, max: 6, count: 0 },
    { label: "6 – 8", min: 6, max: 8, count: 0 },
    { label: "8 – 9", min: 8, max: 9, count: 0 },
    { label: "9 – 10", min: 9, max: 10.01, count: 0 },
  ];
  for (const sc of scores) {
    if (sc < 2) buckets[0].count++;
    else if (sc < 4) buckets[1].count++;
    else if (sc < 6) buckets[2].count++;
    else if (sc < 8) buckets[3].count++;
    else if (sc < 9) buckets[4].count++;
    else buckets[5].count++;
  }

  // Phân tích tỷ lệ trả lời đúng từng câu hỏi (Sắp xếp từ câu khó nhất đến dễ nhất)
  const [examQuestions] = await pool.query(
    `SELECT ed.question_order, q.question_id, q.content, q.difficulty_level, q.question_type, ch.chapter_name
     FROM EXAM_DETAIL ed
     JOIN QUESTION q ON q.question_id = ed.question_id
     JOIN CHAPTER ch ON ch.chapter_id = q.chapter_id
     WHERE ed.exam_id = ?
     ORDER BY ed.question_order ASC`,
    [assignment.exam_id]
  );

  const qIds = examQuestions.map((q) => q.question_id);
  const correctAnswerMap = new Map();
  if (qIds.length > 0) {
    const [ansRows] = await pool.query(
      "SELECT question_id, answer_id FROM ANSWER WHERE question_id IN (?) AND is_correct = TRUE",
      [qIds]
    );
    for (const a of ansRows) {
      if (!correctAnswerMap.has(a.question_id)) {
        correctAnswerMap.set(a.question_id, new Set());
      }
      correctAnswerMap.get(a.question_id).add(Number(a.answer_id));
    }
  }

  const submittedAttemptIds = submitted
    .map((s) => s.attempt_id)
    .filter(Boolean);
  const detailsByAttemptQ = new Map();
  if (submittedAttemptIds.length > 0) {
    const [detRows] = await pool.query(
      `SELECT attempt_id, question_id, selected_answer_id, selected_answer_ids, is_flagged
       FROM ATTEMPT_DETAIL
       WHERE attempt_id IN (?)`,
      [submittedAttemptIds]
    );
    for (const d of detRows) {
      detailsByAttemptQ.set(`${d.attempt_id}:${d.question_id}`, d);
    }
  }

  const questionAnalysis = examQuestions.map((q) => {
    const expected = correctAnswerMap.get(q.question_id) || new Set();
    let correctCnt = 0;
    let incorrectCnt = 0;
    let unansweredCnt = 0;
    let flaggedCnt = 0;

    for (const atpId of submittedAttemptIds) {
      const det = detailsByAttemptQ.get(`${atpId}:${q.question_id}`);
      if (det && det.is_flagged) flaggedCnt++;
      const chosen = extractSelectedAnswerSet(det);
      if (chosen.size === 0) {
        unansweredCnt++;
      } else {
        const match =
          expected.size > 0 &&
          chosen.size === expected.size &&
          [...expected].every((id) => chosen.has(id));
        if (match) correctCnt++;
        else incorrectCnt++;
      }
    }

    const correctRate =
      submittedAttemptIds.length > 0
        ? Number(((correctCnt / submittedAttemptIds.length) * 100).toFixed(1))
        : 0;

    return {
      question_id: q.question_id,
      display_code: `#Q${1000 + Number(q.question_id)}`,
      question_order: q.question_order,
      content: q.content,
      difficulty_level: q.difficulty_level,
      chapter_name: q.chapter_name,
      total_attempts: submittedAttemptIds.length,
      correct_count: correctCnt,
      incorrect_count: incorrectCnt,
      unanswered_count: unansweredCnt,
      flagged_count: flaggedCnt,
      correct_rate: correctRate,
    };
  });

  // Sắp xếp từ câu khó nhất (tỷ lệ đúng thấp nhất) đến dễ nhất
  questionAnalysis.sort((a, b) => a.correct_rate - b.correct_rate);

  return {
    assignment,
    kpis: {
      total_students: totalStudents,
      submitted_count: submittedCount,
      not_submitted_count: totalStudents - submittedCount,
      avg_score: avgScore,
      prev_avg_score: prevAvgScore,
      prev_exam_name: prevExamName,
      score_delta: scoreDelta,
      max_score: maxScore,
      min_score: minScore,
      pass_count: passCount,
      fail_count: failCount,
      pass_rate: passRate,
    },
    score_distribution: buckets,
    scoreboard,
    question_analysis: questionAnalysis,
  };
}

// GET /api/statistics/dashboard
exports.getDashboard = async (req, res) => {
  try {
    if (req.user.role === "Lecturer") {
      const uid = req.user.user_id;
      const [[clsCnt]] = await pool.query(
        "SELECT COUNT(*) AS cnt FROM CLASS WHERE lecturer_id = ?",
        [uid]
      );
      const [[stuCnt]] = await pool.query(
        `SELECT COUNT(DISTINCT e.user_id) AS cnt
         FROM ENROLLMENT e
         JOIN CLASS c ON c.class_id = e.class_id
         WHERE c.lecturer_id = ?`,
        [uid]
      );
      const [[qCnt]] = await pool.query(
        "SELECT COUNT(*) AS cnt FROM QUESTION WHERE lecturer_id = ?",
        [uid]
      );
      const [[exCnt]] = await pool.query(
        "SELECT COUNT(*) AS cnt FROM EXAM WHERE lecturer_id = ?",
        [uid]
      );
      const [[activeAsgCnt]] = await pool.query(
        `SELECT COUNT(*) AS cnt
         FROM EXAM_ASSIGNMENT ea
         JOIN CLASS c ON c.class_id = ea.class_id
         WHERE c.lecturer_id = ? AND ea.status = 'OPEN' AND ea.end_time >= UTC_TIMESTAMP()`,
        [uid]
      );

      const [recentAssignments] = await pool.query(
        `SELECT ea.assignment_id, ea.start_time, ea.end_time, ea.duration_minutes, ea.status,
                e.exam_name, e.exam_code, c.class_name, s.subject_name,
          (SELECT COUNT(*) FROM ENROLLMENT en WHERE en.class_id = c.class_id) AS total_students,
          (SELECT COUNT(*) FROM EXAM_ATTEMPT atp
            WHERE atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress') AS submitted_count,
          (SELECT ROUND(AVG(r.total_score), 2)
            FROM EXAM_ATTEMPT atp JOIN RESULT r ON r.attempt_id = atp.attempt_id
            WHERE atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress') AS avg_score
         FROM EXAM_ASSIGNMENT ea
         JOIN EXAM e ON e.exam_id = ea.exam_id
         JOIN CLASS c ON c.class_id = ea.class_id
         JOIN SUBJECT s ON s.subject_id = e.subject_id
         WHERE c.lecturer_id = ? AND ea.status <> 'CANCELLED'
         ORDER BY ea.start_time DESC
         LIMIT 6`,
        [uid]
      );

      const [questionBySubject] = await pool.query(
        `SELECT s.subject_id, s.subject_name, COUNT(q.question_id) AS count
         FROM SUBJECT s
         LEFT JOIN CHAPTER ch ON ch.subject_id = s.subject_id
         LEFT JOIN QUESTION q ON q.chapter_id = ch.chapter_id AND q.lecturer_id = ?
         GROUP BY s.subject_id, s.subject_name
         ORDER BY count DESC, s.subject_name ASC`,
        [uid]
      );

      const [diffRows] = await pool.query(
        `SELECT difficulty_level, COUNT(*) AS count
         FROM QUESTION
         WHERE lecturer_id = ?
         GROUP BY difficulty_level`,
        [uid]
      );

      return res.json({
        role: "Lecturer",
        kpis: {
          total_classes: Number(clsCnt.cnt),
          total_students: Number(stuCnt.cnt),
          total_questions: Number(qCnt.cnt),
          total_exams: Number(exCnt.cnt),
          active_assignments: Number(activeAsgCnt.cnt),
        },
        recent_assignments: recentAssignments,
        question_by_subject: questionBySubject,
        difficulty_distribution: diffRows,
      });
    }

    // Student Dashboard
    const uid = req.user.user_id;
    const [[clsCnt]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM ENROLLMENT WHERE user_id = ?",
      [uid]
    );
    const [[upcomingCnt]] = await pool.query(
      `SELECT COUNT(*) AS cnt
       FROM ENROLLMENT en
       JOIN EXAM_ASSIGNMENT ea ON ea.class_id = en.class_id
       WHERE en.user_id = ?
         AND ea.status = 'OPEN'
         AND ea.end_time >= UTC_TIMESTAMP()
         AND NOT EXISTS (
           SELECT 1 FROM EXAM_ATTEMPT atp
           WHERE atp.assignment_id = ea.assignment_id
             AND atp.user_id = en.user_id
             AND atp.status <> 'In Progress'
         )`,
      [uid]
    );

    const [myResults] = await pool.query(
      `SELECT atp.attempt_id, atp.end_time, e.exam_name, c.class_name, s.subject_name,
              ea.show_result_immediately, r.total_score, r.correct_count, r.total_questions
       FROM EXAM_ATTEMPT atp
       JOIN EXAM e ON e.exam_id = atp.exam_id
       JOIN CLASS c ON c.class_id = atp.class_id
       JOIN SUBJECT s ON s.subject_id = e.subject_id
       JOIN EXAM_ASSIGNMENT ea ON ea.assignment_id = atp.assignment_id
       JOIN RESULT r ON r.attempt_id = atp.attempt_id
       WHERE atp.user_id = ? AND atp.status <> 'In Progress'
       ORDER BY atp.end_time ASC`,
      [uid]
    );

    const visibleScores = myResults
      .filter((r) => Boolean(r.show_result_immediately))
      .map((r) => Number(r.total_score));
    const avgScore =
      visibleScores.length > 0
        ? Number(
            (
              visibleScores.reduce((a, b) => a + b, 0) / visibleScores.length
            ).toFixed(2)
          )
        : 0;
    const highestScore =
      visibleScores.length > 0 ? Math.max(...visibleScores) : 0;

    res.json({
      role: "Student",
      kpis: {
        enrolled_classes: Number(clsCnt.cnt),
        upcoming_exams: Number(upcomingCnt.cnt),
        completed_exams: myResults.length,
        avg_score: avgScore,
        highest_score: highestScore,
      },
      score_trend: myResults
        .filter((r) => Boolean(r.show_result_immediately))
        .slice(-8)
        .map((r) => ({
          exam_name: r.exam_name,
          total_score: Number(r.total_score),
          end_time: r.end_time,
        })),
    });
  } catch (err) {
    console.error("Dashboard error:", err);
    res.status(500).json({ message: "Không thể tải dữ liệu bảng điều khiển." });
  }
};

// GET /api/statistics/assignment/:assignmentId (Lecturer - BM14)
exports.getAssignmentStatistics = async (req, res) => {
  const assignmentId = parsePositiveInt(req.params.assignmentId);
  if (!assignmentId) {
    return res.status(400).json({ message: "Mã ca thi không hợp lệ." });
  }

  try {
    const data = await buildAssignmentAnalytics(assignmentId, req.user.user_id);
    if (!data) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy ca thi hoặc bạn không có quyền xem." });
    }
    res.json(data);
  } catch (err) {
    console.error("Assignment stats error:", err);
    res.status(500).json({ message: "Không thể tải thống kê ca thi." });
  }
};

// GET /api/statistics/assignment/:assignmentId/export (Lecturer - Xuất bảng điểm .xlsx UTF-8)
exports.exportAssignmentExcel = async (req, res) => {
  const assignmentId = parsePositiveInt(req.params.assignmentId);
  if (!assignmentId) {
    return res.status(400).json({ message: "Mã ca thi không hợp lệ." });
  }

  try {
    const data = await buildAssignmentAnalytics(assignmentId, req.user.user_id);
    if (!data) {
      return res.status(404).json({ message: "Không tìm thấy ca thi." });
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = "Examly v3.0";
    wb.created = new Date();

    // Sheet 1: Bảng điểm chi tiết sinh viên
    const ws1 = wb.addWorksheet("Bang diem chi tiet");
    ws1.mergeCells("A1:I1");
    ws1.getCell("A1").value = `BẢNG ĐIỂM THI TRẮC NGHIỆM – ${data.assignment.exam_name.toUpperCase()}`;
    ws1.getCell("A1").font = { name: "Arial", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
    ws1.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B27D3" } };
    ws1.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    ws1.getRow(1).height = 30;

    ws1.mergeCells("A2:I2");
    ws1.getCell("A2").value = `Lớp: ${data.assignment.class_name} (${data.assignment.join_code})  |  Môn: ${data.assignment.subject_name}  |  Học kỳ: ${data.assignment.semester}`;
    ws1.getCell("A2").font = { name: "Arial", size: 10, italic: true };
    ws1.getCell("A2").alignment = { horizontal: "center" };

    ws1.mergeCells("A3:I3");
    ws1.getCell("A3").value = `Đã nộp: ${data.kpis.submitted_count}/${data.kpis.total_students} SV  |  Điểm TB: ${data.kpis.avg_score}  |  Cao nhất: ${data.kpis.max_score}  |  Thấp nhất: ${data.kpis.min_score}  |  Tỷ lệ đạt (>=5.0): ${data.kpis.pass_rate}%`;
    ws1.getCell("A3").font = { name: "Arial", size: 10, bold: true, color: { argb: "FF1E3A8A" } };
    ws1.getCell("A3").alignment = { horizontal: "center" };

    ws1.addRow([]);

    const headerRow = ws1.addRow([
      "STT",
      "MSSV",
      "Họ và tên",
      "Email",
      "Trạng thái",
      "Số câu đúng",
      "Thời gian làm (phút)",
      "Điểm (thang 10)",
      "Kết quả",
    ]);
    headerRow.eachCell((cell) => {
      cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });
    headerRow.height = 24;

    data.scoreboard.forEach((s, idx) => {
      const row = ws1.addRow([
        idx + 1,
        s.student_code,
        s.full_name,
        s.email,
        s.display_status,
        s.correct_count !== null ? `${s.correct_count}/${s.total_questions}` : "—",
        s.duration_used_minutes !== null ? s.duration_used_minutes : "—",
        s.total_score !== null ? s.total_score : "—",
        s.passed === null ? "Chưa thi" : s.passed ? "Đạt" : "Không đạt",
      ]);
      row.eachCell((cell, colNumber) => {
        cell.font = { name: "Arial", size: 10 };
        cell.border = {
          top: { style: "thin", color: { argb: "FFE2E8F0" } },
          left: { style: "thin", color: { argb: "FFE2E8F0" } },
          bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
          right: { style: "thin", color: { argb: "FFE2E8F0" } },
        };
        if ([1, 2, 5, 6, 7, 8, 9].includes(colNumber)) {
          cell.alignment = { horizontal: "center", vertical: "middle" };
        }
        if (colNumber === 8 && typeof cell.value === "number") {
          cell.numFmt = "0.00";
          cell.font = {
            name: "Arial",
            size: 10,
            bold: true,
            color: { argb: cell.value >= 5 ? "FF15803D" : "FFB91C1C" },
          };
        }
      });
    });

    ws1.columns = [
      { width: 6 },
      { width: 15 },
      { width: 28 },
      { width: 32 },
      { width: 18 },
      { width: 14 },
      { width: 20 },
      { width: 16 },
      { width: 14 },
    ];

    // Sheet 2: Phân tích độ khó câu hỏi
    const ws2 = wb.addWorksheet("Phan tich cau hoi");
    const h2 = ws2.addRow([
      "Mã câu",
      "Chương học",
      "Mức độ",
      "Nội dung câu hỏi",
      "Số SV làm đúng",
      "Số SV làm sai",
      "Bỏ trống",
      "Số lượt gắn cờ",
      "Tỷ lệ đúng (%)",
    ]);
    h2.eachCell((cell) => {
      cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B27D3" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });
    data.question_analysis.forEach((q) => {
      ws2.addRow([
        q.display_code,
        q.chapter_name,
        q.difficulty_level,
        q.content,
        q.correct_count,
        q.incorrect_count,
        q.unanswered_count,
        q.flagged_count,
        q.correct_rate,
      ]);
    });
    ws2.columns = [
      { width: 10 },
      { width: 32 },
      { width: 12 },
      { width: 60 },
      { width: 15 },
      { width: 15 },
      { width: 12 },
      { width: 15 },
      { width: 15 },
    ];

    const sanitizeFilePart = (val) =>
      String(val || "")
        .replace(/[^A-Za-z0-9_-]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "") || "file";
    const safeFileName = `BangDiem_${sanitizeFilePart(data.assignment.join_code)}_${sanitizeFilePart(data.assignment.exam_code || assignmentId)}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeFileName}"`
    );

    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error("Export Excel error:", err);
    res.status(500).json({ message: "Lỗi khi xuất tệp Excel bảng điểm." });
  }
};

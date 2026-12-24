const { pool } = require("../config/db");
const { formatDateTimeSQL } = require("../utils/helpers");
const { parsePositiveInt } = require("../middleware/validate");

// GET /api/assignments
exports.listAssignments = async (req, res) => {
  try {
    if (req.user.role === "Lecturer") {
      const { class_id, exam_id, status } = req.query;
      let sql = `
        SELECT ea.*, e.exam_name, e.exam_code, s.subject_name,
               c.class_name, c.join_code, c.semester, c.major,
          (SELECT COUNT(*) FROM EXAM_DETAIL ed WHERE ed.exam_id = e.exam_id) AS question_count,
          (SELECT COUNT(*) FROM ENROLLMENT en WHERE en.class_id = c.class_id) AS total_students,
          (SELECT COUNT(*) FROM EXAM_ATTEMPT atp
            WHERE atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress') AS submitted_count,
          (SELECT ROUND(AVG(r.total_score), 2)
            FROM EXAM_ATTEMPT atp
            JOIN RESULT r ON r.attempt_id = atp.attempt_id
            WHERE atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress') AS avg_score
        FROM EXAM_ASSIGNMENT ea
        JOIN EXAM e ON e.exam_id = ea.exam_id
        JOIN CLASS c ON c.class_id = ea.class_id
        JOIN SUBJECT s ON s.subject_id = e.subject_id
        WHERE c.lecturer_id = ?
      `;
      const params = [req.user.user_id];

      if (class_id && class_id !== "ALL") {
        sql += " AND ea.class_id = ?";
        params.push(Number(class_id));
      }
      if (exam_id && exam_id !== "ALL") {
        sql += " AND ea.exam_id = ?";
        params.push(Number(exam_id));
      }
      if (status && status !== "ALL") {
        sql += " AND ea.status = ?";
        params.push(status);
      }

      sql += " ORDER BY ea.start_time DESC, ea.assignment_id DESC";
      const [rows] = await pool.query(sql, params);

      const now = new Date();
      const assignments = rows.map((a) => {
        const start = new Date(a.start_time);
        const end = new Date(a.end_time);
        let computed_phase = "ONGOING";
        if (a.status === "CANCELLED") computed_phase = "CANCELLED";
        else if (a.status === "CLOSED" || now > end) computed_phase = "CLOSED";
        else if (now < start) computed_phase = "UPCOMING";

        return {
          ...a,
          shuffle_questions: Boolean(a.shuffle_questions),
          show_result_immediately: Boolean(a.show_result_immediately),
          computed_phase,
        };
      });

      return res.json({ assignments });
    }

    // Student role: tất cả ca thi thuộc các lớp sinh viên đang theo học
    const { class_id } = req.query;
    let sql = `
      SELECT ea.*, e.exam_name, e.exam_code, s.subject_name,
             c.class_name, c.join_code, c.semester,
             u.full_name AS lecturer_name,
        (SELECT COUNT(*) FROM EXAM_DETAIL ed WHERE ed.exam_id = e.exam_id) AS question_count,
        atp.attempt_id, atp.status AS attempt_status, atp.start_time AS attempt_start_time, atp.end_time AS attempt_end_time,
        r.total_score, r.correct_count, r.total_questions
      FROM ENROLLMENT en
      JOIN CLASS c ON c.class_id = en.class_id
      JOIN USER u ON u.user_id = c.lecturer_id
      JOIN EXAM_ASSIGNMENT ea ON ea.class_id = c.class_id AND ea.status <> 'CANCELLED'
      JOIN EXAM e ON e.exam_id = ea.exam_id
      JOIN SUBJECT s ON s.subject_id = e.subject_id
      LEFT JOIN EXAM_ATTEMPT atp ON atp.assignment_id = ea.assignment_id AND atp.user_id = en.user_id
      LEFT JOIN RESULT r ON r.attempt_id = atp.attempt_id
      WHERE en.user_id = ?
    `;
    const params = [req.user.user_id];
    if (class_id && class_id !== "ALL") {
      sql += " AND c.class_id = ?";
      params.push(Number(class_id));
    }
    sql += " ORDER BY ea.start_time DESC";

    const [rows] = await pool.query(sql, params);
    const now = new Date();

    const assignments = rows.map((a) => {
      const start = new Date(a.start_time);
      const end = new Date(a.end_time);
      let student_state = "AVAILABLE";

      if (a.attempt_status === "Submitted" || a.attempt_status === "Overdue") {
        student_state = "COMPLETED";
      } else if (a.attempt_status === "In Progress") {
        student_state = now > end ? "EXPIRED" : "IN_PROGRESS";
      } else if (a.status === "CLOSED" || now > end) {
        student_state = "EXPIRED";
      } else if (now < start) {
        student_state = "UPCOMING";
      }

      const showResult = Boolean(a.show_result_immediately);
      return {
        ...a,
        shuffle_questions: Boolean(a.shuffle_questions),
        show_result_immediately: showResult,
        student_state,
        // Ẩn điểm nếu giảng viên tắt công tắc cho phép xem kết quả ngay
        total_score: showResult ? a.total_score : null,
        correct_count: showResult ? a.correct_count : null,
      };
    });

    res.json({ assignments });
  } catch (err) {
    console.error("List assignments error:", err);
    res.status(500).json({ message: "Không thể tải danh sách ca thi." });
  }
};

// POST /api/assignments (Lecturer - BM11)
exports.createAssignment = async (req, res) => {
  const {
    exam_id,
    class_id,
    start_time,
    end_time,
    duration_minutes,
    shuffle_questions = false,
    show_result_immediately = true,
  } = req.body || {};

  const examId = parsePositiveInt(exam_id);
  const classId = parsePositiveInt(class_id);
  const dur = Number(duration_minutes);

  if (!examId || !classId || !start_time || !end_time) {
    return res.status(400).json({
      message: "Vui lòng chọn Đề thi, Lớp học, Thời gian mở và Thời gian đóng.",
    });
  }
  if (!Number.isInteger(dur) || dur < 1 || dur > 300) {
    return res
      .status(400)
      .json({ message: "Thời lượng làm bài phải từ 1 đến 300 phút." });
  }

  const startDate = new Date(start_time);
  const endDate = new Date(end_time);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return res.status(400).json({ message: "Định dạng ngày giờ không hợp lệ." });
  }
  if (endDate <= startDate) {
    return res.status(400).json({
      message: "Thời gian đóng bài thi phải diễn ra sau thời gian mở bài thi.",
    });
  }

  try {
    const [examRows] = await pool.query(
      "SELECT * FROM EXAM WHERE exam_id = ? AND lecturer_id = ?",
      [examId, req.user.user_id]
    );
    if (!examRows.length) {
      return res
        .status(404)
        .json({ message: "Đề thi không tồn tại hoặc không thuộc quyền quản lý của bạn." });
    }

    const [classRows] = await pool.query(
      "SELECT * FROM CLASS WHERE class_id = ? AND lecturer_id = ?",
      [classId, req.user.user_id]
    );
    if (!classRows.length) {
      return res
        .status(404)
        .json({ message: "Lớp học không tồn tại hoặc không thuộc quyền quản lý của bạn." });
    }

    const [ins] = await pool.query(
      `INSERT INTO EXAM_ASSIGNMENT
         (exam_id, class_id, start_time, end_time, duration_minutes, shuffle_questions, show_result_immediately, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      [
        examId,
        classId,
        formatDateTimeSQL(startDate),
        formatDateTimeSQL(endDate),
        dur,
        Boolean(shuffle_questions),
        Boolean(show_result_immediately),
      ]
    );

    res.status(201).json({
      message: `Giao đề "${examRows[0].exam_name}" cho lớp "${classRows[0].class_name}" thành công!`,
      assignment_id: ins.insertId,
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message: "Đề thi này đã được giao cho lớp học đã chọn rồi.",
      });
    }
    console.error("Create assignment error:", err);
    res.status(500).json({ message: "Lỗi khi giao đề thi cho lớp." });
  }
};

// PUT /api/assignments/:assignmentId (Lecturer - Đóng/Mở ca thi, cập nhật thời gian & công tắc)
exports.updateAssignment = async (req, res) => {
  const assignmentId = parsePositiveInt(req.params.assignmentId);
  if (!assignmentId) {
    return res.status(400).json({ message: "Mã ca thi không hợp lệ." });
  }

  try {
    const [rows] = await pool.query(
      `SELECT ea.*
       FROM EXAM_ASSIGNMENT ea
       JOIN CLASS c ON c.class_id = ea.class_id
       WHERE ea.assignment_id = ? AND c.lecturer_id = ?`,
      [assignmentId, req.user.user_id]
    );
    if (!rows.length) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy ca thi hoặc bạn không có quyền chỉnh sửa." });
    }

    const body = req.body || {};
    const current = rows[0];

    let nextStatus = current.status;
    if (body.status !== undefined) {
      if (!["OPEN", "CLOSED", "CANCELLED"].includes(body.status)) {
        return res
          .status(400)
          .json({ message: "Trạng thái ca thi không hợp lệ." });
      }
      nextStatus = body.status;
    }

    const nextStartRaw =
      body.start_time !== undefined ? body.start_time : current.start_time;
    const nextEndRaw =
      body.end_time !== undefined ? body.end_time : current.end_time;
    const startDate = nextStartRaw ? new Date(nextStartRaw) : new Date(NaN);
    const endDate = nextEndRaw ? new Date(nextEndRaw) : new Date(NaN);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      return res
        .status(400)
        .json({ message: "Định dạng ngày giờ không hợp lệ." });
    }
    if (endDate <= startDate) {
      return res
        .status(400)
        .json({ message: "Thời gian đóng ca thi phải sau thời gian mở ca thi." });
    }
    const nextStart = formatDateTimeSQL(startDate);
    const nextEnd = formatDateTimeSQL(endDate);

    const nextDur =
      body.duration_minutes !== undefined
        ? Number(body.duration_minutes)
        : Number(current.duration_minutes);
    if (!Number.isInteger(nextDur) || nextDur < 1 || nextDur > 300) {
      return res
        .status(400)
        .json({ message: "Thời lượng làm bài phải từ 1 đến 300 phút." });
    }

    const nextShuffle =
      body.shuffle_questions !== undefined
        ? Boolean(body.shuffle_questions)
        : Boolean(current.shuffle_questions);
    const nextShowResult =
      body.show_result_immediately !== undefined
        ? Boolean(body.show_result_immediately)
        : Boolean(current.show_result_immediately);

    await pool.query(
      `UPDATE EXAM_ASSIGNMENT
       SET start_time = ?, end_time = ?, duration_minutes = ?,
           shuffle_questions = ?, show_result_immediately = ?, status = ?
       WHERE assignment_id = ?`,
      [
        nextStart,
        nextEnd,
        nextDur,
        nextShuffle,
        nextShowResult,
        nextStatus,
        assignmentId,
      ]
    );

    res.json({ message: "Cập nhật cấu hình ca thi thành công!" });
  } catch (err) {
    console.error("Update assignment error:", err);
    res.status(500).json({ message: "Lỗi khi cập nhật ca thi." });
  }
};

// DELETE /api/assignments/:assignmentId (Lecturer)
exports.deleteAssignment = async (req, res) => {
  const assignmentId = parsePositiveInt(req.params.assignmentId);
  if (!assignmentId) {
    return res.status(400).json({ message: "Mã ca thi không hợp lệ." });
  }

  try {
    const [rows] = await pool.query(
      `SELECT ea.assignment_id
       FROM EXAM_ASSIGNMENT ea
       JOIN CLASS c ON c.class_id = ea.class_id
       WHERE ea.assignment_id = ? AND c.lecturer_id = ?`,
      [assignmentId, req.user.user_id]
    );
    if (!rows.length) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy ca thi hoặc bạn không có quyền xóa." });
    }

    const [[cnt]] = await pool.query(
      "SELECT COUNT(*) AS total FROM EXAM_ATTEMPT WHERE assignment_id = ?",
      [assignmentId]
    );
    if (Number(cnt.total) > 0) {
      return res.status(409).json({
        message:
          "Không thể xóa ca thi đã có sinh viên làm bài. Hãy chuyển trạng thái sang Đóng ca thi.",
      });
    }

    await pool.query("DELETE FROM EXAM_ASSIGNMENT WHERE assignment_id = ?", [
      assignmentId,
    ]);
    res.json({ message: "Đã thu hồi ca thi thành công." });
  } catch (err) {
    console.error("Delete assignment error:", err);
    res.status(500).json({ message: "Lỗi khi xóa ca thi." });
  }
};

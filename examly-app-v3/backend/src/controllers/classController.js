const { pool } = require("../config/db");
const { generateJoinCode } = require("../utils/helpers");
const { parsePositiveInt } = require("../middleware/validate");

// GET /api/classes
exports.listClasses = async (req, res) => {
  try {
    if (req.user.role === "Lecturer") {
      const { semester, search, subject_id } = req.query;
      let sql = `
        SELECT c.*, s.subject_name, s.subject_code,
          (SELECT COUNT(*) FROM ENROLLMENT e WHERE e.class_id = c.class_id) AS student_count,
          (SELECT COUNT(*) FROM EXAM_ASSIGNMENT ea WHERE ea.class_id = c.class_id AND ea.status <> 'CANCELLED') AS exam_count,
          (SELECT COUNT(*) FROM EXAM_ATTEMPT atp WHERE atp.class_id = c.class_id AND atp.status <> 'In Progress') AS submitted_attempts
        FROM CLASS c
        JOIN SUBJECT s ON s.subject_id = c.subject_id
        WHERE c.lecturer_id = ?
      `;
      const params = [req.user.user_id];

      if (semester && semester !== "ALL") {
        sql += " AND c.semester = ?";
        params.push(semester);
      }
      if (subject_id && subject_id !== "ALL") {
        sql += " AND c.subject_id = ?";
        params.push(Number(subject_id));
      }
      if (search && search.trim()) {
        sql +=
          " AND (c.class_name LIKE ? OR c.join_code LIKE ? OR s.subject_name LIKE ?)";
        const kw = `%${search.trim()}%`;
        params.push(kw, kw, kw);
      }
      sql += " ORDER BY c.created_at DESC, c.class_id DESC";

      const [classes] = await pool.query(sql, params);
      const [semRows] = await pool.query(
        "SELECT DISTINCT semester FROM CLASS WHERE lecturer_id = ? ORDER BY semester DESC",
        [req.user.user_id]
      );

      const enriched = classes.map((c) => {
        const expected = Number(c.student_count) * Number(c.exam_count);
        const completion_rate =
          expected > 0
            ? Math.min(100, Math.round((Number(c.submitted_attempts) / expected) * 100))
            : 0;
        return { ...c, completion_rate };
      });

      return res.json({
        classes: enriched,
        semesters: semRows.map((r) => r.semester),
      });
    }

    // Student role: danh sách lớp đã tham gia kèm số bài thi đang mở / sắp tới
    const [classes] = await pool.query(
      `SELECT c.class_id, c.class_name, c.join_code, c.semester, c.major, c.schedule, c.description,
              s.subject_id, s.subject_name, s.subject_code,
              u.full_name AS lecturer_name, u.email AS lecturer_email,
              e.join_date,
              (SELECT COUNT(*) FROM EXAM_ASSIGNMENT ea
                WHERE ea.class_id = c.class_id AND ea.status <> 'CANCELLED') AS exam_count,
              (SELECT COUNT(*) FROM EXAM_ASSIGNMENT ea
                WHERE ea.class_id = c.class_id
                  AND ea.status = 'OPEN'
                  AND ea.end_time >= UTC_TIMESTAMP()
                  AND NOT EXISTS (
                    SELECT 1 FROM EXAM_ATTEMPT atp
                    WHERE atp.assignment_id = ea.assignment_id
                      AND atp.user_id = e.user_id
                      AND atp.status <> 'In Progress'
                  )) AS upcoming_exam_count
       FROM ENROLLMENT e
       JOIN CLASS c ON c.class_id = e.class_id
       JOIN SUBJECT s ON s.subject_id = c.subject_id
       JOIN USER u ON u.user_id = c.lecturer_id
       WHERE e.user_id = ?
       ORDER BY e.join_date DESC`,
      [req.user.user_id]
    );

    res.json({ classes });
  } catch (err) {
    console.error("Get classes error:", err);
    res.status(500).json({ message: "Không thể tải danh sách lớp học." });
  }
};

// POST /api/classes (Lecturer - BM06)
exports.createClass = async (req, res) => {
  const {
    class_name,
    subject_id,
    semester,
    major,
    schedule,
    max_students,
    description,
  } = req.body;

  if (!class_name || !class_name.trim() || !subject_id || !semester || !semester.trim()) {
    return res.status(400).json({
      message: "Vui lòng nhập đầy đủ Tên lớp, Môn học và Học kỳ.",
    });
  }

  const maxStu =
    max_students !== undefined && max_students !== null && max_students !== ""
      ? Number(max_students)
      : null;
  if (maxStu !== null && (!Number.isInteger(maxStu) || maxStu < 1 || maxStu > 500)) {
    return res
      .status(400)
      .json({ message: "Sĩ số tối đa phải là số nguyên từ 1 đến 500." });
  }

  try {
    let joinCode = generateJoinCode();
    for (let i = 0; i < 15; i++) {
      const [exists] = await pool.query(
        "SELECT class_id FROM CLASS WHERE join_code = ?",
        [joinCode]
      );
      if (!exists.length) break;
      joinCode = generateJoinCode();
    }

    const [ins] = await pool.query(
      `INSERT INTO CLASS (class_name, join_code, semester, major, schedule, max_students, description, subject_id, lecturer_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        class_name.trim(),
        joinCode,
        semester.trim(),
        major ? major.trim() : null,
        schedule ? schedule.trim() : null,
        maxStu,
        description ? description.trim() : null,
        Number(subject_id),
        req.user.user_id,
      ]
    );

    const [rows] = await pool.query(
      `SELECT c.*, s.subject_name, s.subject_code
       FROM CLASS c
       JOIN SUBJECT s ON s.subject_id = c.subject_id
       WHERE c.class_id = ?`,
      [ins.insertId]
    );

    res.status(201).json({
      message: `Tạo lớp học thành công! Mã tham gia: ${joinCode}`,
      class: { ...rows[0], student_count: 0, exam_count: 0, completion_rate: 0 },
    });
  } catch (err) {
    console.error("Create class error:", err);
    res.status(500).json({ message: "Lỗi khi tạo lớp học mới." });
  }
};

// PUT /api/classes/:classId (Lecturer - BM07, giữ nguyên join_code)
exports.updateClass = async (req, res) => {
  const classId = parsePositiveInt(req.params.classId);
  if (!classId) {
    return res.status(400).json({ message: "Mã lớp học không hợp lệ." });
  }

  const {
    class_name,
    subject_id,
    semester,
    major,
    schedule,
    max_students,
    description,
    is_active,
  } = req.body;

  if (!class_name || !class_name.trim() || !subject_id || !semester || !semester.trim()) {
    return res
      .status(400)
      .json({ message: "Tên lớp, Môn học và Học kỳ không được để trống." });
  }

  const maxStu =
    max_students !== undefined && max_students !== null && max_students !== ""
      ? Number(max_students)
      : null;
  if (maxStu !== null && (!Number.isInteger(maxStu) || maxStu < 1 || maxStu > 500)) {
    return res
      .status(400)
      .json({ message: "Sĩ số tối đa phải là số nguyên từ 1 đến 500." });
  }

  try {
    const [existing] = await pool.query(
      "SELECT * FROM CLASS WHERE class_id = ? AND lecturer_id = ?",
      [classId, req.user.user_id]
    );
    if (!existing.length) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy lớp học hoặc bạn không có quyền chỉnh sửa." });
    }

    if (maxStu !== null) {
      const [cnt] = await pool.query(
        "SELECT COUNT(*) AS total FROM ENROLLMENT WHERE class_id = ?",
        [classId]
      );
      if (maxStu < cnt[0].total) {
        return res.status(400).json({
          message: `Sĩ số tối đa (${maxStu}) không được nhỏ hơn số sinh viên hiện tại (${cnt[0].total}).`,
        });
      }
    }

    await pool.query(
      `UPDATE CLASS
       SET class_name = ?, subject_id = ?, semester = ?, major = ?, schedule = ?,
           max_students = ?, description = ?, is_active = ?
       WHERE class_id = ? AND lecturer_id = ?`,
      [
        class_name.trim(),
        Number(subject_id),
        semester.trim(),
        major ? major.trim() : null,
        schedule ? schedule.trim() : null,
        maxStu,
        description ? description.trim() : null,
        is_active === undefined ? existing[0].is_active : Boolean(is_active),
        classId,
        req.user.user_id,
      ]
    );

    const [rows] = await pool.query(
      `SELECT c.*, s.subject_name, s.subject_code
       FROM CLASS c
       JOIN SUBJECT s ON s.subject_id = c.subject_id
       WHERE c.class_id = ?`,
      [classId]
    );

    res.json({
      message: "Cập nhật thông tin lớp học thành công!",
      class: rows[0],
    });
  } catch (err) {
    console.error("Update class error:", err);
    res.status(500).json({ message: "Lỗi khi cập nhật thông tin lớp học." });
  }
};

// GET /api/classes/:classId (Lecturer - 3 KPI + Tab Sinh viên + Tab Đề thi & Kết quả)
exports.getClassDetail = async (req, res) => {
  const classId = parsePositiveInt(req.params.classId);
  if (!classId) {
    return res.status(400).json({ message: "Mã lớp học không hợp lệ." });
  }

  try {
    const [clsRows] = await pool.query(
      `SELECT c.*, s.subject_name, s.subject_code
       FROM CLASS c
       JOIN SUBJECT s ON s.subject_id = c.subject_id
       WHERE c.class_id = ? AND c.lecturer_id = ?`,
      [classId, req.user.user_id]
    );
    if (!clsRows.length) {
      return res
        .status(404)
        .json({ message: "Lớp học không tồn tại hoặc bạn không quản lý lớp này." });
    }

    const search = req.query.search ? req.query.search.trim() : "";
    let stuSql = `
      SELECT u.user_id, u.full_name, u.email, u.student_code, u.phone, e.join_date,
        (SELECT COUNT(*) FROM EXAM_ATTEMPT ea
          WHERE ea.user_id = u.user_id AND ea.class_id = e.class_id AND ea.status <> 'In Progress') AS completed_exams,
        (SELECT ROUND(AVG(r.total_score), 2)
          FROM EXAM_ATTEMPT ea
          JOIN RESULT r ON r.attempt_id = ea.attempt_id
          WHERE ea.user_id = u.user_id AND ea.class_id = e.class_id AND ea.status <> 'In Progress') AS avg_score
      FROM ENROLLMENT e
      JOIN USER u ON u.user_id = e.user_id
      WHERE e.class_id = ?
    `;
    const stuParams = [classId];
    if (search) {
      stuSql +=
        " AND (u.full_name LIKE ? OR u.student_code LIKE ? OR u.email LIKE ?)";
      const kw = `%${search}%`;
      stuParams.push(kw, kw, kw);
    }
    stuSql += " ORDER BY u.full_name ASC";

    const [students] = await pool.query(stuSql, stuParams);

    const [assignments] = await pool.query(
      `SELECT ea.*, e.exam_name, e.exam_code,
        (SELECT COUNT(*) FROM EXAM_DETAIL ed WHERE ed.exam_id = e.exam_id) AS question_count,
        (SELECT COUNT(*) FROM EXAM_ATTEMPT atp
          WHERE atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress') AS submitted_count,
        (SELECT ROUND(AVG(r.total_score), 2)
          FROM EXAM_ATTEMPT atp
          JOIN RESULT r ON r.attempt_id = atp.attempt_id
          WHERE atp.assignment_id = ea.assignment_id AND atp.status <> 'In Progress') AS avg_score
       FROM EXAM_ASSIGNMENT ea
       JOIN EXAM e ON e.exam_id = ea.exam_id
       WHERE ea.class_id = ? AND ea.status <> 'CANCELLED'
       ORDER BY ea.start_time DESC`,
      [classId]
    );

    const [[totalStuRow]] = await pool.query(
      "SELECT COUNT(*) AS total FROM ENROLLMENT WHERE class_id = ?",
      [classId]
    );
    const totalStudents = Number(totalStuRow.total);
    const totalExams = assignments.length;
    const totalSubmitted = assignments.reduce(
      (sum, a) => sum + Number(a.submitted_count || 0),
      0
    );
    const expectedTotal = totalStudents * totalExams;
    const completionRate =
      expectedTotal > 0
        ? Math.min(100, Math.round((totalSubmitted / expectedTotal) * 100))
        : 0;

    res.json({
      class: clsRows[0],
      kpis: {
        total_students: totalStudents,
        assigned_exams: totalExams,
        completion_rate: completionRate,
      },
      students,
      assignments,
    });
  } catch (err) {
    console.error("Get class detail error:", err);
    res.status(500).json({ message: "Không thể tải chi tiết lớp học." });
  }
};

// DELETE /api/classes/:classId/students/:studentId
// Chỉ xóa sinh viên khỏi ENROLLMENT, bảo toàn USER và RESULT của các bài đã thi
exports.removeStudent = async (req, res) => {
  const classId = parsePositiveInt(req.params.classId);
  const studentId = parsePositiveInt(req.params.studentId);
  if (!classId || !studentId) {
    return res.status(400).json({ message: "Tham số không hợp lệ." });
  }

  try {
    const [cls] = await pool.query(
      "SELECT class_id FROM CLASS WHERE class_id = ? AND lecturer_id = ?",
      [classId, req.user.user_id]
    );
    if (!cls.length) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền quản lý lớp học này." });
    }

    const [del] = await pool.query(
      "DELETE FROM ENROLLMENT WHERE class_id = ? AND user_id = ?",
      [classId, studentId]
    );
    if (del.affectedRows === 0) {
      return res
        .status(404)
        .json({ message: "Sinh viên không tồn tại trong lớp này." });
    }

    res.json({
      message:
        "Đã xóa sinh viên khỏi danh sách lớp. Tài khoản và kết quả bài thi đã nộp vẫn được bảo toàn.",
    });
  } catch (err) {
    console.error("Remove student error:", err);
    res.status(500).json({ message: "Lỗi khi xóa sinh viên khỏi lớp." });
  }
};

// POST /api/classes/join (Student - BM12)
exports.joinClass = async (req, res) => {
  const rawCode = String(req.body?.join_code || "").trim().toUpperCase();
  if (!rawCode) {
    return res.status(400).json({ message: "Vui lòng nhập mã lớp học." });
  }

  try {
    const [classes] = await pool.query(
      `SELECT c.*, s.subject_name
       FROM CLASS c
       JOIN SUBJECT s ON s.subject_id = c.subject_id
       WHERE c.join_code = ? AND c.is_active = TRUE`,
      [rawCode]
    );
    if (!classes.length) {
      return res
        .status(404)
        .json({ message: "Mã lớp không tồn tại hoặc lớp đã đóng đăng ký." });
    }
    const cls = classes[0];

    const [already] = await pool.query(
      "SELECT 1 FROM ENROLLMENT WHERE class_id = ? AND user_id = ?",
      [cls.class_id, req.user.user_id]
    );
    if (already.length) {
      return res
        .status(409)
        .json({ message: "Bạn đã tham gia lớp học này rồi." });
    }

    if (cls.max_students) {
      const [[cnt]] = await pool.query(
        "SELECT COUNT(*) AS total FROM ENROLLMENT WHERE class_id = ?",
        [cls.class_id]
      );
      if (Number(cnt.total) >= Number(cls.max_students)) {
        return res
          .status(400)
          .json({ message: "Lớp học đã đạt sĩ số tối đa." });
      }
    }

    await pool.query(
      "INSERT INTO ENROLLMENT (class_id, user_id) VALUES (?, ?)",
      [cls.class_id, req.user.user_id]
    );

    res.status(201).json({
      message: `Tham gia lớp "${cls.class_name}" thành công!`,
      class: cls,
    });
  } catch (err) {
    console.error("Join class error:", err);
    res.status(500).json({ message: "Lỗi khi tham gia lớp học." });
  }
};

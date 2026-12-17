import { api } from "./api.js";
import { store } from "./store.js";
import { esc, showToast, formatDateTime } from "./ui.js";
import { launchExamRoom, openAttemptReviewModal } from "./exam-room.js";

let studentChart = null;
let examFilterState = "ALL";
let examClassFilter = "ALL";

export async function renderStudentView(view, container, navigate) {
  if (studentChart) {
    studentChart.destroy();
    studentChart = null;
  }

  if (view === "dashboard") {
    return renderStudentDashboard(container, navigate);
  }
  if (view === "student-classes") {
    return renderStudentClasses(container, navigate);
  }
  if (view === "student-exams") {
    return renderStudentExams(container, navigate);
  }
  if (view === "student-history") {
    return renderStudentHistory(container);
  }
}

async function renderStudentDashboard(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải tổng quan sinh viên...</p></div>`;
  try {
    const [dash, asgRes] = await Promise.all([
      api.get("/statistics/dashboard"),
      api.get("/assignments"),
    ]);
    const k = dash.kpis;
    const liveExams = (asgRes.assignments || []).filter(
      (a) => a.student_state === "AVAILABLE" || a.student_state === "IN_PROGRESS"
    );

    container.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card" data-stu-kpi="classes" role="button" tabindex="0" title="Xem danh sách lớp học đã tham gia">
          <div class="kpi-icon primary"><i class="fa-solid fa-chalkboard"></i></div>
          <div class="kpi-body">
            <small>Lớp học đã tham gia</small>
            <div class="kpi-value">${k.enrolled_classes}</div>
          </div>
        </div>
        <div class="kpi-card" data-stu-kpi="live-exams" role="button" tabindex="0" title="Xem các bài thi đang mở hoặc cần làm">
          <div class="kpi-icon warning"><i class="fa-solid fa-pen-to-square"></i></div>
          <div class="kpi-body">
            <small>Bài thi cần làm / đang mở</small>
            <div class="kpi-value">${k.upcoming_exams}</div>
          </div>
        </div>
        <div class="kpi-card" data-stu-kpi="completed" role="button" tabindex="0" title="Xem lịch sử bài thi đã hoàn thành">
          <div class="kpi-icon success"><i class="fa-solid fa-circle-check"></i></div>
          <div class="kpi-body">
            <small>Bài thi đã hoàn thành</small>
            <div class="kpi-value">${k.completed_exams}</div>
          </div>
        </div>
        <div class="kpi-card" data-stu-kpi="scores" role="button" tabindex="0" title="Xem chi tiết bảng điểm lịch sử">
          <div class="kpi-icon info"><i class="fa-solid fa-chart-line"></i></div>
          <div class="kpi-body">
            <small>Điểm trung bình / Cao nhất</small>
            <div class="kpi-value">${k.avg_score} <span style="font-size:14px; color:var(--text-muted);">/ ${k.highest_score}</span></div>
          </div>
        </div>
      </div>

      <div class="charts-grid">
        <div class="card">
          <div class="card-header">
            <div class="card-title"><i class="fa-solid fa-bolt" style="color:var(--warning)"></i> Bài thi đang mở ngay lúc này</div>
            <button class="btn btn-secondary btn-sm" id="stu-go-all-exams">Xem tất cả bài thi</button>
          </div>
          ${
            liveExams.length === 0
              ? `<div class="empty-state" style="padding:28px;"><i class="fa-regular fa-calendar-check"></i><p>Hiện không có bài thi nào đang mở. Hãy kiểm tra mục Lớp học hoặc Lịch sử thi.</p></div>`
              : `<div style="display:flex; flex-direction:column; gap:12px;">
                  ${liveExams
                    .map(
                      (a) => `
                    <div style="border:1px solid var(--border); border-radius:13px; padding:14px 16px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                      <div>
                        <div style="font-weight:700; font-size:15px;">${esc(a.exam_name)}</div>
                        <div style="font-size:13px; color:var(--text-muted);">
                          ${esc(a.class_name)} • ${a.question_count} câu • ${a.duration_minutes} phút • Hạn đóng: ${formatDateTime(
                        a.end_time
                      )}
                        </div>
                      </div>
                      <button class="btn ${
                        a.student_state === "IN_PROGRESS" ? "btn-warning" : "btn-primary"
                      }" data-start-asg="${a.assignment_id}">
                        <i class="fa-solid fa-play"></i>
                        ${a.student_state === "IN_PROGRESS" ? "Tiếp tục làm bài" : "Vào làm bài ngay"}
                      </button>
                    </div>
                  `
                    )
                    .join("")}
                </div>`
          }
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title"><i class="fa-solid fa-chart-area" style="color:var(--primary)"></i> Xu hướng điểm thi</div>
          </div>
          ${
            (dash.score_trend || []).length === 0
              ? `<div class="empty-state" style="padding:28px;"><i class="fa-solid fa-chart-simple"></i><p>Chưa có dữ liệu điểm để vẽ biểu đồ.</p></div>`
              : `<div class="chart-box"><canvas id="student-trend-chart"></canvas></div>`
          }
        </div>
      </div>
    `;

    const handleStudentKpiNav = (target) => {
      if (target === "classes") {
        navigate("student-classes");
      } else if (target === "live-exams") {
        examClassFilter = "ALL";
        examFilterState = "LIVE";
        navigate("student-exams");
      } else if (target === "completed" || target === "scores") {
        navigate("student-history");
      }
    };

    document.querySelectorAll("[data-stu-kpi]").forEach((card) => {
      const target = card.getAttribute("data-stu-kpi");
      card.addEventListener("click", () => handleStudentKpiNav(target));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleStudentKpiNav(target);
        }
      });
    });

    document
      .getElementById("stu-go-all-exams")
      ?.addEventListener("click", () => {
        examClassFilter = "ALL";
        examFilterState = "ALL";
        navigate("student-exams");
      });

    document.querySelectorAll("[data-start-asg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const asgId = Number(btn.getAttribute("data-start-asg"));
        launchExamRoom(asgId, () => navigate("student-exams"));
      });
    });

    const trend = dash.score_trend || [];
    if (trend.length > 0 && window.Chart) {
      const ctx = document.getElementById("student-trend-chart");
      studentChart = new Chart(ctx, {
        type: "line",
        data: {
          labels: trend.map((t) =>
            t.exam_name.length > 18 ? `${t.exam_name.slice(0, 18)}…` : t.exam_name
          ),
          datasets: [
            {
              label: "Điểm số",
              data: trend.map((t) => t.total_score),
              borderColor: "#2b27d3",
              backgroundColor: "rgba(43, 39, 211, 0.12)",
              fill: true,
              tension: 0.3,
              pointRadius: 5,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { min: 0, max: 10 } },
          plugins: { legend: { display: false } },
        },
      });
    }
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

async function renderStudentClasses(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải danh sách lớp học...</p></div>`;
  try {
    const data = await api.get("/classes");
    const classes = data.classes || [];

    container.innerHTML = `
      <div class="card" style="margin-bottom:20px;">
        <div class="card-title" style="margin-bottom:10px;">
          <i class="fa-solid fa-key" style="color:var(--primary)"></i> Tham gia lớp học mới bằng mã lớp (BM12)
        </div>
        <form id="join-class-form" style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <input type="text" id="join-code-input" class="form-control" style="max-width:300px; text-transform:uppercase; font-weight:700; letter-spacing:1px;" placeholder="Nhập mã lớp (VD: EXM-D24CP)" required />
          <button type="submit" class="btn btn-primary">
            <i class="fa-solid fa-right-to-bracket"></i> Tham gia lớp học
          </button>
          <span style="font-size:12.5px; color:var(--text-muted);">
            Gợi ý mã lớp demo: <strong>EXM-D24CP</strong>, <strong>EXM-D24CS</strong>, <strong>EXM-D24AT</strong>, <strong>EXM-D24MM</strong>
          </span>
        </form>
      </div>

      ${
        classes.length === 0
          ? `<div class="card empty-state"><i class="fa-solid fa-school"></i><h3>Bạn chưa tham gia lớp học nào</h3><p>Nhập mã lớp do giảng viên cung cấp ở ô phía trên để tham gia ngay.</p></div>`
          : `<div class="cards-grid">
              ${classes
                .map(
                  (c) => `
                <div class="class-card">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <span class="badge badge-primary">${esc(c.semester)}</span>
                    <span class="join-code-pill">${esc(c.join_code)}</span>
                  </div>
                  <div>
                    <h3 style="font-size:16.5px; margin-bottom:4px;">${esc(c.class_name)}</h3>
                    <div style="font-size:13px; color:var(--text-muted);">
                      <i class="fa-solid fa-book"></i> ${esc(c.subject_name)}
                    </div>
                  </div>
                  <div style="font-size:13px; color:var(--text-muted); display:flex; flex-direction:column; gap:4px;">
                    <div><i class="fa-solid fa-chalkboard-user"></i> GV: <strong>${esc(c.lecturer_name)}</strong></div>
                    <div><i class="fa-regular fa-clock"></i> ${esc(c.schedule || c.schedule_text || "Chưa cập nhật lịch học")}</div>
                    <div><i class="fa-solid fa-file-pen"></i> Tổng bài thi: <strong>${c.exam_count ?? c.assignment_count ?? 0}</strong> • Đang mở: <strong style="color:var(--primary)">${c.upcoming_exam_count ?? 0}</strong></div>
                  </div>
                  <div style="margin-top:auto; padding-top:8px;">
                    <button class="btn btn-secondary btn-full" data-view-class-exams="${c.class_id}">
                      <i class="fa-solid fa-list-check"></i> Xem bài thi của lớp
                    </button>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>`
      }
    `;

    document
      .getElementById("join-class-form")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const code = document.getElementById("join-code-input").value.trim();
        try {
          const res = await api.post("/classes/join", { join_code: code });
          showToast(res.message, "success");
          renderStudentClasses(container, navigate);
        } catch (err) {
          showToast(err.message, "error");
        }
      });

    document.querySelectorAll("[data-view-class-exams]").forEach((btn) => {
      btn.addEventListener("click", () => {
        examClassFilter = btn.getAttribute("data-view-class-exams");
        examFilterState = "ALL";
        navigate("student-exams");
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

async function renderStudentExams(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải danh sách bài thi...</p></div>`;
  try {
    const [asgRes, clsRes] = await Promise.all([
      api.get(`/assignments?class_id=${examClassFilter}`),
      api.get("/classes"),
    ]);
    const allAsg = asgRes.assignments || [];
    const classes = clsRes.classes || [];

    const filtered = allAsg.filter((a) => {
      if (examFilterState === "ALL") return true;
      if (examFilterState === "LIVE")
        return a.student_state === "AVAILABLE" || a.student_state === "IN_PROGRESS";
      return a.student_state === examFilterState;
    });

    const stateBadge = (st) => {
      if (st === "AVAILABLE")
        return `<span class="badge badge-success"><i class="fa-solid fa-door-open"></i> Đang mở</span>`;
      if (st === "IN_PROGRESS")
        return `<span class="badge badge-warning"><i class="fa-solid fa-hourglass-half"></i> Đang làm dở</span>`;
      if (st === "UPCOMING")
        return `<span class="badge badge-info"><i class="fa-regular fa-clock"></i> Sắp diễn ra</span>`;
      if (st === "COMPLETED")
        return `<span class="badge badge-primary"><i class="fa-solid fa-check-double"></i> Đã hoàn thành</span>`;
      return `<span class="badge badge-muted"><i class="fa-solid fa-lock"></i> Đã hết hạn</span>`;
    };

    container.innerHTML = `
      <div class="toolbar">
        <div class="filter-group">
          <select class="form-control" id="stu-exam-class-filter">
            <option value="ALL">Tất cả lớp đã tham gia</option>
            ${classes
              .map(
                (c) =>
                  `<option value="${c.class_id}" ${
                    String(examClassFilter) === String(c.class_id) ? "selected" : ""
                  }>${esc(c.class_name)}</option>`
              )
              .join("")}
          </select>
          <select class="form-control" id="stu-exam-state-filter">
            <option value="ALL" ${examFilterState === "ALL" ? "selected" : ""}>Tất cả trạng thái</option>
            <option value="LIVE" ${examFilterState === "LIVE" ? "selected" : ""}>Đang mở / Đang làm dở</option>
            <option value="UPCOMING" ${examFilterState === "UPCOMING" ? "selected" : ""}>Sắp diễn ra</option>
            <option value="COMPLETED" ${examFilterState === "COMPLETED" ? "selected" : ""}>Đã hoàn thành</option>
            <option value="EXPIRED" ${examFilterState === "EXPIRED" ? "selected" : ""}>Đã hết hạn</option>
          </select>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="card empty-state"><i class="fa-regular fa-folder-open"></i><h3>Không tìm thấy bài thi phù hợp</h3><p>Thay đổi bộ lọc lớp hoặc trạng thái để xem thêm.</p></div>`
          : `<div class="cards-grid">
              ${filtered
                .map(
                  (a) => `
                <div class="class-card">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    ${stateBadge(a.student_state)}
                    <span class="badge badge-muted">${a.question_count} câu • ${a.duration_minutes} phút</span>
                  </div>
                  <div>
                    <h3 style="font-size:16px; margin-bottom:4px;">${esc(a.exam_name)}</h3>
                    <div style="font-size:13px; color:var(--text-muted);">${esc(a.class_name)} • ${esc(
                    a.subject_name
                  )}</div>
                  </div>
                  <div style="font-size:12.5px; color:var(--text-muted); display:flex; flex-direction:column; gap:3px;">
                    <div><i class="fa-regular fa-calendar"></i> Mở: ${formatDateTime(a.start_time)}</div>
                    <div><i class="fa-regular fa-calendar-xmark"></i> Đóng: ${formatDateTime(a.end_time)}</div>
                    <div>
                      ${
                        a.shuffle_questions
                          ? `<span class="badge badge-info" style="margin-top:4px;">Trộn câu hỏi</span>`
                          : ""
                      }
                    </div>
                  </div>

                  <div style="margin-top:auto; padding-top:10px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    ${
                      a.student_state === "AVAILABLE" || a.student_state === "IN_PROGRESS"
                        ? `<button class="btn ${
                            a.student_state === "IN_PROGRESS" ? "btn-warning" : "btn-primary"
                          } btn-full" data-launch-exam="${a.assignment_id}">
                            <i class="fa-solid fa-play"></i> ${
                              a.student_state === "IN_PROGRESS"
                                ? "Tiếp tục làm bài"
                                : "Bắt đầu làm bài"
                            }
                          </button>`
                        : a.student_state === "COMPLETED"
                        ? `<div>
                            <small style="color:var(--text-muted); display:block;">Điểm đạt được</small>
                            <strong style="font-size:17px; color:var(--primary);">${
                              a.show_result_immediately && a.total_score !== null
                                ? `${Number(a.total_score).toFixed(2)} / 10`
                                : "Đang ẩn điểm"
                            }</strong>
                          </div>
                          ${
                            a.show_result_immediately
                              ? `<button class="btn btn-secondary btn-sm" data-review-attempt="${a.attempt_id}">
                                  <i class="fa-solid fa-eye"></i> Xem bài làm
                                </button>`
                              : `<span class="badge badge-muted">Chờ công bố</span>`
                          }`
                        : `<button class="btn btn-secondary btn-full" disabled>
                            ${
                              a.student_state === "UPCOMING"
                                ? "Chưa tới giờ mở đề"
                                : "Đã hết hạn làm bài"
                            }
                          </button>`
                    }
                  </div>
                </div>
              `
                )
                .join("")}
            </div>`
      }
    `;

    document
      .getElementById("stu-exam-class-filter")
      ?.addEventListener("change", (e) => {
        examClassFilter = e.target.value;
        renderStudentExams(container, navigate);
      });
    document
      .getElementById("stu-exam-state-filter")
      ?.addEventListener("change", (e) => {
        examFilterState = e.target.value;
        renderStudentExams(container, navigate);
      });

    document.querySelectorAll("[data-launch-exam]").forEach((btn) => {
      btn.addEventListener("click", () => {
        launchExamRoom(Number(btn.getAttribute("data-launch-exam")), () =>
          navigate("student-exams")
        );
      });
    });

    document.querySelectorAll("[data-review-attempt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openAttemptReviewModal(Number(btn.getAttribute("data-review-attempt")));
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

async function renderStudentHistory(container) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải lịch sử bài thi...</p></div>`;
  try {
    const data = await api.get("/attempts/my-history");
    const history = data.history || [];

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title"><i class="fa-solid fa-clock-rotate-left" style="color:var(--primary)"></i> Lịch sử & Kết quả làm bài thi (BM13)</div>
          <span class="badge badge-primary">${history.length} lượt thi đã hoàn thành</span>
        </div>

        ${
          history.length === 0
            ? `<div class="empty-state"><i class="fa-regular fa-clipboard"></i><h3>Chưa có lịch sử làm bài</h3><p>Sau khi hoàn thành bài thi, điểm số và đáp án chi tiết sẽ hiển thị tại đây.</p></div>`
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Đề thi & Môn học</th>
                      <th>Lớp học</th>
                      <th>Thời điểm nộp</th>
                      <th>Thời gian làm</th>
                      <th>Trạng thái</th>
                      <th>Số câu đúng</th>
                      <th>Điểm (10)</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${history
                      .map((h) => {
                        const mins = h.duration_used_seconds
                          ? `${Math.floor(h.duration_used_seconds / 60)}p ${
                              h.duration_used_seconds % 60
                            }s`
                          : "—";
                        return `
                          <tr>
                            <td>
                              <strong>${esc(h.exam_name)}</strong>
                              <div style="font-size:12px; color:var(--text-muted);">${esc(
                                h.subject_name
                              )}</div>
                            </td>
                            <td>${esc(h.class_name)}</td>
                            <td>${formatDateTime(h.end_time)}</td>
                            <td>${mins}</td>
                            <td>
                              ${
                                h.status === "Overdue"
                                  ? `<span class="badge badge-warning">Quá hạn (Tự nộp)</span>`
                                  : `<span class="badge badge-success">Đã nộp</span>`
                              }
                            </td>
                            <td>${
                              h.show_result_immediately
                                ? `<strong>${h.correct_count}</strong> / ${h.total_questions}`
                                : `<span class="badge badge-muted">Đang ẩn</span>`
                            }</td>
                            <td>
                              ${
                                h.show_result_immediately && h.total_score !== null
                                  ? `<strong style="font-size:15px; color:${
                                      Number(h.total_score) >= 5
                                        ? "var(--success)"
                                        : "var(--danger)"
                                    }">${Number(h.total_score).toFixed(2)}</strong>`
                                  : `<span class="badge badge-muted">Chờ công bố</span>`
                              }
                            </td>
                            <td>
                              ${
                                h.show_result_immediately
                                  ? `<button class="btn btn-secondary btn-sm" data-hist-review="${h.attempt_id}">
                                      <i class="fa-solid fa-eye"></i> Chi tiết
                                    </button>`
                                  : `<span style="font-size:12px; color:var(--text-muted);">GV đang khóa</span>`
                              }
                            </td>
                          </tr>
                        `;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    document.querySelectorAll("[data-hist-review]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openAttemptReviewModal(Number(btn.getAttribute("data-hist-review")));
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

import { api } from "./api.js";
import {
  esc,
  showToast,
  openModal,
  closeModal,
  confirmDialog,
  diffBadge,
  formatDateTime,
} from "./ui.js";

const LETTERS = ["A", "B", "C", "D", "E", "F"];
let roomTimer = null;
let keyHandler = null;

function parseUtcDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
    return new Date(str.replace(" ", "T") + "Z");
  }
  return new Date(str);
}

export function cleanupRoomListeners() {
  if (roomTimer) {
    clearInterval(roomTimer);
    roomTimer = null;
  }
  if (keyHandler) {
    window.removeEventListener("keydown", keyHandler);
    keyHandler = null;
  }
}

function formatTimer(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// Modal Xem chi tiết bài làm (dùng chung cho cả Sinh viên & Giảng viên)
export async function openAttemptReviewModal(attemptId) {
  openModal({
    title: "Đang tải chi tiết bài làm...",
    size: "lg",
    bodyHtml: `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang nạp dữ liệu đáp án...</p></div>`,
  });

  try {
    const data = await api.get(`/attempts/${attemptId}/review`);
    const a = data.attempt;
    const questions = data.questions || [];

    const bodyHtml = `
      <div class="kpi-grid" style="margin-bottom:16px;">
        <div class="kpi-card">
          <div class="kpi-icon primary"><i class="fa-solid fa-award"></i></div>
          <div class="kpi-body">
            <small>Điểm số</small>
            <div class="kpi-value" style="color:${
              Number(a.total_score) >= 5 ? "var(--success)" : "var(--danger)"
            }">${Number(a.total_score).toFixed(2)} / 10</div>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon success"><i class="fa-solid fa-check"></i></div>
          <div class="kpi-body">
            <small>Đúng / Sai / Bỏ trống</small>
            <div class="kpi-value" style="font-size:18px;">
              <span style="color:var(--success)">${a.correct_count}</span> /
              <span style="color:var(--danger)">${a.incorrect_count}</span> /
              <span style="color:var(--text-muted)">${a.unanswered_count}</span>
            </div>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon info"><i class="fa-solid fa-user-graduate"></i></div>
          <div class="kpi-body">
            <small>Thí sinh & Trạng thái</small>
            <div style="font-weight:700; font-size:14px;">${esc(a.student_name)} (${esc(
              a.student_code || "—",
            )})</div>
            <small>${a.status === "Overdue" ? "Quá hạn (Tự động nộp)" : "Đã nộp đúng hạn"}</small>
          </div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:14px;">
        ${questions
          .map(
            (q) => `
          <div class="card" style="padding:16px; border-left:4px solid ${
            q.is_correct ? "var(--success)" : "var(--danger)"
          };">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong>Câu ${q.display_index}</strong>
                ${diffBadge(q.difficulty_level)}
                <span class="badge badge-muted">${esc(q.chapter_name)}</span>
                ${
                  q.question_type === "multiple"
                    ? `<span class="badge badge-info">Nhiều đáp án</span>`
                    : ""
                }
                ${
                  q.is_flagged
                    ? `<span class="badge badge-warning"><i class="fa-solid fa-flag"></i> Đã gắn cờ</span>`
                    : ""
                }
              </div>
              ${
                q.is_correct
                  ? `<span class="badge badge-success"><i class="fa-solid fa-circle-check"></i> Chính xác</span>`
                  : q.is_unanswered
                    ? `<span class="badge badge-muted"><i class="fa-solid fa-minus-circle"></i> Chưa trả lời</span>`
                    : `<span class="badge badge-danger"><i class="fa-solid fa-circle-xmark"></i> Chưa chính xác</span>`
              }
            </div>
            <p style="font-weight:600; margin-bottom:10px;">${esc(q.content)}</p>
            <div>
              ${q.answers
                .map((ans, idx) => {
                  let cls = "";
                  if (ans.is_correct) cls = "review-correct";
                  else if (ans.is_selected && !ans.is_correct)
                    cls = "review-wrong";
                  return `
                    <div class="option-card ${cls}" style="cursor:default; padding:10px 13px;">
                      <div class="option-key">${LETTERS[idx] || idx + 1}</div>
                      <div style="flex:1;">${esc(ans.content)}</div>
                      <div style="display:flex; gap:6px; align-items:center;">
                        ${
                          ans.is_selected
                            ? `<span class="badge badge-primary">Bạn chọn</span>`
                            : ""
                        }
                        ${
                          ans.is_correct
                            ? `<span class="badge badge-success"><i class="fa-solid fa-check"></i> Đáp án đúng</span>`
                            : ""
                        }
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
            ${
              q.explanation
                ? `<div class="explanation-box">
                    <strong><i class="fa-solid fa-lightbulb" style="color:var(--info)"></i> Giải thích:</strong>
                    ${esc(q.explanation)}
                  </div>`
                : ""
            }
          </div>
        `,
          )
          .join("")}
      </div>
    `;

    openModal({
      title: `Chi tiết bài làm – ${esc(a.exam_name)} (${esc(a.class_name)})`,
      size: "lg",
      bodyHtml,
      footerHtml: `<button class="btn btn-primary" id="rev-close-btn">Đóng</button>`,
    });
    document
      .getElementById("rev-close-btn")
      ?.addEventListener("click", closeModal);
  } catch (err) {
    closeModal();
    showToast(err.message, "error");
  }
}

// Khởi chạy phòng thi toàn màn hình (BM12 -> Phòng thi -> BM13)
export async function launchExamRoom(assignmentId, onExit) {
  cleanupRoomListeners();
  const app = document.getElementById("app");
  app.innerHTML = `
    <div class="exam-room-shell" style="align-items:center; justify-content:center;">
      <div class="card" style="text-align:center; padding:36px;">
        <i class="fa-solid fa-spinner fa-spin" style="font-size:32px; color:var(--primary); margin-bottom:12px;"></i>
        <h3>Đang chuẩn bị phòng thi...</h3>
        <p style="color:var(--text-muted); font-size:14px;">Hệ thống đang đồng bộ đề thi và bộ đếm thời gian máy chủ.</p>
      </div>
    </div>
  `;

  let payload;
  try {
    payload = await api.post("/attempts/start", {
      assignment_id: assignmentId,
    });
  } catch (err) {
    showToast(err.message, "error");
    onExit();
    return;
  }

  if (payload.already_completed) {
    renderSubmittedResultScreen(payload, onExit);
    return;
  }

  const serverTimeDate = parseUtcDate(payload.attempt.server_time);
  const clockOffsetMs = serverTimeDate
    ? serverTimeDate.getTime() - Date.now()
    : 0;
  const deadlineDate = parseUtcDate(payload.attempt.deadline);
  const deadlineMs = deadlineDate
    ? deadlineDate.getTime()
    : Date.now() +
      clockOffsetMs +
      Number(payload.attempt.remaining_seconds || 0) * 1000;

  const initialRemaining = Math.max(
    0,
    Math.ceil((deadlineMs - (Date.now() + clockOffsetMs)) / 1000),
  );

  const state = {
    attempt: payload.attempt,
    questions: payload.questions,
    savedAnswers: { ...(payload.saved_answers || {}) },
    flaggedSet: new Set(payload.flagged_question_ids || []),
    currentIdx: 0,
    remainingSeconds: initialRemaining,
    lastSavedText: "Đã đồng bộ với máy chủ",
    submitting: false,
  };

  function countAnswered() {
    return state.questions.filter(
      (q) => (state.savedAnswers[q.question_id] || []).length > 0,
    ).length;
  }

  async function doSubmit(autoSubmit = false) {
    if (state.submitting) return;
    if (!autoSubmit) {
      const answered = countAnswered();
      const total = state.questions.length;
      const unanswered = total - answered;
      const flagged = state.flaggedSet.size;
      const warnParts = [];
      if (unanswered > 0)
        warnParts.push(`còn <strong>${unanswered} câu chưa trả lời</strong>`);
      if (flagged > 0)
        warnParts.push(
          `có <strong>${flagged} câu đang gắn cờ xem lại</strong>`,
        );

      const ok = await confirmDialog({
        title: "Xác nhận nộp bài thi",
        message:
          warnParts.length > 0
            ? `Bạn đã làm <strong>${answered}/${total}</strong> câu, hiện ${warnParts.join(
                " và ",
              )}. Bạn có chắc chắn muốn nộp bài ngay bây giờ không?`
            : `Bạn đã hoàn thành đủ <strong>${total}/${total}</strong> câu hỏi. Xác nhận nộp bài và chấm điểm?`,
        confirmText: "Nộp bài ngay",
        confirmClass: "btn-primary",
      });
      if (!ok) return;
    }

    state.submitting = true;
    cleanupRoomListeners();
    try {
      const res = await api.post(
        `/attempts/${state.attempt.attempt_id}/submit`,
        {
          auto_submit: autoSubmit,
        },
      );
      showToast(res.message, autoSubmit ? "warning" : "success");
      renderSubmittedResultScreen(res, onExit);
    } catch (err) {
      state.submitting = false;
      showToast(err.message, "error");
      attachKeyListener();
      startCountdown();
    }
  }

  async function selectAnswer(question, answerId) {
    if (state.submitting) return;
    const prev = state.savedAnswers[question.question_id] || [];
    let next;
    if (question.question_type === "multiple") {
      next = prev.includes(answerId)
        ? prev.filter((id) => id !== answerId)
        : [...prev, answerId];
    } else {
      next = [answerId];
    }
    state.savedAnswers[question.question_id] = next;
    renderRoom();

    try {
      const res = await api.put(
        `/attempts/${state.attempt.attempt_id}/answer`,
        {
          question_id: question.question_id,
          selected_answer_ids: next,
        },
      );
      const t = parseUtcDate(res.saved_at).toLocaleTimeString("vi-VN");
      state.lastSavedText = `Đã tự động lưu lúc ${t}`;
      const el = document.getElementById("room-save-status");
      if (el)
        el.innerHTML = `<i class="fa-solid fa-circle-check" style="color:var(--success)"></i> ${esc(state.lastSavedText)}`;
    } catch (err) {
      if (err.data?.expired) {
        state.submitting = true;
        cleanupRoomListeners();
        showToast(err.message, "warning");
        const showRes =
          err.data.show_result_immediately !== undefined
            ? Boolean(err.data.show_result_immediately)
            : Boolean(state.attempt.show_result_immediately);
        renderSubmittedResultScreen(
          {
            attempt: err.data.attempt || { ...state.attempt, status: "Overdue" },
            show_result_immediately: showRes,
            result: showRes ? err.data.result || null : null,
          },
          onExit,
        );
      } else {
        showToast(err.message, "error");
      }
    }
  }

  async function toggleFlag(question) {
    if (state.submitting) return;
    const qId = question.question_id;
    const wasFlagged = state.flaggedSet.has(qId);
    const nextVal = !wasFlagged;
    if (nextVal) state.flaggedSet.add(qId);
    else state.flaggedSet.delete(qId);
    renderRoom();

    try {
      await api.put(`/attempts/${state.attempt.attempt_id}/flag`, {
        question_id: qId,
        is_flagged: nextVal,
      });
    } catch (err) {
      if (wasFlagged) state.flaggedSet.add(qId);
      else state.flaggedSet.delete(qId);
      renderRoom();
      if (err.data?.expired) {
        state.submitting = true;
        cleanupRoomListeners();
        showToast(err.message, "warning");
        const showRes =
          err.data.show_result_immediately !== undefined
            ? Boolean(err.data.show_result_immediately)
            : Boolean(state.attempt.show_result_immediately);
        renderSubmittedResultScreen(
          {
            attempt: err.data.attempt || { ...state.attempt, status: "Overdue" },
            show_result_immediately: showRes,
            result: showRes ? err.data.result || null : null,
          },
          onExit,
        );
      } else {
        showToast(err.message, "error");
      }
    }
  }

  function renderRoom() {
    const q = state.questions[state.currentIdx];
    const selected = state.savedAnswers[q.question_id] || [];
    const isFlagged = state.flaggedSet.has(q.question_id);
    const answered = countAnswered();
    const total = state.questions.length;
    const pct = total > 0 ? Math.round((answered / total) * 100) : 0;

    const timerClass =
      state.remainingSeconds <= 60
        ? "danger"
        : state.remainingSeconds <= 300
          ? "warning"
          : "";

    app.innerHTML = `
      <div class="exam-room-shell">
        <header class="exam-topbar">
          <div>
            <div style="font-weight:800; font-size:16px;">${esc(state.attempt.exam_name)}</div>
            <div style="font-size:12.5px; color:var(--text-muted);">
              ${esc(state.attempt.class_name)} • ${esc(state.attempt.subject_name)}
              ${
                state.attempt.shuffle_questions
                  ? `<span class="badge badge-info" style="margin-left:6px;"><i class="fa-solid fa-shuffle"></i> Đã trộn câu hỏi</span>`
                  : ""
              }
            </div>
          </div>

          <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
            <span id="room-save-status" style="font-size:12.5px; color:var(--text-muted);">
              <i class="fa-solid fa-circle-check" style="color:var(--success)"></i> ${esc(
                state.lastSavedText,
              )}
            </span>
            <div class="timer-pill ${timerClass}" id="room-timer">
              <i class="fa-regular fa-clock"></i>
              <span id="room-timer-text">${formatTimer(state.remainingSeconds)}</span>
            </div>
            <button class="btn btn-primary" id="top-submit-btn">
              <i class="fa-solid fa-paper-plane"></i> Nộp bài
            </button>
          </div>
        </header>

        <div class="exam-layout">
          <main class="card">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px; flex-wrap:wrap;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span class="badge badge-primary" style="font-size:13px;">Câu ${
                  state.currentIdx + 1
                } / ${total}</span>
                ${diffBadge(q.difficulty_level)}
                <span class="badge badge-muted">${esc(q.chapter_name)}</span>
                ${
                  q.question_type === "multiple"
                    ? `<span class="badge badge-info"><i class="fa-solid fa-list-check"></i> Chọn nhiều đáp án đúng</span>`
                    : `<span class="badge badge-muted">Chọn 1 đáp án đúng</span>`
                }
              </div>

              <button class="btn btn-sm ${
                isFlagged ? "btn-warning" : "btn-secondary"
              }" id="flag-q-btn">
                <i class="fa-${isFlagged ? "solid" : "regular"} fa-flag"></i>
                ${isFlagged ? "Đã gắn cờ xem lại" : "Xem lại câu hỏi"}
              </button>
            </div>

            <div style="font-size:16.5px; font-weight:600; margin-bottom:20px; line-height:1.6;">
              ${esc(q.content)}
            </div>

            <div>
              ${q.answers
                .map((ans, idx) => {
                  const isSel = selected.includes(ans.answer_id);
                  return `
                    <div class="option-card ${isSel ? "selected" : ""}" data-answer-id="${
                      ans.answer_id
                    }">
                      <div class="option-key">${LETTERS[idx] || idx + 1}</div>
                      <div style="flex:1; font-size:14.5px;">${esc(ans.content)}</div>
                      <div style="color:${
                        isSel ? "var(--primary)" : "#cbd5e1"
                      }; font-size:17px;">
                        <i class="fa-${isSel ? "solid" : "regular"} ${
                          q.question_type === "multiple"
                            ? "fa-square-check"
                            : "fa-circle-check"
                        }"></i>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:22px; padding-top:16px; border-top:1px solid var(--border);">
              <button class="btn btn-secondary" id="prev-q-btn" ${
                state.currentIdx === 0 ? "disabled" : ""
              }>
                <i class="fa-solid fa-chevron-left"></i> Câu trước
              </button>
              <span style="font-size:12px; color:var(--text-muted);">
                Phím tắt: <strong>A–D</strong> chọn đáp án • <strong>← / →</strong> chuyển câu • <strong>F</strong> gắn cờ
              </span>
              <button class="btn btn-primary" id="next-q-btn" ${
                state.currentIdx === total - 1 ? "disabled" : ""
              }>
                Câu tiếp <i class="fa-solid fa-chevron-right"></i>
              </button>
            </div>
          </main>

          <aside class="card" style="position:sticky; top:90px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <strong>Danh sách câu hỏi</strong>
              <span class="badge badge-primary">${answered}/${total} (${pct}%)</span>
            </div>
            <div class="progress-track" style="margin-bottom:12px;">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>

            <div class="q-nav-grid">
              ${state.questions
                .map((item, idx) => {
                  const isAns =
                    (state.savedAnswers[item.question_id] || []).length > 0;
                  const isFlg = state.flaggedSet.has(item.question_id);
                  const cls = [
                    "q-nav-btn",
                    isAns ? "answered" : "",
                    idx === state.currentIdx ? "current" : "",
                    isFlg ? "flagged" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return `<button class="${cls}" data-jump-idx="${idx}">${
                    idx + 1
                  }</button>`;
                })
                .join("")}
            </div>

            <div style="font-size:12px; color:var(--text-muted); display:grid; grid-template-columns:1fr 1fr; gap:6px; margin:12px 0 16px;">
              <div><span style="display:inline-block; width:10px; height:10px; border-radius:3px; background:var(--primary-soft); border:1px solid #9da6ff;"></span> Đã trả lời (${answered})</div>
              <div><span style="display:inline-block; width:10px; height:10px; border-radius:3px; background:#fff; border:1px solid var(--border);"></span> Chưa làm (${
                total - answered
              })</div>
              <div><span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:var(--warning);"></span> Gắn cờ (${
                state.flaggedSet.size
              })</div>
              <div><span style="display:inline-block; width:10px; height:10px; border-radius:3px; background:var(--primary);"></span> Đang xem</div>
            </div>

            <button class="btn btn-primary btn-full" id="side-submit-btn">
              <i class="fa-solid fa-paper-plane"></i> Nộp bài thi
            </button>
            <button class="btn btn-ghost btn-full btn-sm" id="pause-exit-btn" style="margin-top:8px;">
              <i class="fa-solid fa-arrow-left"></i> Tạm thoát (đồng hồ vẫn chạy)
            </button>
          </aside>
        </div>
      </div>
    `;

    document.querySelectorAll("[data-answer-id]").forEach((el) => {
      el.addEventListener("click", () => {
        selectAnswer(q, Number(el.getAttribute("data-answer-id")));
      });
    });

    document.getElementById("flag-q-btn")?.addEventListener("click", () => {
      toggleFlag(q);
    });

    document.getElementById("prev-q-btn")?.addEventListener("click", () => {
      if (state.currentIdx > 0) {
        state.currentIdx--;
        renderRoom();
      }
    });

    document.getElementById("next-q-btn")?.addEventListener("click", () => {
      if (state.currentIdx < state.questions.length - 1) {
        state.currentIdx++;
        renderRoom();
      }
    });

    document.querySelectorAll("[data-jump-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.currentIdx = Number(btn.getAttribute("data-jump-idx"));
        renderRoom();
      });
    });

    document
      .getElementById("top-submit-btn")
      ?.addEventListener("click", () => doSubmit(false));
    document
      .getElementById("side-submit-btn")
      ?.addEventListener("click", () => doSubmit(false));
    document.getElementById("pause-exit-btn")?.addEventListener("click", () => {
      cleanupRoomListeners();
      onExit();
    });
  }

  function startCountdown() {
    if (roomTimer) clearInterval(roomTimer);
    roomTimer = setInterval(() => {
      state.remainingSeconds = Math.max(
        0,
        Math.ceil((deadlineMs - (Date.now() + clockOffsetMs)) / 1000),
      );
      const txt = document.getElementById("room-timer-text");
      const pill = document.getElementById("room-timer");
      if (txt) txt.textContent = formatTimer(state.remainingSeconds);
      if (pill) {
        pill.className = `timer-pill ${
          state.remainingSeconds <= 60
            ? "danger"
            : state.remainingSeconds <= 300
              ? "warning"
              : ""
        }`;
      }
      if (state.remainingSeconds <= 0) {
        clearInterval(roomTimer);
        roomTimer = null;
        doSubmit(true);
      }
    }, 1000);
  }

  const onKeyDown = (e) => {
    if (state.submitting) return;
    if (document.getElementById("active-modal-backdrop")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowLeft" && state.currentIdx > 0) {
      state.currentIdx--;
      renderRoom();
    } else if (
      e.key === "ArrowRight" &&
      state.currentIdx < state.questions.length - 1
    ) {
      state.currentIdx++;
      renderRoom();
    } else if (e.key.toLowerCase() === "f") {
      toggleFlag(state.questions[state.currentIdx]);
    } else {
      const idx = LETTERS.indexOf(e.key.toUpperCase());
      const curQ = state.questions[state.currentIdx];
      if (idx >= 0 && curQ && curQ.answers[idx]) {
        selectAnswer(curQ, curQ.answers[idx].answer_id);
      }
    }
  };

  function attachKeyListener() {
    if (keyHandler) window.removeEventListener("keydown", keyHandler);
    keyHandler = onKeyDown;
    window.addEventListener("keydown", keyHandler);
  }

  attachKeyListener();
  renderRoom();
  startCountdown();
}

function renderSubmittedResultScreen(payload, onExit) {
  const app = document.getElementById("app");
  const show = Boolean(payload.show_result_immediately);
  const res = payload.result;
  const attempt = payload.attempt;

  app.innerHTML = `
    <div class="auth-wrapper">
      <div class="auth-card" style="max-width:560px; text-align:center;">
        <div style="width:68px; height:68px; border-radius:20px; background:var(--success-bg); color:var(--success); display:inline-flex; align-items:center; justify-content:center; font-size:30px; margin-bottom:14px;">
          <i class="fa-solid fa-circle-check"></i>
        </div>
        <h2 style="margin-bottom:6px;">Đã ghi nhận bài làm của bạn!</h2>
        <p style="color:var(--text-muted); font-size:14px; margin-bottom:22px;">
          ${
            attempt?.status === "Overdue"
              ? "Bài thi được hệ thống tự động thu bài khi hết giờ."
              : "Cảm ơn bạn đã hoàn thành bài thi trên hệ thống Examly."
          }
        </p>

        ${
          show && res
            ? `
          <div style="background:var(--bg); border-radius:16px; padding:22px; margin-bottom:20px; border:1px solid var(--border);">
            <div style="font-size:13px; color:var(--text-muted); margin-bottom:4px;">ĐIỂM SỐ CỦA BẠN</div>
            <div style="font-size:46px; font-weight:800; color:${
              Number(res.total_score) >= 5 ? "var(--success)" : "var(--danger)"
            }; line-height:1.1;">
              ${Number(res.total_score).toFixed(2)} <span style="font-size:20px; color:var(--text-muted);">/ 10</span>
            </div>
            <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin-top:16px;">
              <div style="background:#fff; padding:10px; border-radius:10px;">
                <strong style="color:var(--success); font-size:18px;">${res.correct_count}</strong>
                <div style="font-size:12px; color:var(--text-muted);">Câu đúng</div>
              </div>
              <div style="background:#fff; padding:10px; border-radius:10px;">
                <strong style="color:var(--danger); font-size:18px;">${res.incorrect_count}</strong>
                <div style="font-size:12px; color:var(--text-muted);">Câu sai</div>
              </div>
              <div style="background:#fff; padding:10px; border-radius:10px;">
                <strong style="color:var(--text-muted); font-size:18px;">${res.unanswered_count}</strong>
                <div style="font-size:12px; color:var(--text-muted);">Bỏ trống</div>
              </div>
            </div>
          </div>
          <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
            <button class="btn btn-primary" id="res-review-btn">
              <i class="fa-solid fa-magnifying-glass"></i> Xem chi tiết đáp án & giải thích
            </button>
            <button class="btn btn-secondary" id="res-back-btn">
              <i class="fa-solid fa-house"></i> Về trang chính
            </button>
          </div>
        `
            : `
          <div class="alert-box alert-info" style="text-align:left; margin-bottom:20px;">
            <i class="fa-solid fa-lock"></i>
            <div>
              <strong>Giảng viên đang ẩn điểm & đáp án ngay sau khi nộp.</strong><br/>
              Kết quả của bạn đã được lưu an toàn và sẽ hiển thị khi giảng viên công bố điểm.
            </div>
          </div>
          <button class="btn btn-primary btn-full" id="res-back-btn">
            <i class="fa-solid fa-house"></i> Quay lại trang sinh viên
          </button>
        `
        }
      </div>
    </div>
  `;

  document.getElementById("res-review-btn")?.addEventListener("click", () => {
    openAttemptReviewModal(attempt.attempt_id);
  });
  document.getElementById("res-back-btn")?.addEventListener("click", onExit);
}

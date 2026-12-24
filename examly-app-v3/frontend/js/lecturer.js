import { api } from "./api.js";
import { store } from "./store.js";
import {
  esc,
  showToast,
  openModal,
  closeModal,
  confirmDialog,
  formatDateTime,
  toLocalDateTimeInput,
  diffBadge,
  copyText,
} from "./ui.js";
import { openAttemptReviewModal } from "./exam-room.js";

let activeCharts = [];
const qFilter = {
  subject_id: "ALL",
  chapter_id: "ALL",
  difficulty: "ALL",
  search: "",
};
const clsFilter = { semester: "ALL", subject_id: "ALL", search: "" };
const subjFilter = { subject_id: "ALL", onlyWithQuestions: false };
let statsState = {
  assignmentId: null,
  chartMode: "distribution", // distribution | passfail
  activeTab: "scoreboard", // scoreboard | questions
  scoreFilter: "ALL",
  scoreSearch: "",
};

function destroyCharts() {
  activeCharts.forEach((c) => {
    try {
      c.destroy();
    } catch {}
  });
  activeCharts = [];
}

async function ensureSubjects(force = false) {
  if (!force && store.subjects.length > 0) return store.subjects;
  const data = await api.get("/subjects");
  store.subjects = data.subjects || [];
  return store.subjects;
}

// ============================================================================
// COMPONENT TÌM KIẾM & CHỌN MÔN HỌC DÙNG CHUNG (TÊN MÔN + MÃ MÔN)
// ============================================================================
let activeSubjectPickerCleanup = null;

function destroySubjectPickers() {
  if (typeof activeSubjectPickerCleanup === "function") {
    activeSubjectPickerCleanup(true);
    activeSubjectPickerCleanup = null;
  }
}

function normalizeSearchText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

function formatSubjectPickerLabel(subj) {
  if (!subj) return "";
  return subj.subject_code
    ? `${subj.subject_code} – ${subj.subject_name}`
    : subj.subject_name;
}

function ensureSubjectPickerStyles() {
  if (document.getElementById("sp-subject-picker-styles")) return;
  const style = document.createElement("style");
  style.id = "sp-subject-picker-styles";
  style.textContent = `
    .sp-wrap {
      position: relative;
      display: flex;
      align-items: center;
      min-width: 240px;
      max-width: 100%;
      box-sizing: border-box;
    }
    .sp-wrap.sp-full {
      width: 100%;
      min-width: 0;
    }
    .sp-input {
      width: 100%;
      padding-right: 54px !important;
      text-overflow: ellipsis;
      cursor: text;
      box-sizing: border-box;
    }
    .sp-input.sp-no-clear {
      padding-right: 32px !important;
    }
    .sp-actions {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      align-items: center;
      gap: 4px;
      pointer-events: none;
    }
    .sp-clear {
      pointer-events: auto;
      border: 0;
      background: transparent;
      color: var(--text-muted);
      width: 22px;
      height: 22px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 12px;
      padding: 0;
    }
    .sp-clear:hover {
      background: var(--bg);
      color: var(--danger);
    }
    .sp-chevron {
      color: var(--text-muted);
      font-size: 12px;
      width: 18px;
      text-align: center;
      transition: transform 0.15s ease, color 0.15s ease;
    }
    .sp-wrap.open .sp-chevron {
      transform: rotate(180deg);
      color: var(--primary);
    }
    .sp-dropdown {
      position: fixed;
      z-index: 10050;
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
      max-height: 280px;
      overflow-y: auto;
      padding: 6px;
      box-sizing: border-box;
    }
    .sp-option {
      width: 100%;
      border: 0;
      background: transparent;
      text-align: left;
      padding: 8px 10px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      color: var(--text);
      font-size: 13.5px;
      line-height: 1.35;
      font-family: inherit;
      box-sizing: border-box;
    }
    .sp-option.is-active {
      background: #eef2ff;
      color: var(--primary);
    }
    .sp-option.is-selected {
      font-weight: 600;
      background: #f5f7ff;
    }
    .sp-option.is-selected.is-active {
      background: #eef2ff;
    }
    .sp-option-main {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }
    .sp-option-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sp-code {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 6px;
      background: #eef2ff;
      color: var(--primary);
      flex-shrink: 0;
    }
    .sp-check {
      color: var(--primary);
      font-size: 12px;
      flex-shrink: 0;
    }
    .sp-empty {
      padding: 14px 12px;
      text-align: center;
      color: var(--text-muted);
      font-size: 13px;
    }
  `;
  document.head.appendChild(style);
}

function mountSubjectPicker({
  mountEl,
  hiddenInputId,
  subjects = [],
  value = "ALL",
  allowAll = true,
  allLabel = "Tất cả môn học",
  placeholder = "Tìm theo tên môn, mã môn...",
  minWidth = "270px",
  fullWidth = false,
  required = false,
  onChange,
}) {
  if (!mountEl) return null;
  ensureSubjectPickerStyles();

  let currentValue =
    value !== undefined && value !== null && String(value) !== ""
      ? String(value)
      : allowAll
        ? "ALL"
        : "";
  let isOpen = false;
  let isFiltering = false;
  let query = "";
  let activeIndex = -1;
  let filteredItems = [];
  let dropdownEl = null;
  let skipNextMouseUp = false;

  const findSubject = (val) =>
    subjects.find((s) => String(s.subject_id) === String(val)) || null;

  const getDisplayText = () => {
    if (allowAll && currentValue === "ALL") return "";
    const found = findSubject(currentValue);
    return found ? formatSubjectPickerLabel(found) : "";
  };

  mountEl.innerHTML = `
    <div class="sp-wrap ${fullWidth ? "sp-full" : ""}" style="${
      fullWidth ? "" : `width:${minWidth}; max-width:100%;`
    }">
      <input
        type="hidden"
        id="${esc(hiddenInputId)}"
        value="${esc(currentValue)}"
        ${required ? "required" : ""}
      />
      <input
        type="text"
        class="form-control sp-input"
        id="${esc(hiddenInputId)}-text"
        placeholder="${esc(placeholder)}"
        autocomplete="off"
        spellcheck="false"
        aria-label="${esc(placeholder)}"
        value="${esc(getDisplayText())}"
      />
      <div class="sp-actions">
        <button type="button" class="sp-clear" title="Bỏ chọn môn học" aria-label="Bỏ chọn môn học">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <i class="fa-solid fa-chevron-down sp-chevron"></i>
      </div>
    </div>
  `;

  const wrapEl = mountEl.querySelector(".sp-wrap");
  const hiddenEl = mountEl.querySelector(`#${hiddenInputId}`);
  const inputEl = mountEl.querySelector(".sp-input");
  const clearBtn = mountEl.querySelector(".sp-clear");

  const syncClearVisibility = () => {
    const showClear = allowAll && currentValue !== "ALL";
    clearBtn.style.display = showClear ? "inline-flex" : "none";
    inputEl.classList.toggle("sp-no-clear", !showClear);
  };

  const restoreDisplay = () => {
    inputEl.value = getDisplayText();
    syncClearVisibility();
  };

  const getItems = () => {
    const list = [];
    const normQ = isFiltering ? normalizeSearchText(query) : "";
    const terms = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

    if (allowAll && terms.length === 0) {
      list.push({
        value: "ALL",
        subject: null,
        isAll: true,
      });
    }

    for (const s of subjects) {
      if (terms.length > 0) {
        const haystack = normalizeSearchText(
          `${s.subject_code || ""} ${s.subject_name || ""}`,
        );
        if (!terms.every((t) => haystack.includes(t))) continue;
      }
      list.push({
        value: String(s.subject_id),
        subject: s,
        isAll: false,
      });
    }
    return list;
  };

  const positionDropdown = () => {
    if (!dropdownEl || !isOpen) return;
    if (!document.body.contains(wrapEl)) {
      closeDropdown(false);
      return;
    }
    const rect = inputEl.getBoundingClientRect();
    const gap = 4;
    const maxH = 280;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const availH = Math.max(
      120,
      Math.min(maxH, openUp ? spaceAbove : spaceBelow),
    );
    const panelWidth = Math.max(rect.width, 280);

    let left = rect.left;
    if (left + panelWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - panelWidth - 8);
    }

    dropdownEl.style.width = `${panelWidth}px`;
    dropdownEl.style.left = `${left}px`;
    dropdownEl.style.maxHeight = `${availH}px`;
    if (openUp) {
      dropdownEl.style.top = "auto";
      dropdownEl.style.bottom = `${window.innerHeight - rect.top + gap}px`;
    } else {
      dropdownEl.style.bottom = "auto";
      dropdownEl.style.top = `${rect.bottom + gap}px`;
    }
  };

  const syncActiveClass = (scroll = false) => {
    if (!dropdownEl) return;
    dropdownEl.querySelectorAll(".sp-option").forEach((btn, idx) => {
      btn.classList.toggle("is-active", idx === activeIndex);
    });
    if (scroll) {
      dropdownEl
        .querySelector(".sp-option.is-active")
        ?.scrollIntoView({ block: "nearest" });
    }
  };

  const renderOptions = () => {
    if (!dropdownEl) return;
    filteredItems = getItems();

    if (filteredItems.length === 0) {
      activeIndex = -1;
      dropdownEl.innerHTML = `<div class="sp-empty">Không tìm thấy môn học phù hợp</div>`;
      return;
    }

    if (isFiltering) {
      activeIndex = 0;
    } else {
      const selIdx = filteredItems.findIndex((it) => it.value === currentValue);
      activeIndex = selIdx >= 0 ? selIdx : 0;
    }

    dropdownEl.innerHTML = filteredItems
      .map((item, idx) => {
        const isSelected = item.value === currentValue;
        const isActive = idx === activeIndex;
        if (item.isAll) {
          return `
            <button
              type="button"
              tabindex="-1"
              class="sp-option ${isSelected ? "is-selected" : ""} ${isActive ? "is-active" : ""}"
              data-sp-idx="${idx}"
            >
              <span class="sp-option-main">
                <i class="fa-solid fa-layer-group" style="color:var(--text-muted); font-size:12px; width:16px; text-align:center;"></i>
                <span class="sp-option-text">${esc(allLabel)}</span>
              </span>
              ${isSelected ? `<i class="fa-solid fa-check sp-check"></i>` : ""}
            </button>
          `;
        }
        const s = item.subject;
        return `
          <button
            type="button"
            tabindex="-1"
            class="sp-option ${isSelected ? "is-selected" : ""} ${isActive ? "is-active" : ""}"
            data-sp-idx="${idx}"
            title="${esc(formatSubjectPickerLabel(s))}"
          >
            <span class="sp-option-main">
              ${s.subject_code ? `<span class="sp-code">${esc(s.subject_code)}</span>` : ""}
              <span class="sp-option-text">${esc(s.subject_name)}</span>
            </span>
            ${isSelected ? `<i class="fa-solid fa-check sp-check"></i>` : ""}
          </button>
        `;
      })
      .join("");

    dropdownEl.querySelectorAll(".sp-option").forEach((btn) => {
      btn.addEventListener("mouseenter", () => {
        activeIndex = Number(btn.dataset.spIdx);
        syncActiveClass(false);
      });
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.spIdx);
        const picked = filteredItems[idx];
        if (!picked) return;
        selectItem(picked.value, picked.subject);
      });
    });

    dropdownEl
      .querySelector(".sp-option.is-active")
      ?.scrollIntoView({ block: "nearest" });
  };

  const onDocMouseDown = (e) => {
    if (!wrapEl.contains(e.target) && !dropdownEl?.contains(e.target)) {
      closeDropdown(true);
    }
  };

  const onViewportChange = (e) => {
    if (e?.target === dropdownEl) return;
    positionDropdown();
  };

  function closeDropdown(restore = true) {
    if (!isOpen && !dropdownEl) return;
    isOpen = false;
    isFiltering = false;
    query = "";
    wrapEl.classList.remove("open");
    document.removeEventListener("mousedown", onDocMouseDown, true);
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
    if (dropdownEl) {
      dropdownEl.remove();
      dropdownEl = null;
    }
    if (restore && document.body.contains(inputEl)) {
      restoreDisplay();
    }
    if (activeSubjectPickerCleanup === closeDropdown) {
      activeSubjectPickerCleanup = null;
    }
  }

  function openDropdown() {
    if (isOpen) {
      positionDropdown();
      return;
    }
    if (
      typeof activeSubjectPickerCleanup === "function" &&
      activeSubjectPickerCleanup !== closeDropdown
    ) {
      activeSubjectPickerCleanup(true);
    }
    isOpen = true;
    isFiltering = false;
    query = "";
    wrapEl.classList.add("open");

    dropdownEl = document.createElement("div");
    dropdownEl.className = "sp-dropdown";
    dropdownEl.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    dropdownEl.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    document.body.appendChild(dropdownEl);

    renderOptions();
    positionDropdown();

    activeSubjectPickerCleanup = closeDropdown;
    document.addEventListener("mousedown", onDocMouseDown, true);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
  }

  function selectItem(newVal, subjObj) {
    const changed = String(newVal) !== String(currentValue);
    currentValue = String(newVal);
    hiddenEl.value = currentValue;
    closeDropdown(true);
    if (changed && typeof onChange === "function") {
      onChange(currentValue, subjObj);
    }
  }

  syncClearVisibility();

  inputEl.addEventListener("mousedown", () => {
    if (document.activeElement !== inputEl) {
      skipNextMouseUp = true;
    }
  });

  inputEl.addEventListener("mouseup", (e) => {
    if (skipNextMouseUp) {
      e.preventDefault();
      skipNextMouseUp = false;
    }
  });

  inputEl.addEventListener("focus", () => {
    openDropdown();
    if (inputEl.value) {
      inputEl.select();
    }
  });

  inputEl.addEventListener("click", () => {
    if (!isOpen) {
      openDropdown();
    }
  });

  inputEl.addEventListener("input", () => {
    if (!isOpen) openDropdown();
    isFiltering = true;
    query = inputEl.value;
    renderOptions();
    positionDropdown();
  });

  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        openDropdown();
        return;
      }
      if (filteredItems.length > 0) {
        activeIndex = (activeIndex + 1) % filteredItems.length;
        syncActiveClass(true);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        openDropdown();
        return;
      }
      if (filteredItems.length > 0) {
        activeIndex =
          (activeIndex - 1 + filteredItems.length) % filteredItems.length;
        syncActiveClass(true);
      }
    } else if (e.key === "Enter") {
      if (isOpen) {
        e.preventDefault();
        if (activeIndex >= 0 && filteredItems[activeIndex]) {
          const picked = filteredItems[activeIndex];
          selectItem(picked.value, picked.subject);
        }
      } else {
        e.preventDefault();
        openDropdown();
      }
    } else if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeDropdown(true);
      }
    }
  });

  inputEl.addEventListener("blur", () => {
    setTimeout(() => {
      if (
        isOpen &&
        !wrapEl.contains(document.activeElement) &&
        !dropdownEl?.contains(document.activeElement)
      ) {
        closeDropdown(true);
      }
    }, 0);
  });

  clearBtn.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    selectItem("ALL", null);
  });

  return { close: () => closeDropdown(true) };
}

export async function renderLecturerView(view, container, navigate) {
  destroyCharts();
  destroySubjectPickers();
  if (view === "dashboard") return renderDashboard(container, navigate);
  if (view === "classes") {
    if (store.selectedClassId) {
      return renderClassDetail(store.selectedClassId, container, navigate);
    }
    return renderClasses(container, navigate);
  }
  if (view === "subjects") return renderSubjects(container, navigate);
  if (view === "questions") return renderQuestions(container);
  if (view === "exams") return renderExams(container, navigate);
  if (view === "assignments") return renderAssignments(container, navigate);
  if (view === "statistics") return renderStatistics(container, navigate);
}

// ============================================================================
// 1. TRANG CHỦ GIẢNG VIÊN
// ============================================================================
async function renderDashboard(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải tổng quan giảng viên...</p></div>`;
  try {
    const data = await api.get("/statistics/dashboard");
    const k = data.kpis;
    const recent = data.recent_assignments || [];

    container.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card" data-lec-kpi="classes" role="button" tabindex="0" title="Đi tới Quản lý Lớp học">
          <div class="kpi-icon primary"><i class="fa-solid fa-chalkboard-user"></i></div>
          <div class="kpi-body"><small>Tổng lớp học phần</small><div class="kpi-value">${k.total_classes}</div></div>
        </div>
        <div class="kpi-card" data-lec-kpi="students" role="button" tabindex="0" title="Xem danh sách lớp học và sinh viên">
          <div class="kpi-icon success"><i class="fa-solid fa-users"></i></div>
          <div class="kpi-body"><small>Sinh viên đang theo học</small><div class="kpi-value">${k.total_students}</div></div>
        </div>
        <div class="kpi-card" data-lec-kpi="questions" role="button" tabindex="0" title="Đi tới Ngân hàng Câu hỏi">
          <div class="kpi-icon info"><i class="fa-solid fa-database"></i></div>
          <div class="kpi-body"><small>Ngân hàng câu hỏi</small><div class="kpi-value">${k.total_questions}</div></div>
        </div>
        <div class="kpi-card" data-lec-kpi="exams" role="button" tabindex="0" title="Đi tới Quản lý Đề thi">
          <div class="kpi-icon warning"><i class="fa-solid fa-file-lines"></i></div>
          <div class="kpi-body"><small>Đề thi đã tạo</small><div class="kpi-value">${k.total_exams}</div></div>
        </div>
        <div class="kpi-card" data-lec-kpi="assignments" role="button" tabindex="0" title="Đi tới Giao đề & Ca thi">
          <div class="kpi-icon danger"><i class="fa-solid fa-bolt"></i></div>
          <div class="kpi-body"><small>Ca thi đang mở</small><div class="kpi-value">${k.active_assignments}</div></div>
        </div>
      </div>

      <div class="charts-grid charts-grid-single" style="min-width:0; max-width:100%;">
    <div class="card" style="min-width:0; max-width:100%; overflow:hidden;">
      <div class="card-header" style="flex-wrap:wrap; gap:8px;">
        <div class="card-title"><i class="fa-solid fa-chart-bar" style="color:var(--primary)"></i> <strong>Ngân hàng câu hỏi</strong></div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <input type="text" class="form-control" id="dash-subj-filter" placeholder="Tìm nhanh môn..." style="height:31px; padding:4px 10px; font-size:12.5px; width:165px; display:none;" />
          <button class="btn btn-secondary btn-sm" id="dash-toggle-empty" style="display:none;"></button>
          <button class="btn btn-secondary btn-sm" id="dash-go-subj">Quản lý môn học</button>
          <button class="btn btn-secondary btn-sm" id="dash-go-q">Ngân hàng câu hỏi</button>
        </div>
      </div>
      <div id="dash-subj-scroll" style="width:100%; max-width:100%; overflow-x:auto; overflow-y:hidden; padding-bottom:6px;">
        <div class="chart-box" id="dash-subj-inner" style="position:relative;"><canvas id="dash-subj-chart"></canvas></div>
      </div>
    </div>
  </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title"><i class="fa-solid fa-calendar-check" style="color:var(--primary)"></i> Ca thi gần đây</div>
          <button class="btn btn-primary btn-sm" id="dash-go-asg">Quản lý tất cả ca thi</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Đề thi</th>
                <th>Lớp học</th>
                <th>Thời gian mở – đóng</th>
                <th>Tiến độ nộp</th>
                <th>Điểm TB</th>
                <th>Thống kê</th>
              </tr>
            </thead>
            <tbody>
              ${
                recent.length === 0
                  ? `<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">Chưa có ca thi nào.</td></tr>`
                  : recent
                      .map(
                        (a) => `
                  <tr>
                    <td><strong>${esc(a.exam_name)}</strong><div style="font-size:12px; color:var(--text-muted);">${esc(a.subject_name)}</div></td>
                    <td>${esc(a.class_name)}</td>
                    <td style="font-size:12.5px;">${formatDateTime(a.start_time)}<br/>→ ${formatDateTime(a.end_time)}</td>
                    <td><strong>${a.submitted_count}</strong> / ${a.total_students} SV</td>
                    <td>${a.avg_score !== null ? `<strong>${Number(a.avg_score).toFixed(2)}</strong>` : "—"}</td>
                    <td>
                      <button class="btn btn-secondary btn-sm" data-dash-stat="${a.assignment_id}">
                        <i class="fa-solid fa-chart-column"></i> Xem
                      </button>
                    </td>
                  </tr>
                `,
                      )
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    const handleLecKpiNav = (target) => {
      if (target === "classes" || target === "students") {
        store.selectedClassId = null;
        navigate("classes");
      } else if (target === "questions") {
        qFilter.subject_id = "ALL";
        qFilter.chapter_id = "ALL";
        qFilter.difficulty = "ALL";
        qFilter.search = "";
        navigate("questions");
      } else if (target === "exams") {
        navigate("exams");
      } else if (target === "assignments") {
        navigate("assignments");
      }
    };

    document.querySelectorAll("[data-lec-kpi]").forEach((card) => {
      const target = card.getAttribute("data-lec-kpi");
      card.addEventListener("click", () => handleLecKpiNav(target));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleLecKpiNav(target);
        }
      });
    });

    document
      .getElementById("dash-go-subj")
      ?.addEventListener("click", () => navigate("subjects"));
    document.getElementById("dash-go-q")?.addEventListener("click", () => {
      qFilter.subject_id = "ALL";
      qFilter.chapter_id = "ALL";
      qFilter.difficulty = "ALL";
      qFilter.search = "";
      navigate("questions");
    });
    document
      .getElementById("dash-go-asg")
      ?.addEventListener("click", () => navigate("assignments"));
    document.querySelectorAll("[data-dash-stat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        statsState.assignmentId = Number(btn.getAttribute("data-dash-stat"));
        navigate("statistics");
      });
    });

    if (window.Chart) {
      const allSubj = data.question_by_subject || [];
      const nonZeroSubj = allSubj.filter((s) => Number(s.count) > 0);
      let showEmptySubj = nonZeroSubj.length === 0;
      let subjKeyword = "";
      let subjChartInstance = null;

      const filterInput = document.getElementById("dash-subj-filter");
      const toggleEmptyBtn = document.getElementById("dash-toggle-empty");

      if (allSubj.length > 10 && filterInput) {
        filterInput.style.display = "inline-block";
      }
      if (
        allSubj.length > nonZeroSubj.length &&
        nonZeroSubj.length > 0 &&
        toggleEmptyBtn
      ) {
        toggleEmptyBtn.style.display = "inline-flex";
      }

      const updateToggleBtnLabel = () => {
        if (!toggleEmptyBtn) return;
        toggleEmptyBtn.innerHTML = showEmptySubj
          ? `<i class="fa-solid fa-filter"></i> Chỉ môn có câu hỏi (${nonZeroSubj.length})`
          : `<i class="fa-solid fa-list"></i> Hiện tất cả môn (${allSubj.length})`;
      };

      const renderSubjectBarChart = () => {
        const kw = subjKeyword.trim().toLowerCase();
        const baseList = showEmptySubj ? allSubj : nonZeroSubj;
        const displayedSubj = kw
          ? baseList.filter((s) =>
              (s.subject_name || "").toLowerCase().includes(kw),
            )
          : baseList;

        const isMobile = window.innerWidth <= 640;
        const perColWidth = isMobile ? 84 : 132;
        const maxCharsPerLine = isMobile ? 9 : 13;

        const innerBox = document.getElementById("dash-subj-inner");
        if (innerBox) {
          innerBox.style.height = isMobile ? "350px" : "340px";
          innerBox.style.width =
            displayedSubj.length > 0
              ? `${displayedSubj.length * perColWidth}px`
              : "100%";
          innerBox.style.minWidth = "100%";
        }

        const formatSubjectLabel = (name) => {
          const clean = String(name || "").trim();
          if (!clean) return "";
          const words = clean.split(/\s+/);
          const lines = [];
          let line = "";
          for (const word of words) {
            const next = line ? `${line} ${word}` : word;
            if (next.length <= maxCharsPerLine) {
              line = next;
            } else {
              if (line) lines.push(line);
              line = word;
            }
          }
          if (line) lines.push(line);
          return lines;
        };

        if (subjChartInstance) {
          subjChartInstance.destroy();
          activeCharts = activeCharts.filter((c) => c !== subjChartInstance);
        }

        const canvas = document.getElementById("dash-subj-chart");
        if (!canvas) return;

        subjChartInstance = new Chart(canvas, {
          type: "bar",
          data: {
            labels: displayedSubj.map((s) =>
              formatSubjectLabel(s.subject_name),
            ),
            datasets: [
              {
                label: "Số câu hỏi",
                data: displayedSubj.map((s) => Number(s.count) || 0),
                backgroundColor: "#2b27d3",
                hoverBackgroundColor: "#4338ca",
                borderRadius: 8,
                maxBarThickness: 56,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              title: {
                display: true,
                text: "Ngân hàng câu hỏi",
                font: { size: 15, weight: "bold" },
              },
              tooltip: {
                callbacks: {
                  title: (items) => {
                    const idx = items?.[0]?.dataIndex;
                    return idx != null && displayedSubj[idx]
                      ? displayedSubj[idx].subject_name
                      : "";
                  },
                },
              },
            },
            scales: {
              x: {
                ticks: {
                  autoSkip: false,
                  maxRotation: 0,
                  minRotation: 0,
                  padding: 4,
                  font: {
                    size: isMobile ? 9.5 : 11.5,
                    lineHeight: 1.2,
                  },
                },
                title: {
                  display: true,
                  text: "Môn",
                  font: { weight: "600" },
                },
              },
              y: {
                beginAtZero: true,
                ticks: {
                  precision: 0,
                  font: { size: isMobile ? 10 : 12 },
                },
                title: {
                  display: true,
                  text: "Số câu hỏi",
                  font: { weight: "600" },
                },
              },
            },
            onHover: (event, elements) => {
              if (event?.native?.target) {
                event.native.target.style.cursor = elements.length
                  ? "pointer"
                  : "default";
              }
            },
            onClick: (_event, elements) => {
              if (!elements.length) return;
              const picked = displayedSubj[elements[0].index];
              if (picked && picked.subject_id != null) {
                qFilter.subject_id = String(picked.subject_id);
                qFilter.chapter_id = "ALL";
                qFilter.difficulty = "ALL";
                qFilter.search = "";
                navigate("questions");
              }
            },
          },
        });

        activeCharts.push(subjChartInstance);
      };

      toggleEmptyBtn?.addEventListener("click", () => {
        showEmptySubj = !showEmptySubj;
        updateToggleBtnLabel();
        renderSubjectBarChart();
      });

      let chartSearchTimer = null;
      filterInput?.addEventListener("input", (e) => {
        subjKeyword = e.target.value;
        clearTimeout(chartSearchTimer);
        chartSearchTimer = setTimeout(renderSubjectBarChart, 200);
      });

      updateToggleBtnLabel();
      renderSubjectBarChart();
    }
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

// ============================================================================
// 2. QUẢN LÝ LỚP HỌC (BM06 / BM07) & CHI TIẾT LỚP
// ============================================================================
async function renderClasses(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải lớp học...</p></div>`;
  try {
    const [subjects, clsRes] = await Promise.all([
      ensureSubjects(),
      api.get(
        `/classes?semester=${encodeURIComponent(clsFilter.semester)}&subject_id=${
          clsFilter.subject_id
        }&search=${encodeURIComponent(clsFilter.search)}`,
      ),
    ]);
    const classes = clsRes.classes || [];
    const semesters = clsRes.semesters || [];

    container.innerHTML = `
      <div class="toolbar">
        <div class="filter-group">
          <input type="text" class="form-control" id="cls-search" placeholder="Tìm tên lớp, mã EXM-..." value="${esc(
            clsFilter.search,
          )}" />
          <select class="form-control" id="cls-sem">
            <option value="ALL">Tất cả học kỳ</option>
            ${semesters
              .map(
                (s) =>
                  `<option value="${esc(s)}" ${
                    clsFilter.semester === s ? "selected" : ""
                  }>${esc(s)}</option>`,
              )
              .join("")}
          </select>
          <div id="cls-subj-picker"></div>
        </div>
        <button class="btn btn-primary" id="btn-new-class">
          <i class="fa-solid fa-plus"></i> Tạo lớp học mới
        </button>
      </div>

      ${
        classes.length === 0
          ? `<div class="card empty-state"><i class="fa-solid fa-chalkboard"></i><h3>Chưa có lớp học nào phù hợp</h3><p>Nhấn "Tạo lớp học mới" để tạo lớp và cấp mã tham gia cho sinh viên.</p></div>`
          : `<div class="cards-grid">
              ${classes
                .map(
                  (c) => `
                <div class="class-card">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <span class="badge badge-primary">${esc(c.semester)}</span>
                    <button class="join-code-pill" data-copy-code="${esc(c.join_code)}" title="Sao chép mã lớp">
                      ${esc(c.join_code)} <i class="fa-regular fa-copy"></i>
                    </button>
                  </div>
                  <div>
                    <h3 style="font-size:16.5px; margin-bottom:4px;">${esc(c.class_name)}</h3>
                    <div style="font-size:13px; color:var(--text-muted);">${esc(c.subject_name)} • ${esc(
                      c.major || "CNTT",
                    )}</div>
                  </div>
                  <div style="font-size:13px; color:var(--text-muted); display:flex; flex-direction:column; gap:4px;">
                    <div><i class="fa-regular fa-clock"></i> ${esc(c.schedule || "Chưa thiết lập lịch học")}</div>
                    <div>
                      <i class="fa-solid fa-users"></i> Sĩ số: <strong>${c.student_count ?? 0}</strong> SV •
                      <i class="fa-solid fa-file-pen"></i> Ca thi: <strong>${c.exam_count ?? 0}</strong>
                    </div>
                  </div>
                  <div style="margin-top:auto; padding-top:10px; border-top:1px solid var(--border); display:flex; gap:8px;">
                    <button class="btn btn-primary btn-sm" style="flex:1;" data-open-class="${c.class_id}">
                      <i class="fa-solid fa-arrow-right"></i> Chi tiết lớp
                    </button>
                    <button class="btn btn-secondary btn-sm" data-edit-class="${c.class_id}">
                      <i class="fa-solid fa-pen"></i> Sửa
                    </button>
                  </div>
                </div>
              `,
                )
                .join("")}
            </div>`
      }
    `;

    document.getElementById("cls-search")?.addEventListener("change", (e) => {
      clsFilter.search = e.target.value.trim();
      renderClasses(container, navigate);
    });
    document.getElementById("cls-sem")?.addEventListener("change", (e) => {
      clsFilter.semester = e.target.value;
      renderClasses(container, navigate);
    });
    mountSubjectPicker({
      mountEl: document.getElementById("cls-subj-picker"),
      hiddenInputId: "cls-subj",
      subjects,
      value: String(clsFilter.subject_id || "ALL"),
      allowAll: true,
      allLabel: "Tất cả môn học",
      placeholder: "Tìm theo tên môn, mã môn...",
      minWidth: "270px",
      onChange: (val) => {
        clsFilter.subject_id = val;
        renderClasses(container, navigate);
      },
    });
    document.getElementById("btn-new-class")?.addEventListener("click", () => {
      openClassFormModal(null, subjects, () =>
        renderClasses(container, navigate),
      );
    });

    document.querySelectorAll("[data-copy-code]").forEach((btn) => {
      btn.addEventListener("click", () =>
        copyText(btn.getAttribute("data-copy-code"), "Đã sao chép mã lớp"),
      );
    });
    document.querySelectorAll("[data-open-class]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.selectedClassId = Number(btn.getAttribute("data-open-class"));
        renderClassDetail(store.selectedClassId, container, navigate);
      });
    });
    document.querySelectorAll("[data-edit-class]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cls = classes.find(
          (x) => x.class_id === Number(btn.getAttribute("data-edit-class")),
        );
        openClassFormModal(cls, subjects, () =>
          renderClasses(container, navigate),
        );
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

function openClassFormModal(existing, subjects, onSaved) {
  const isEdit = Boolean(existing);
  openModal({
    title: isEdit
      ? `Cập nhật lớp học (BM07) – ${esc(existing.join_code)}`
      : "Tạo lớp học mới (BM06)",
    bodyHtml: `
      <form id="class-modal-form">
        <div class="form-group">
          <label class="form-label">Tên lớp học phần *</label>
          <input type="text" class="form-control" id="cf-name" value="${esc(
            existing?.class_name || "",
          )}" placeholder="VD: D24CQCN01-N – Công nghệ phần mềm" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Môn học *</label>
            <div id="cf-subject-picker"></div>
          </div>
          <div class="form-group">
            <label class="form-label">Học kỳ *</label>
            <input type="text" class="form-control" id="cf-semester" value="${esc(
              existing?.semester || "HK1 2026-2027",
            )}" required />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Chuyên ngành</label>
            <input type="text" class="form-control" id="cf-major" value="${esc(
              existing?.major || "Công nghệ thông tin",
            )}" />
          </div>
          <div class="form-group">
            <label class="form-label">Lịch học / Phòng học</label>
            <input type="text" class="form-control" id="cf-schedule" value="${esc(
              existing?.schedule || "",
            )}" placeholder="Thứ 2 (Tiết 1-3) • Phòng 2A08" />
          </div>
        </div>
        ${
          isEdit
            ? `<div class="alert-box alert-info"><i class="fa-solid fa-circle-info"></i> Mã tham gia lớp <strong>${esc(
                existing.join_code,
              )}</strong> sẽ luôn được giữ cố định sau khi cập nhật.</div>`
            : `<div class="form-hint">Hệ thống sẽ tự sinh mã tham gia duy nhất dạng <strong>EXM-XXXXX</strong> sau khi tạo lớp.</div>`
        }
      </form>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="cf-close">Hủy</button>
      <button class="btn btn-primary" id="cf-save">
        <i class="fa-solid fa-floppy-disk"></i> ${isEdit ? "Lưu thay đổi" : "Tạo lớp học"}
      </button>
    `,
  });

  const cfSubjectPicker = mountSubjectPicker({
    mountEl: document.getElementById("cf-subject-picker"),
    hiddenInputId: "cf-subject",
    subjects,
    value: existing?.subject_id != null ? String(existing.subject_id) : "",
    allowAll: false,
    placeholder: "Tìm theo tên môn, mã môn...",
    fullWidth: true,
    required: true,
  });

  document.getElementById("cf-close")?.addEventListener("click", () => {
    cfSubjectPicker?.close();
    closeModal();
  });
  document.getElementById("cf-save")?.addEventListener("click", async () => {
    const rawSubjId = document.getElementById("cf-subject").value;
    if (!rawSubjId) {
      showToast("Vui lòng chọn môn học.", "warning");
      return;
    }
    const payload = {
      class_name: document.getElementById("cf-name").value.trim(),
      subject_id: Number(rawSubjId),
      semester: document.getElementById("cf-semester").value.trim(),
      major: document.getElementById("cf-major").value.trim(),
      schedule: document.getElementById("cf-schedule").value.trim(),
    };
    try {
      const res = isEdit
        ? await api.put(`/classes/${existing.class_id}`, payload)
        : await api.post("/classes", payload);
      showToast(res.message, "success");
      cfSubjectPicker?.close();
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function renderClassDetail(classId, container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải chi tiết lớp học...</p></div>`;
  try {
    const data = await api.get(`/classes/${classId}`);
    const cls = data.class;
    const students = data.students || [];
    const assignments = data.assignments || [];
    let activeTab = "students";
    let studentSearch = "";

    const getFilteredStudents = () => {
      const kw = studentSearch.trim().toLowerCase();
      if (!kw) return students;
      return students.filter(
        (s) =>
          (s.full_name || "").toLowerCase().includes(kw) ||
          (s.student_code || "").toLowerCase().includes(kw) ||
          (s.email || "").toLowerCase().includes(kw),
      );
    };

    const buildStudentRowsHtml = (rows) =>
      rows.length === 0
        ? `<tr><td colspan="7" style="text-align:center; color:var(--text-muted);">Không có sinh viên nào.</td></tr>`
        : rows
            .map(
              (s) => `
          <tr>
            <td><strong>${esc(s.student_code || "—")}</strong></td>
            <td>${esc(s.full_name)}</td>
            <td>${esc(s.email)}</td>
            <td>${formatDateTime(s.join_date)}</td>
            <td>${s.completed_exams}</td>
            <td>${s.avg_score !== null ? `<strong>${Number(s.avg_score).toFixed(2)}</strong>` : "—"}</td>
            <td>
              <button class="btn btn-danger btn-sm" data-rm-stu="${s.user_id}" data-rm-name="${esc(
                s.full_name,
              )}">
                <i class="fa-solid fa-user-minus"></i> Xóa khỏi lớp
              </button>
            </td>
          </tr>
        `,
            )
            .join("");

    const bindRemoveStudentButtons = (scopeEl) => {
      scopeEl?.querySelectorAll("[data-rm-stu]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const stuId = Number(btn.getAttribute("data-rm-stu"));
          const stuName = btn.getAttribute("data-rm-name");
          const ok = await confirmDialog({
            title: "Xóa sinh viên khỏi lớp",
            message: `Bạn có chắc muốn xóa sinh viên <strong>${esc(
              stuName,
            )}</strong> khỏi lớp <strong>${esc(
              cls.class_name,
            )}</strong>? (Lịch sử điểm các bài thi đã nộp vẫn được bảo toàn)`,
            confirmText: "Xóa khỏi lớp",
          });
          if (!ok) return;
          try {
            const res = await api.del(`/classes/${classId}/students/${stuId}`);
            showToast(res.message, "success");
            renderClassDetail(classId, container, navigate);
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    };

    const updateStudentRowsOnly = () => {
      const tbody = document.getElementById("cd-stu-tbody");
      if (!tbody) return;
      tbody.innerHTML = buildStudentRowsHtml(getFilteredStudents());
      bindRemoveStudentButtons(tbody);
    };

    function draw() {
      const filteredStudents = getFilteredStudents();

      container.innerHTML = `
        <div style="margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <button class="btn btn-secondary btn-sm" id="cd-back">
            <i class="fa-solid fa-arrow-left"></i> Quay lại danh sách lớp
          </button>
          <div style="display:flex; gap:8px; align-items:center;">
            <button class="join-code-pill" id="cd-copy-code">Mã lớp: ${esc(cls.join_code)} <i class="fa-regular fa-copy"></i></button>
            <button class="btn btn-primary btn-sm" id="cd-assign-btn">
              <i class="fa-solid fa-calendar-plus"></i> Giao đề cho lớp này
            </button>
          </div>
        </div>

        <div class="card" style="margin-bottom:18px;">
          <h2 style="font-size:20px; margin-bottom:6px;">${esc(cls.class_name)}</h2>
          <div style="font-size:13.5px; color:var(--text-muted); display:flex; gap:16px; flex-wrap:wrap;">
            <span><i class="fa-solid fa-book"></i> ${esc(cls.subject_name)}</span>
            <span><i class="fa-regular fa-calendar"></i> ${esc(cls.semester)}</span>
            <span><i class="fa-regular fa-clock"></i> ${esc(cls.schedule || "Chưa cập nhật")}</span>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-icon primary"><i class="fa-solid fa-users"></i></div>
            <div class="kpi-body"><small>Sĩ số lớp</small><div class="kpi-value">${data.kpis?.total_students ?? students.length} SV</div></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon info"><i class="fa-solid fa-file-pen"></i></div>
            <div class="kpi-body"><small>Số đề thi đã giao</small><div class="kpi-value">${data.kpis?.assigned_exams ?? assignments.length}</div></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon success"><i class="fa-solid fa-check-double"></i></div>
            <div class="kpi-body"><small>Tỷ lệ hoàn thành bài thi</small><div class="kpi-value">${data.kpis?.completion_rate ?? 0}%</div></div>
          </div>
        </div>

        <div class="card">
          <div class="tabs">
            <button class="tab-btn ${activeTab === "students" ? "active" : ""}" data-cd-tab="students">
              Danh sách sinh viên (${students.length})
            </button>
            <button class="tab-btn ${activeTab === "assignments" ? "active" : ""}" data-cd-tab="assignments">
              Đề thi đã giao & Kết quả (${assignments.length})
            </button>
          </div>

          ${
            activeTab === "students"
              ? `
            <div class="toolbar">
              <input type="text" class="form-control" style="max-width:320px;" id="cd-stu-search" placeholder="Tìm tên, MSSV, email..." value="${esc(
                studentSearch,
              )}" />
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>MSSV</th>
                    <th>Họ và tên</th>
                    <th>Email</th>
                    <th>Ngày tham gia</th>
                    <th>Bài đã nộp</th>
                    <th>Điểm TB</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody id="cd-stu-tbody">
                  ${buildStudentRowsHtml(filteredStudents)}
                </tbody>
              </table>
            </div>
          `
              : `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tên đề thi</th>
                    <th>Thời gian mở – đóng</th>
                    <th>Thời lượng</th>
                    <th>Đã nộp</th>
                    <th>Điểm TB</th>
                    <th>Thống kê</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    assignments.length === 0
                      ? `<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">Lớp chưa được giao đề thi nào.</td></tr>`
                      : assignments
                          .map(
                            (a) => `
                      <tr>
                        <td><strong>${esc(a.exam_name)}</strong> (${a.question_count} câu)</td>
                        <td style="font-size:12.5px;">${formatDateTime(a.start_time)} → ${formatDateTime(a.end_time)}</td>
                        <td>${a.duration_minutes} phút</td>
                        <td><strong>${a.submitted_count}</strong> / ${students.length}</td>
                        <td>${a.avg_score !== null ? `<strong>${Number(a.avg_score).toFixed(2)}</strong>` : "—"}</td>
                        <td>
                          <button class="btn btn-primary btn-sm" data-cd-stat="${a.assignment_id}">
                            <i class="fa-solid fa-chart-column"></i> Xem bảng điểm
                          </button>
                        </td>
                      </tr>
                    `,
                          )
                          .join("")
                  }
                </tbody>
              </table>
            </div>
          `
          }
        </div>
      `;

      document.getElementById("cd-back")?.addEventListener("click", () => {
        store.selectedClassId = null;
        renderClasses(container, navigate);
      });
      document.getElementById("cd-copy-code")?.addEventListener("click", () => {
        copyText(cls.join_code, "Đã sao chép mã lớp");
      });
      document
        .getElementById("cd-assign-btn")
        ?.addEventListener("click", () => {
          store.selectedClassId = null;
          navigate("assignments");
        });
      document.querySelectorAll("[data-cd-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = btn.getAttribute("data-cd-tab");
          draw();
        });
      });
      document
        .getElementById("cd-stu-search")
        ?.addEventListener("input", (e) => {
          studentSearch = e.target.value;
          updateStudentRowsOnly();
        });
      bindRemoveStudentButtons(document.getElementById("cd-stu-tbody"));
      document.querySelectorAll("[data-cd-stat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          statsState.assignmentId = Number(btn.getAttribute("data-cd-stat"));
          store.selectedClassId = null;
          navigate("statistics");
        });
      });
    }

    draw();
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

// ============================================================================
// 2B. QUẢN LÝ MÔN HỌC & CHƯƠNG HỌC
// ============================================================================
async function renderSubjects(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải danh sách môn học & chương...</p></div>`;
  try {
    const allSubjects = await ensureSubjects(true);
    const subjectsWithQuestionsCount = allSubjects.filter(
      (s) => Number(s.question_count || 0) > 0,
    ).length;

    const availableSubjects = allSubjects.filter((s) =>
      subjFilter.onlyWithQuestions ? Number(s.question_count || 0) > 0 : true,
    );

    if (
      subjFilter.subject_id !== "ALL" &&
      !availableSubjects.some(
        (s) => String(s.subject_id) === String(subjFilter.subject_id),
      )
    ) {
      subjFilter.subject_id = "ALL";
    }

    const subjects = availableSubjects.filter((s) =>
      subjFilter.subject_id === "ALL"
        ? true
        : String(s.subject_id) === String(subjFilter.subject_id),
    );

    const totalChapters = allSubjects.reduce(
      (sum, s) => sum + (s.chapters ? s.chapters.length : 0),
      0,
    );
    const totalQuestions = allSubjects.reduce(
      (sum, s) => sum + Number(s.question_count || 0),
      0,
    );
    const totalClasses = allSubjects.reduce(
      (sum, s) => sum + Number(s.class_count || 0),
      0,
    );

    container.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:18px;">
        <div class="kpi-card" data-subj-kpi="subjects" role="button" tabindex="0">
          <div class="kpi-icon primary"><i class="fa-solid fa-book-open"></i></div>
          <div class="kpi-body"><small>Tổng số môn học</small><div class="kpi-value">${allSubjects.length}</div></div>
        </div>
        <div class="kpi-card" data-subj-kpi="chapters" role="button" tabindex="0">
          <div class="kpi-icon info"><i class="fa-solid fa-list-ol"></i></div>
          <div class="kpi-body"><small>Tổng số chương</small><div class="kpi-value">${totalChapters}</div></div>
        </div>
        <div class="kpi-card" data-subj-kpi="questions" role="button" tabindex="0" title="Đi tới Ngân hàng Câu hỏi">
          <div class="kpi-icon success"><i class="fa-solid fa-database"></i></div>
          <div class="kpi-body"><small>Câu hỏi của bạn</small><div class="kpi-value">${totalQuestions}</div></div>
        </div>
        <div class="kpi-card" data-subj-kpi="classes" role="button" tabindex="0" title="Đi tới Quản lý Lớp học">
          <div class="kpi-icon warning"><i class="fa-solid fa-chalkboard-user"></i></div>
          <div class="kpi-body"><small>Lớp học phần đang dạy</small><div class="kpi-value">${totalClasses}</div></div>
        </div>
      </div>

      <div class="toolbar">
        <div class="filter-group">
          <div id="subj-picker"></div>
          <button
            type="button"
            class="btn ${
              subjFilter.onlyWithQuestions ? "btn-primary" : "btn-secondary"
            } btn-sm"
            id="subj-toggle-has-q"
            aria-pressed="${subjFilter.onlyWithQuestions ? "true" : "false"}"
          >
            <i class="fa-solid fa-filter"></i> Chỉ môn có câu hỏi của tôi (${subjectsWithQuestionsCount})
          </button>
          ${
            subjFilter.subject_id !== "ALL" || subjFilter.onlyWithQuestions
              ? `<button class="btn btn-secondary btn-sm" id="subj-clear-search"><i class="fa-solid fa-xmark"></i> Xóa lọc</button>`
              : ""
          }
        </div>
        <button class="btn btn-primary" id="btn-add-subject">
          <i class="fa-solid fa-plus"></i> Thêm môn học mới
        </button>
      </div>

      ${
        subjects.length === 0
          ? `<div class="card empty-state">
              <i class="fa-solid fa-book-open"></i>
              <h3>Không tìm thấy môn học nào</h3>
              <p>${
                subjFilter.subject_id !== "ALL" || subjFilter.onlyWithQuestions
                  ? "Thử chọn môn khác, tắt bộ lọc hoặc bấm Xóa lọc."
                  : 'Bấm "Thêm môn học mới" để khởi tạo môn học và các chương kiến thức.'
              }</p>
            </div>`
          : `<div style="display:flex; flex-direction:column; gap:16px;">
              ${subjects
                .map((s) => {
                  const chapters = s.chapters || [];
                  return `
                    <div class="card">
                      <div class="card-header" style="flex-wrap:wrap; gap:10px;">
                        <div>
                          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                            ${
                              s.subject_code
                                ? `<span class="badge badge-primary">${esc(s.subject_code)}</span>`
                                : `<span class="badge badge-muted">Chưa có mã</span>`
                            }
                            <h3 style="font-size:17px; margin:0;">${esc(s.subject_name)}</h3>
                          </div>
                          <div style="font-size:12.5px; color:var(--text-muted); display:flex; gap:12px; flex-wrap:wrap;">
                            <span><i class="fa-solid fa-list-ol"></i> <strong>${chapters.length}</strong> chương</span>
                            <span><i class="fa-solid fa-database"></i> <strong>${Number(
                              s.question_count || 0,
                            )}</strong> câu hỏi</span>
                            <span><i class="fa-solid fa-chalkboard-user"></i> <strong>${Number(
                              s.class_count || 0,
                            )}</strong> lớp học</span>
                            <span><i class="fa-solid fa-file-lines"></i> <strong>${Number(
                              s.exam_count || 0,
                            )}</strong> đề thi</span>
                          </div>
                        </div>
                        <div style="display:flex; gap:6px; flex-wrap:wrap;">
                          <button class="btn btn-secondary btn-sm" data-subj-go-q="${s.subject_id}" title="Xem câu hỏi của môn này">
                            <i class="fa-solid fa-database"></i> Câu hỏi
                          </button>
                          <button class="btn btn-primary btn-sm" data-add-chap="${s.subject_id}">
                            <i class="fa-solid fa-plus"></i> Thêm chương
                          </button>
                          <button class="btn btn-secondary btn-sm" data-edit-subj="${s.subject_id}" title="Chỉnh sửa môn học">
                            <i class="fa-solid fa-pen"></i> Sửa
                          </button>
                          <button class="btn btn-danger btn-sm" data-del-subj="${s.subject_id}" title="Xóa môn học">
                            <i class="fa-solid fa-trash"></i>
                          </button>
                        </div>
                      </div>

                      ${
                        chapters.length === 0
                          ? `<div style="padding:14px 16px; border:1px dashed var(--border); border-radius:10px; color:var(--text-muted); font-size:13.5px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                              <span>Môn học này chưa có chương kiến thức nào.</span>
                              <button class="btn btn-secondary btn-sm" data-add-chap="${s.subject_id}">
                                <i class="fa-solid fa-plus"></i> Tạo chương đầu tiên
                              </button>
                            </div>`
                          : `<div class="table-wrap">
                              <table>
                                <thead>
                                  <tr>
                                    <th style="width:90px;">Thứ tự</th>
                                    <th>Tên chương kiến thức</th>
                                    <th style="width:140px;">Số câu hỏi</th>
                                    <th style="width:220px;">Thao tác</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  ${chapters
                                    .map(
                                      (ch) => `
                                    <tr>
                                      <td><span class="badge badge-muted">Chương ${
                                        ch.chapter_order ?? "—"
                                      }</span></td>
                                      <td><strong>${esc(ch.chapter_name)}</strong></td>
                                      <td><strong>${Number(ch.question_count || 0)}</strong> câu</td>
                                      <td>
                                        <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                          <button class="btn btn-secondary btn-sm" data-chap-go-q="${
                                            s.subject_id
                                          }:${ch.chapter_id}" title="Xem câu hỏi thuộc chương này">
                                            <i class="fa-solid fa-eye"></i>
                                          </button>
                                          <button class="btn btn-secondary btn-sm" data-edit-chap="${
                                            s.subject_id
                                          }:${ch.chapter_id}" title="Sửa chương">
                                            <i class="fa-solid fa-pen"></i> Sửa
                                          </button>
                                          <button class="btn btn-danger btn-sm" data-del-chap="${
                                            s.subject_id
                                          }:${ch.chapter_id}" title="Xóa chương">
                                            <i class="fa-solid fa-trash"></i>
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  `,
                                    )
                                    .join("")}
                                </tbody>
                              </table>
                            </div>`
                      }
                    </div>
                  `;
                })
                .join("")}
            </div>`
      }
    `;

    document.querySelectorAll("[data-subj-kpi]").forEach((card) => {
      const target = card.getAttribute("data-subj-kpi");
      const go = () => {
        if (target === "questions") {
          qFilter.subject_id = "ALL";
          qFilter.chapter_id = "ALL";
          qFilter.difficulty = "ALL";
          qFilter.search = "";
          navigate("questions");
        } else if (target === "classes") {
          store.selectedClassId = null;
          navigate("classes");
        }
      };
      card.addEventListener("click", go);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });

    mountSubjectPicker({
      mountEl: document.getElementById("subj-picker"),
      hiddenInputId: "subj-search-input",
      subjects: availableSubjects,
      value: String(subjFilter.subject_id || "ALL"),
      allowAll: true,
      allLabel: "Tất cả môn học",
      placeholder: "Tìm theo tên môn, mã môn...",
      minWidth: "270px",
      onChange: (val) => {
        subjFilter.subject_id = val;
        renderSubjects(container, navigate);
      },
    });

    document
      .getElementById("subj-toggle-has-q")
      ?.addEventListener("click", () => {
        subjFilter.onlyWithQuestions = !subjFilter.onlyWithQuestions;
        renderSubjects(container, navigate);
      });

    document
      .getElementById("subj-clear-search")
      ?.addEventListener("click", () => {
        subjFilter.subject_id = "ALL";
        subjFilter.onlyWithQuestions = false;
        renderSubjects(container, navigate);
      });

    document
      .getElementById("btn-add-subject")
      ?.addEventListener("click", () => {
        openSubjectFormModal(null, () => renderSubjects(container, navigate));
      });

    document.querySelectorAll("[data-subj-go-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        qFilter.subject_id = String(btn.getAttribute("data-subj-go-q"));
        qFilter.chapter_id = "ALL";
        qFilter.difficulty = "ALL";
        qFilter.search = "";
        navigate("questions");
      });
    });

    document.querySelectorAll("[data-edit-subj]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = Number(btn.getAttribute("data-edit-subj"));
        const subj = allSubjects.find((s) => Number(s.subject_id) === sid);
        if (subj)
          openSubjectFormModal(subj, () => renderSubjects(container, navigate));
      });
    });

    document.querySelectorAll("[data-del-subj]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sid = Number(btn.getAttribute("data-del-subj"));
        const subj = allSubjects.find((s) => Number(s.subject_id) === sid);
        if (!subj) return;
        const ok = await confirmDialog({
          title: "Xóa môn học",
          message: `Bạn có chắc muốn xóa môn <strong>${esc(
            subj.subject_name,
          )}</strong>? Môn học chỉ xóa được khi chưa có câu hỏi, lớp học hoặc đề thi liên kết.`,
          confirmText: "Xóa môn học",
          confirmClass: "btn-danger",
        });
        if (!ok) return;
        try {
          const res = await api.del(`/subjects/${sid}`);
          if (String(subjFilter.subject_id) === String(sid)) {
            subjFilter.subject_id = "ALL";
          }
          showToast(res.message || "Đã xóa môn học!", "success");
          await ensureSubjects(true);
          renderSubjects(container, navigate);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    document.querySelectorAll("[data-add-chap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = Number(btn.getAttribute("data-add-chap"));
        const subj = allSubjects.find((s) => Number(s.subject_id) === sid);
        if (subj)
          openChapterFormModal(subj, null, () =>
            renderSubjects(container, navigate),
          );
      });
    });

    document.querySelectorAll("[data-chap-go-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [sid, cid] = btn.getAttribute("data-chap-go-q").split(":");
        qFilter.subject_id = String(sid);
        qFilter.chapter_id = String(cid);
        qFilter.difficulty = "ALL";
        qFilter.search = "";
        navigate("questions");
      });
    });

    document.querySelectorAll("[data-edit-chap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [sid, cid] = btn
          .getAttribute("data-edit-chap")
          .split(":")
          .map(Number);
        const subj = allSubjects.find((s) => Number(s.subject_id) === sid);
        const chap = subj?.chapters?.find((c) => Number(c.chapter_id) === cid);
        if (subj && chap) {
          openChapterFormModal(subj, chap, () =>
            renderSubjects(container, navigate),
          );
        }
      });
    });

    document.querySelectorAll("[data-del-chap]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [sid, cid] = btn
          .getAttribute("data-del-chap")
          .split(":")
          .map(Number);
        const subj = allSubjects.find((s) => Number(s.subject_id) === sid);
        const chap = subj?.chapters?.find((c) => Number(c.chapter_id) === cid);
        if (!subj || !chap) return;
        const ok = await confirmDialog({
          title: "Xóa chương học",
          message: `Bạn có chắc muốn xóa chương <strong>${esc(
            chap.chapter_name,
          )}</strong> thuộc môn <strong>${esc(
            subj.subject_name,
          )}</strong>? Chương đang có câu hỏi hoặc đề thi sẽ không thể xóa.`,
          confirmText: "Xóa chương",
          confirmClass: "btn-danger",
        });
        if (!ok) return;
        try {
          const res = await api.del(`/subjects/${sid}/chapters/${cid}`);
          showToast(res.message || "Đã xóa chương học!", "success");
          await ensureSubjects(true);
          renderSubjects(container, navigate);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

function openSubjectFormModal(existing, onSaved) {
  const isEdit = Boolean(existing);
  openModal({
    title: isEdit ? "Chỉnh sửa môn học" : "Thêm môn học mới",
    bodyHtml: `
      <form id="subject-form">
        <div class="form-group">
          <label class="form-label">Mã học phần (tùy chọn)</label>
          <input
            type="text"
            class="form-control"
            id="sf-code"
            placeholder="VD: INT1340, BAS1150..."
            value="${esc(existing?.subject_code || "")}"
            style="text-transform:uppercase;"
          />
        </div>
        <div class="form-group">
          <label class="form-label">Tên môn học <span style="color:var(--danger)">*</span></label>
          <input
            type="text"
            class="form-control"
            id="sf-name"
            placeholder="VD: Nhập môn Công nghệ Phần mềm"
            value="${esc(existing?.subject_name || "")}"
            required
          />
        </div>
      </form>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="sf-cancel">Hủy</button>
      <button class="btn btn-primary" id="sf-save">
        <i class="fa-solid fa-floppy-disk"></i> ${isEdit ? "Lưu thay đổi" : "Tạo môn học"}
      </button>
    `,
  });

  document.getElementById("sf-cancel")?.addEventListener("click", closeModal);
  document.getElementById("sf-save")?.addEventListener("click", async () => {
    const subject_code = document
      .getElementById("sf-code")
      .value.trim()
      .toUpperCase();
    const subject_name = document.getElementById("sf-name").value.trim();
    if (!subject_name) {
      showToast("Vui lòng nhập tên môn học.", "warning");
      return;
    }
    try {
      const payload = { subject_name, subject_code: subject_code || null };
      const res = isEdit
        ? await api.put(`/subjects/${existing.subject_id}`, payload)
        : await api.post("/subjects", payload);
      showToast(res.message || "Lưu môn học thành công!", "success");
      await ensureSubjects(true);
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

function openChapterFormModal(subject, existing, onSaved) {
  const isEdit = Boolean(existing);
  const nextDefaultOrder = (subject.chapters?.length || 0) + 1;
  openModal({
    title: isEdit
      ? `Chỉnh sửa chương – ${esc(subject.subject_name)}`
      : `Thêm chương mới – ${esc(subject.subject_name)}`,
    bodyHtml: `
      <form id="chapter-form">
        <div class="form-group">
          <label class="form-label">Thứ tự chương</label>
          <input
            type="number"
            min="1"
            class="form-control"
            id="chf-order"
            value="${existing?.chapter_order ?? nextDefaultOrder}"
          />
        </div>
        <div class="form-group">
          <label class="form-label">Tên chương kiến thức <span style="color:var(--danger)">*</span></label>
          <input
            type="text"
            class="form-control"
            id="chf-name"
            placeholder="VD: Chương 1: Tổng quan & Mô hình quy trình"
            value="${esc(existing?.chapter_name || "")}"
            required
          />
        </div>
      </form>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="chf-cancel">Hủy</button>
      <button class="btn btn-primary" id="chf-save">
        <i class="fa-solid fa-floppy-disk"></i> ${isEdit ? "Lưu thay đổi" : "Thêm chương"}
      </button>
    `,
  });

  document.getElementById("chf-cancel")?.addEventListener("click", closeModal);
  document.getElementById("chf-save")?.addEventListener("click", async () => {
    const chapter_name = document.getElementById("chf-name").value.trim();
    const chapter_order =
      Number(document.getElementById("chf-order").value) || nextDefaultOrder;
    if (!chapter_name) {
      showToast("Vui lòng nhập tên chương.", "warning");
      return;
    }
    try {
      const payload = { chapter_name, chapter_order };
      const res = isEdit
        ? await api.put(
            `/subjects/${subject.subject_id}/chapters/${existing.chapter_id}`,
            payload,
          )
        : await api.post(`/subjects/${subject.subject_id}/chapters`, payload);
      showToast(res.message || "Lưu chương học thành công!", "success");
      await ensureSubjects(true);
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

// ============================================================================
// 3. NGÂN HÀNG CÂU HỎI (BM08 / BM09)
// ============================================================================
async function renderQuestions(container) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải ngân hàng câu hỏi...</p></div>`;
  try {
    const subjects = await ensureSubjects();
    const qs = new URLSearchParams({
      subject_id: qFilter.subject_id,
      chapter_id: qFilter.chapter_id,
      difficulty: qFilter.difficulty,
      difficulty_level: qFilter.difficulty,
      search: qFilter.search,
    });
    const res = await api.get(`/questions?${qs.toString()}`);
    const questions = res.questions || [];

    const selectedSubj = subjects.find(
      (s) => String(s.subject_id) === String(qFilter.subject_id),
    );
    const chapters = selectedSubj ? selectedSubj.chapters || [] : [];

    container.innerHTML = `
      <div class="toolbar">
        <div class="filter-group">
          <input type="text" class="form-control" id="q-search" placeholder="Tìm nội dung hoặc mã #Q1001..." value="${esc(
            qFilter.search,
          )}" />
          <div id="q-subj-picker"></div>
          <select class="form-control" id="q-chap" ${chapters.length === 0 ? "disabled" : ""}>
            <option value="ALL">Tất cả chương</option>
            ${chapters
              .map(
                (ch) =>
                  `<option value="${ch.chapter_id}" ${
                    String(qFilter.chapter_id) === String(ch.chapter_id)
                      ? "selected"
                      : ""
                  }>${esc(ch.chapter_name)}</option>`,
              )
              .join("")}
          </select>
          <select class="form-control" id="q-diff">
            <option value="ALL" ${qFilter.difficulty === "ALL" ? "selected" : ""}>Mọi độ khó</option>
            <option value="Easy" ${qFilter.difficulty === "Easy" ? "selected" : ""}>Dễ</option>
            <option value="Medium" ${qFilter.difficulty === "Medium" ? "selected" : ""}>Trung bình</option>
            <option value="Hard" ${qFilter.difficulty === "Hard" ? "selected" : ""}>Khó</option>
          </select>
        </div>
        <button class="btn btn-primary" id="btn-add-question">
          <i class="fa-solid fa-plus"></i> Thêm câu hỏi mới
        </button>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title"><i class="fa-solid fa-database" style="color:var(--primary)"></i> Danh sách câu hỏi (${
            questions.length
          })</div>
        </div>
        ${
          questions.length === 0
            ? `<div class="empty-state"><i class="fa-regular fa-circle-question"></i><h3>Không tìm thấy câu hỏi nào</h3><p>Hãy thay đổi bộ lọc hoặc bấm "Thêm câu hỏi mới".</p></div>`
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mã</th>
                      <th>Nội dung câu hỏi & Đáp án đúng</th>
                      <th>Môn / Chương</th>
                      <th>Độ khó</th>
                      <th>Loại</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${questions
                      .map((q) => {
                        const correctList = (q.answers || [])
                          .filter((a) => a.is_correct)
                          .map((a) => a.content);
                        return `
                          <tr>
                            <td>
                              <strong>${esc(q.display_code)}</strong>
                              ${
                                q.is_locked_by_attempt
                                  ? `<div title="Đã có SV làm bài, đáp án đúng được khóa"><i class="fa-solid fa-lock" style="color:var(--warning); font-size:12px;"></i></div>`
                                  : ""
                              }
                            </td>
                            <td style="max-width:440px;">
                              <div style="font-weight:600; margin-bottom:4px;">${esc(q.content)}</div>
                              <div style="font-size:12px; color:var(--success);">
                                <i class="fa-solid fa-check"></i> ${esc(correctList.join(" | "))}
                              </div>
                            </td>
                            <td style="font-size:12.5px;">
                              <strong>${esc(q.subject_name)}</strong><br/>
                              <span style="color:var(--text-muted);">${esc(q.chapter_name)}</span>
                            </td>
                            <td>${diffBadge(q.difficulty_level)}</td>
                            <td>
                              ${
                                q.question_type === "multiple"
                                  ? `<span class="badge badge-info">Nhiều ĐA</span>`
                                  : `<span class="badge badge-muted">1 ĐA</span>`
                              }
                            </td>
                            <td>
                              <div style="display:flex; gap:6px;">
                                <button class="btn btn-secondary btn-sm" data-edit-q="${q.question_id}" title="Sửa câu hỏi">
                                  <i class="fa-solid fa-pen"></i>
                                </button>
                                <button class="btn btn-danger btn-sm" data-del-q="${q.question_id}" title="Xóa câu hỏi">
                                  <i class="fa-solid fa-trash"></i>
                                </button>
                              </div>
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

    document.getElementById("q-search")?.addEventListener("change", (e) => {
      qFilter.search = e.target.value.trim();
      renderQuestions(container);
    });
    mountSubjectPicker({
      mountEl: document.getElementById("q-subj-picker"),
      hiddenInputId: "q-subj",
      subjects,
      value: String(qFilter.subject_id || "ALL"),
      allowAll: true,
      allLabel: "Tất cả môn học",
      placeholder: "Tìm theo tên môn, mã môn...",
      minWidth: "270px",
      onChange: (val) => {
        qFilter.subject_id = val;
        qFilter.chapter_id = "ALL";
        renderQuestions(container);
      },
    });
    document.getElementById("q-chap")?.addEventListener("change", (e) => {
      qFilter.chapter_id = e.target.value;
      renderQuestions(container);
    });
    document.getElementById("q-diff")?.addEventListener("change", (e) => {
      qFilter.difficulty = e.target.value;
      renderQuestions(container);
    });

    document
      .getElementById("btn-add-question")
      ?.addEventListener("click", () => {
        openQuestionModal(null, subjects, () => renderQuestions(container));
      });

    document.querySelectorAll("[data-edit-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = questions.find(
          (x) => x.question_id === Number(btn.getAttribute("data-edit-q")),
        );
        openQuestionModal(q, subjects, () => renderQuestions(container));
      });
    });

    document.querySelectorAll("[data-del-q]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const qId = Number(btn.getAttribute("data-del-q"));
        const ok = await confirmDialog({
          title: "Xóa câu hỏi",
          message: "Bạn có chắc muốn xóa câu hỏi này khỏi ngân hàng?",
          confirmText: "Xóa câu hỏi",
        });
        if (!ok) return;
        try {
          const r = await api.del(`/questions/${qId}`);
          showToast(r.message, "success");
          renderQuestions(container);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

function openQuestionModal(existing, subjects, onSaved) {
  const isEdit = Boolean(existing);
  const locked = Boolean(existing?.is_locked_by_attempt);
  let selectedSubjId = existing?.subject_id || subjects[0]?.subject_id;
  let answersState = existing?.answers?.length
    ? existing.answers.map((a) => ({
        answer_id: a.answer_id,
        content: a.content,
        is_correct: Boolean(a.is_correct),
      }))
    : [
        { content: "", is_correct: true },
        { content: "", is_correct: false },
        { content: "", is_correct: false },
        { content: "", is_correct: false },
      ];

  function renderAnswersList() {
    const host = document.getElementById("qm-answers-host");
    if (!host) return;
    host.innerHTML = answersState
      .map(
        (a, idx) => `
        <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
          <input type="checkbox" class="qm-ans-chk" data-idx="${idx}" ${
            a.is_correct ? "checked" : ""
          } ${locked ? "disabled" : ""} style="width:18px; height:18px; accent-color:var(--success); cursor:pointer;" title="Đánh dấu đáp án đúng" />
          <span class="badge badge-muted">${String.fromCharCode(65 + idx)}</span>
          <input type="text" class="form-control qm-ans-txt" data-idx="${idx}" value="${esc(
            a.content,
          )}" placeholder="Nhập nội dung phương án ${String.fromCharCode(65 + idx)}..." />
          ${
            !locked && answersState.length > 2
              ? `<button type="button" class="btn btn-ghost btn-sm qm-ans-del" data-idx="${idx}"><i class="fa-solid fa-trash" style="color:var(--danger)"></i></button>`
              : ""
          }
        </div>
      `,
      )
      .join("");

    host.querySelectorAll(".qm-ans-chk").forEach((chk) => {
      chk.addEventListener("change", (e) => {
        answersState[Number(e.target.dataset.idx)].is_correct =
          e.target.checked;
      });
    });
    host.querySelectorAll(".qm-ans-txt").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        answersState[Number(e.target.dataset.idx)].content = e.target.value;
      });
    });
    host.querySelectorAll(".qm-ans-del").forEach((btn) => {
      btn.addEventListener("click", () => {
        answersState.splice(Number(btn.dataset.idx), 1);
        renderAnswersList();
      });
    });
  }

  function populateChapters(subjId, preselectChapId) {
    const subj = store.subjects.find(
      (s) => Number(s.subject_id) === Number(subjId),
    );
    const chaps = subj?.chapters || [];
    const sel = document.getElementById("qm-chapter");
    if (!sel) return;
    sel.innerHTML = chaps
      .map(
        (ch) =>
          `<option value="${ch.chapter_id}" ${
            Number(preselectChapId) === Number(ch.chapter_id) ? "selected" : ""
          }>${esc(ch.chapter_name)}</option>`,
      )
      .join("");
  }

  openModal({
    title: isEdit
      ? `Cập nhật câu hỏi ${esc(existing.display_code)} (BM09)`
      : "Thêm câu hỏi mới (BM08)",
    size: "lg",
    bodyHtml: `
      ${
        locked
          ? `<div class="alert-box alert-warning"><i class="fa-solid fa-lock"></i> Câu hỏi này đã có sinh viên làm bài. Bạn chỉ có thể sửa lời văn câu hỏi, giải thích hoặc nội dung câu chữ của phương án; không thể đổi đáp án đúng hoặc thêm/xóa phương án.</div>`
          : ""
      }
      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label">Môn học *</label>
          <div id="qm-subject-picker"></div>
        </div>
        <div class="form-group">
          <label class="form-label" style="display:flex; justify-content:space-between;">
            <span>Chương học *</span>
            <a href="#" id="qm-add-chap-link" style="font-size:12px;">+ Thêm chương</a>
          </label>
          <select class="form-control" id="qm-chapter"></select>
        </div>
        <div class="form-group">
          <label class="form-label">Mức độ *</label>
          <select class="form-control" id="qm-diff">
            <option value="Easy" ${existing?.difficulty_level === "Easy" ? "selected" : ""}>Dễ</option>
            <option value="Medium" ${
              !existing || existing?.difficulty_level === "Medium"
                ? "selected"
                : ""
            }>Trung bình</option>
            <option value="Hard" ${existing?.difficulty_level === "Hard" ? "selected" : ""}>Khó</option>
          </select>
        </div>
      </div>

      <div id="qm-inline-chap-box" style="display:none; background:var(--bg); padding:10px 12px; border-radius:10px; margin-bottom:14px;">
        <div style="display:flex; gap:8px;">
          <input type="text" class="form-control" id="qm-new-chap-name" placeholder="Nhập tên chương mới (VD: Chương 4: Kiểm thử phần mềm)" />
          <button type="button" class="btn btn-primary btn-sm" id="qm-save-chap-btn">Lưu chương</button>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Nội dung câu hỏi *</label>
        <textarea class="form-control" id="qm-content" rows="3" placeholder="Nhập nội dung câu hỏi trắc nghiệm...">${esc(
          existing?.content || "",
        )}</textarea>
      </div>

      <div class="form-group">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <label class="form-label" style="margin:0;">Các phương án trả lời * <small style="color:var(--text-muted); font-weight:400;">(Tích chọn 1 hoặc nhiều đáp án đúng)</small></label>
          ${
            !locked
              ? `<button type="button" class="btn btn-secondary btn-sm" id="qm-add-ans"><i class="fa-solid fa-plus"></i> Thêm phương án</button>`
              : ""
          }
        </div>
        <div id="qm-answers-host"></div>
      </div>

      <div class="form-group">
        <label class="form-label">Lời giải thích đáp án (tùy chọn – hiển thị khi sinh viên xem lại bài)</label>
        <textarea class="form-control" id="qm-expl" rows="2" placeholder="Giải thích ngắn gọn vì sao đáp án đúng...">${esc(
          existing?.explanation || "",
        )}</textarea>
      </div>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="qm-cancel">Hủy</button>
      <button class="btn btn-primary" id="qm-save">
        <i class="fa-solid fa-floppy-disk"></i> ${isEdit ? "Cập nhật câu hỏi" : "Lưu câu hỏi"}
      </button>
    `,
  });

  populateChapters(selectedSubjId, existing?.chapter_id);
  renderAnswersList();

  const qmSubjectPicker = mountSubjectPicker({
    mountEl: document.getElementById("qm-subject-picker"),
    hiddenInputId: "qm-subject",
    subjects,
    value: selectedSubjId != null ? String(selectedSubjId) : "",
    allowAll: false,
    placeholder: "Tìm theo tên môn, mã môn...",
    fullWidth: true,
    required: true,
    onChange: (val) => {
      selectedSubjId = Number(val);
      populateChapters(selectedSubjId, null);
    },
  });

  document
    .getElementById("qm-add-chap-link")
    ?.addEventListener("click", (e) => {
      e.preventDefault();
      const box = document.getElementById("qm-inline-chap-box");
      box.style.display = box.style.display === "none" ? "block" : "none";
    });

  document
    .getElementById("qm-save-chap-btn")
    ?.addEventListener("click", async () => {
      if (!selectedSubjId) {
        return showToast("Vui lòng chọn môn học.", "warning");
      }
      const name = document.getElementById("qm-new-chap-name").value.trim();
      if (!name) return showToast("Vui lòng nhập tên chương.", "warning");
      try {
        const r = await api.post(`/subjects/${selectedSubjId}/chapters`, {
          chapter_name: name,
        });
        await ensureSubjects(true);
        populateChapters(selectedSubjId, r.chapter.chapter_id);
        document.getElementById("qm-new-chap-name").value = "";
        document.getElementById("qm-inline-chap-box").style.display = "none";
        showToast(r.message, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  document.getElementById("qm-add-ans")?.addEventListener("click", () => {
    if (answersState.length >= 6) {
      return showToast("Tối đa 6 phương án cho mỗi câu hỏi.", "warning");
    }
    answersState.push({ content: "", is_correct: false });
    renderAnswersList();
  });

  document.getElementById("qm-cancel")?.addEventListener("click", () => {
    qmSubjectPicker?.close();
    closeModal();
  });
  document.getElementById("qm-save")?.addEventListener("click", async () => {
    if (!selectedSubjId) {
      showToast("Vui lòng chọn môn học.", "warning");
      return;
    }
    const payload = {
      chapter_id: Number(document.getElementById("qm-chapter").value),
      difficulty_level: document.getElementById("qm-diff").value,
      content: document.getElementById("qm-content").value.trim(),
      explanation: document.getElementById("qm-expl").value.trim(),
      answers: answersState,
    };
    try {
      const r = isEdit
        ? await api.put(`/questions/${existing.question_id}`, payload)
        : await api.post("/questions", payload);
      showToast(r.message, "success");
      qmSubjectPicker?.close();
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

// ============================================================================
// 4. QUẢN LÝ ĐỀ THI (BM10 – THỦ CÔNG & TỰ ĐỘNG THEO MA TRẬN + XEM TRƯỚC/ĐỔI CÂU)
// ============================================================================
async function renderExams(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải danh sách đề thi...</p></div>`;
  try {
    const [subjects, exRes] = await Promise.all([
      ensureSubjects(),
      api.get("/exams"),
    ]);
    const exams = exRes.exams || [];

    container.innerHTML = `
      <div class="toolbar">
        <div class="card-title"><i class="fa-solid fa-file-lines" style="color:var(--primary)"></i> Kho đề thi (${exams.length})</div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button class="btn btn-secondary" id="btn-manual-exam">
            <i class="fa-solid fa-hand-pointer"></i> Tạo đề Thủ công
          </button>
          <button class="btn btn-primary" id="btn-auto-exam">
            <i class="fa-solid fa-wand-magic-sparkles"></i> Sinh đề Tự động (Ma trận)
          </button>
        </div>
      </div>

      <div class="card">
        ${
          exams.length === 0
            ? `<div class="empty-state"><i class="fa-regular fa-file-lines"></i><h3>Chưa có đề thi nào</h3><p>Hãy tạo đề thủ công hoặc sinh đề tự động từ ngân hàng câu hỏi.</p></div>`
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mã đề</th>
                      <th>Tên đề thi</th>
                      <th>Môn học</th>
                      <th>Số câu</th>
                      <th>Thời lượng</th>
                      <th>Đã giao / Lượt thi</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${exams
                      .map(
                        (e) => `
                      <tr>
                        <td><span class="badge badge-primary">${esc(e.exam_code)}</span></td>
                        <td><strong>${esc(e.exam_name)}</strong></td>
                        <td>${esc(e.subject_name)}</td>
                        <td><strong>${e.question_count}</strong> câu</td>
                        <td>${e.duration_minutes} phút</td>
                        <td>${e.assignment_count} lớp • ${e.attempt_count} lượt</td>
                        <td>
                          <div style="display:flex; gap:6px;">
                            <button class="btn btn-secondary btn-sm" data-view-exam="${e.exam_id}">
                              <i class="fa-solid fa-eye"></i> Xem đề
                            </button>
                            <button class="btn btn-danger btn-sm" data-del-exam="${e.exam_id}">
                              <i class="fa-solid fa-trash"></i>
                            </button>
                          </div>
                        </td>
                      </tr>
                    `,
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    document
      .getElementById("btn-manual-exam")
      ?.addEventListener("click", () => {
        openManualExamModal(subjects, () => renderExams(container, navigate));
      });
    document.getElementById("btn-auto-exam")?.addEventListener("click", () => {
      openAutoExamModal(subjects, () => renderExams(container, navigate));
    });

    document.querySelectorAll("[data-view-exam]").forEach((btn) => {
      btn.addEventListener("click", () =>
        openExamPreviewModal(Number(btn.getAttribute("data-view-exam"))),
      );
    });

    document.querySelectorAll("[data-del-exam]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const examId = Number(btn.getAttribute("data-del-exam"));
        const ok = await confirmDialog({
          title: "Xóa đề thi",
          message: "Bạn có chắc chắn muốn xóa đề thi này không?",
          confirmText: "Xóa đề thi",
        });
        if (!ok) return;
        try {
          const r = await api.del(`/exams/${examId}`);
          showToast(r.message, "success");
          renderExams(container, navigate);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

async function openExamPreviewModal(examId) {
  openModal({
    title: "Đang tải chi tiết đề thi...",
    size: "lg",
    bodyHtml: `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i></div>`,
  });
  try {
    const data = await api.get(`/exams/${examId}`);
    const e = data.exam;
    const qs = data.questions || [];
    openModal({
      title: `${esc(e.exam_code)} – ${esc(e.exam_name)} (${qs.length} câu • ${e.duration_minutes} phút)`,
      size: "lg",
      bodyHtml: qs
        .map(
          (q, idx) => `
          <div style="padding:12px 14px; border:1px solid var(--border); border-radius:12px; margin-bottom:10px;">
            <div style="display:flex; gap:8px; align-items:center; margin-bottom:6px; flex-wrap:wrap;">
              <strong>Câu ${idx + 1} (${esc(q.display_code)})</strong>
              ${diffBadge(q.difficulty_level)}
              <span class="badge badge-muted">${esc(q.chapter_name)}</span>
            </div>
            <div style="font-weight:600; margin-bottom:6px;">${esc(q.content)}</div>
            <ul style="list-style:none; font-size:13.5px;">
              ${q.answers
                .map(
                  (a, i) => `
                <li style="padding:2px 0; color:${a.is_correct ? "var(--success)" : "var(--text)"}; font-weight:${
                  a.is_correct ? "700" : "400"
                };">
                  ${String.fromCharCode(65 + i)}. ${esc(a.content)} ${
                    a.is_correct ? `<i class="fa-solid fa-check"></i>` : ""
                  }
                </li>
              `,
                )
                .join("")}
            </ul>
          </div>
        `,
        )
        .join(""),
      footerHtml: `<button class="btn btn-primary" id="ep-close">Đóng</button>`,
    });
    document.getElementById("ep-close")?.addEventListener("click", closeModal);
  } catch (err) {
    closeModal();
    showToast(err.message, "error");
  }
}

async function openManualExamModal(subjects, onSaved) {
  let selectedSubj = subjects[0]?.subject_id;
  let picked = new Set();
  let pool = [];

  openModal({
    title: "Tạo đề thi Thủ công (BM10)",
    size: "lg",
    bodyHtml: `
      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label">Tên đề thi *</label>
          <input type="text" class="form-control" id="me-name" placeholder="VD: Kiểm tra Chương 1 & 2" />
        </div>
        <div class="form-group">
          <label class="form-label">Môn học *</label>
          <div id="me-subj-picker"></div>
        </div>
        <div class="form-group">
          <label class="form-label">Thời lượng (phút) *</label>
          <input type="number" class="form-control" id="me-dur" value="30" min="5" max="300" />
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <strong>Chọn câu hỏi từ ngân hàng:</strong>
        <span class="badge badge-primary" id="me-picked-badge">Đã chọn: 0 câu</span>
      </div>
      <div id="me-pool-list" style="max-height:340px; overflow-y:auto; border:1px solid var(--border); border-radius:12px; padding:10px;"></div>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="me-cancel">Hủy</button>
      <button class="btn btn-primary" id="me-save"><i class="fa-solid fa-floppy-disk"></i> Lưu đề thi</button>
    `,
  });

  async function loadPool() {
    const host = document.getElementById("me-pool-list");
    if (!selectedSubj) {
      pool = [];
      picked = new Set();
      document.getElementById("me-picked-badge").textContent = "Đã chọn: 0 câu";
      host.innerHTML = `<div class="empty-state" style="padding:20px;">Vui lòng chọn môn học.</div>`;
      return;
    }
    host.innerHTML = `<div class="empty-state" style="padding:20px;"><i class="fa-solid fa-spinner fa-spin"></i></div>`;
    const res = await api.get(`/questions?subject_id=${selectedSubj}`);
    pool = res.questions || [];
    picked = new Set();
    document.getElementById("me-picked-badge").textContent = "Đã chọn: 0 câu";

    if (!pool.length) {
      host.innerHTML = `<div class="empty-state" style="padding:20px;">Môn học này chưa có câu hỏi nào.</div>`;
      return;
    }

    host.innerHTML = pool
      .map(
        (q) => `
        <label style="display:flex; gap:10px; align-items:flex-start; padding:9px 10px; border-bottom:1px solid var(--border); cursor:pointer;">
          <input type="checkbox" class="me-q-chk" value="${q.question_id}" style="margin-top:4px; accent-color:var(--primary);" />
          <div style="flex:1;">
            <div style="font-size:13.5px; font-weight:600;">${esc(q.display_code)} – ${esc(q.content)}</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${diffBadge(
              q.difficulty_level,
            )} ${esc(q.chapter_name)}</div>
          </div>
        </label>
      `,
      )
      .join("");

    host.querySelectorAll(".me-q-chk").forEach((chk) => {
      chk.addEventListener("change", (e) => {
        const id = Number(e.target.value);
        if (e.target.checked) picked.add(id);
        else picked.delete(id);
        document.getElementById("me-picked-badge").textContent =
          `Đã chọn: ${picked.size} câu`;
      });
    });
  }

  const meSubjPicker = mountSubjectPicker({
    mountEl: document.getElementById("me-subj-picker"),
    hiddenInputId: "me-subj",
    subjects,
    value: selectedSubj != null ? String(selectedSubj) : "",
    allowAll: false,
    placeholder: "Tìm theo tên môn, mã môn...",
    fullWidth: true,
    required: true,
    onChange: (val) => {
      selectedSubj = Number(val);
      loadPool();
    },
  });
  document.getElementById("me-cancel")?.addEventListener("click", () => {
    meSubjPicker?.close();
    closeModal();
  });
  document.getElementById("me-save")?.addEventListener("click", async () => {
    if (!selectedSubj) {
      showToast("Vui lòng chọn môn học.", "warning");
      return;
    }
    try {
      const r = await api.post("/exams/manual", {
        exam_name: document.getElementById("me-name").value.trim(),
        subject_id: selectedSubj,
        duration_minutes: Number(document.getElementById("me-dur").value),
        question_ids: [...picked],
      });
      showToast(r.message, "success");
      meSubjPicker?.close();
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  loadPool();
}

async function openAutoExamModal(subjects, onSaved) {
  let selectedSubj = subjects[0]?.subject_id;
  let previewQuestions = [];
  let selectedChapters = [];

  openModal({
    title: "Sinh đề thi Tự động theo Ma trận (BM10)",
    size: "lg",
    bodyHtml: `
      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label">Tên đề thi *</label>
          <input type="text" class="form-control" id="ae-name" placeholder="VD: Đề thi Giữa kỳ – Tự động" />
        </div>
        <div class="form-group">
          <label class="form-label">Môn học *</label>
          <div id="ae-subj-picker"></div>
        </div>
        <div class="form-group">
          <label class="form-label">Thời lượng (phút) *</label>
          <input type="number" class="form-control" id="ae-dur" value="45" min="5" max="300" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Phạm vi chương học <small style="color:var(--text-muted); font-weight:400;">(Bỏ chọn tất cả = lấy toàn môn)</small></label>
        <div id="ae-chapters-box" style="display:flex; gap:8px; flex-wrap:wrap;"></div>
      </div>

      <div class="form-row-3" style="background:var(--bg); padding:14px; border-radius:12px; margin-bottom:14px;">
        <div class="form-group" style="margin:0;">
          <label class="form-label">Số câu Dễ (<span id="ae-avail-easy">0</span> sẵn có)</label>
          <input type="number" class="form-control" id="ae-easy" value="3" min="0" />
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label">Số câu Trung bình (<span id="ae-avail-med">0</span> sẵn có)</label>
          <input type="number" class="form-control" id="ae-med" value="4" min="0" />
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label">Số câu Khó (<span id="ae-avail-hard">0</span> sẵn có)</label>
          <input type="number" class="form-control" id="ae-hard" value="2" min="0" />
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <button type="button" class="btn btn-secondary" id="ae-preview-btn">
          <i class="fa-solid fa-dice"></i> Xem trước & Bốc câu hỏi ngẫu nhiên
        </button>
        <span id="ae-preview-summary" style="font-size:13px; color:var(--text-muted);">Bấm "Xem trước" để kiểm tra hoặc đổi từng câu trước khi lưu.</span>
      </div>

      <div id="ae-preview-host" style="max-height:280px; overflow-y:auto;"></div>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="ae-cancel">Hủy</button>
      <button class="btn btn-primary" id="ae-save"><i class="fa-solid fa-floppy-disk"></i> Lưu đề thi</button>
    `,
  });

  async function refreshPoolStats() {
    if (!selectedSubj) {
      document.getElementById("ae-avail-easy").textContent = "0";
      document.getElementById("ae-avail-med").textContent = "0";
      document.getElementById("ae-avail-hard").textContent = "0";
      return;
    }
    const qs = `subject_id=${selectedSubj}&chapter_ids=${selectedChapters.join(",")}`;
    const st = await api.get(`/exams/pool-stats?${qs}`);
    document.getElementById("ae-avail-easy").textContent = st.counts.Easy;
    document.getElementById("ae-avail-med").textContent = st.counts.Medium;
    document.getElementById("ae-avail-hard").textContent = st.counts.Hard;
  }

  function renderChapters() {
    const subj = subjects.find(
      (s) => Number(s.subject_id) === Number(selectedSubj),
    );
    const chaps = subj?.chapters || [];
    selectedChapters = [];
    const box = document.getElementById("ae-chapters-box");
    box.innerHTML = chaps
      .map(
        (ch) => `
        <label class="badge badge-muted" style="cursor:pointer; padding:6px 10px;">
          <input type="checkbox" class="ae-chap-chk" value="${ch.chapter_id}" style="margin-right:4px;" />
          ${esc(ch.chapter_name)}
        </label>
      `,
      )
      .join("");
    box.querySelectorAll(".ae-chap-chk").forEach((chk) => {
      chk.addEventListener("change", () => {
        selectedChapters = [
          ...box.querySelectorAll(".ae-chap-chk:checked"),
        ].map((c) => Number(c.value));
        refreshPoolStats();
      });
    });
    refreshPoolStats();
  }

  function renderPreviewList() {
    const host = document.getElementById("ae-preview-host");
    const sum = document.getElementById("ae-preview-summary");
    if (!previewQuestions.length) {
      host.innerHTML = "";
      sum.textContent =
        'Bấm "Xem trước" để kiểm tra hoặc đổi từng câu trước khi lưu.';
      return;
    }
    sum.innerHTML = `<strong style="color:var(--primary)">Đã chọn ${previewQuestions.length} câu hỏi</strong> – có thể bấm "Đổi câu" từng dòng`;
    host.innerHTML = previewQuestions
      .map(
        (q, idx) => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; margin-bottom:8px;">
          <div style="flex:1;">
            <div style="font-size:13.5px; font-weight:600;">Câu ${idx + 1} (${esc(
              q.display_code,
            )}): ${esc(q.content)}</div>
            <div style="font-size:12px; margin-top:3px;">${diffBadge(
              q.difficulty_level,
            )} <span class="badge badge-muted">${esc(q.chapter_name)}</span></div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm ae-swap-btn" data-idx="${idx}">
            <i class="fa-solid fa-arrows-rotate"></i> Đổi câu
          </button>
        </div>
      `,
      )
      .join("");

    host.querySelectorAll(".ae-swap-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.idx);
        const cur = previewQuestions[idx];
        try {
          const r = await api.post("/exams/swap-question", {
            subject_id: selectedSubj,
            chapter_ids: selectedChapters,
            difficulty_level: cur.difficulty_level,
            exclude_ids: previewQuestions.map((x) => x.question_id),
          });
          previewQuestions[idx] = r.question;
          renderPreviewList();
          showToast(
            `Đã đổi Câu ${idx + 1} sang ${r.question.display_code}`,
            "success",
          );
        } catch (err) {
          showToast(err.message, "warning");
        }
      });
    });
  }

  const aeSubjPicker = mountSubjectPicker({
    mountEl: document.getElementById("ae-subj-picker"),
    hiddenInputId: "ae-subj",
    subjects,
    value: selectedSubj != null ? String(selectedSubj) : "",
    allowAll: false,
    placeholder: "Tìm theo tên môn, mã môn...",
    fullWidth: true,
    required: true,
    onChange: (val) => {
      selectedSubj = Number(val);
      previewQuestions = [];
      renderChapters();
      renderPreviewList();
    },
  });

  document
    .getElementById("ae-preview-btn")
    ?.addEventListener("click", async () => {
      if (!selectedSubj) {
        showToast("Vui lòng chọn môn học.", "warning");
        return;
      }
      try {
        const r = await api.post("/exams/auto-preview", {
          subject_id: selectedSubj,
          chapter_ids: selectedChapters,
          easy_count: Number(document.getElementById("ae-easy").value),
          medium_count: Number(document.getElementById("ae-med").value),
          hard_count: Number(document.getElementById("ae-hard").value),
        });
        previewQuestions = r.questions || [];
        renderPreviewList();
        showToast(
          `Đã sinh xem trước ${previewQuestions.length} câu hỏi.`,
          "success",
        );
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  document.getElementById("ae-cancel")?.addEventListener("click", () => {
    aeSubjPicker?.close();
    closeModal();
  });
  document.getElementById("ae-save")?.addEventListener("click", async () => {
    if (!selectedSubj) {
      showToast("Vui lòng chọn môn học.", "warning");
      return;
    }
    const payload = {
      exam_name: document.getElementById("ae-name").value.trim(),
      subject_id: selectedSubj,
      duration_minutes: Number(document.getElementById("ae-dur").value),
      chapter_ids: selectedChapters,
      easy_count: Number(document.getElementById("ae-easy").value),
      medium_count: Number(document.getElementById("ae-med").value),
      hard_count: Number(document.getElementById("ae-hard").value),
      question_ids:
        previewQuestions.length > 0
          ? previewQuestions.map((q) => q.question_id)
          : undefined,
    };
    try {
      const r = await api.post("/exams/auto", payload);
      showToast(r.message, "success");
      aeSubjPicker?.close();
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  renderChapters();
}

// ============================================================================
// 5. GIAO ĐỀ & QUẢN LÝ CA THI (BM11)
// ============================================================================
async function renderAssignments(container, navigate) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải danh sách ca thi...</p></div>`;
  try {
    const [asgRes, examRes, clsRes] = await Promise.all([
      api.get("/assignments"),
      api.get("/exams"),
      api.get("/classes"),
    ]);
    const assignments = asgRes.assignments || [];
    const exams = examRes.exams || [];
    const classes = clsRes.classes || [];

    const phaseBadge = (p) => {
      if (p === "ONGOING")
        return `<span class="badge badge-success">Đang diễn ra</span>`;
      if (p === "UPCOMING")
        return `<span class="badge badge-info">Sắp diễn ra</span>`;
      if (p === "CANCELLED")
        return `<span class="badge badge-danger">Đã hủy</span>`;
      return `<span class="badge badge-muted">Đã đóng</span>`;
    };

    container.innerHTML = `
      <div class="toolbar">
        <div class="card-title"><i class="fa-solid fa-calendar-check" style="color:var(--primary)"></i> Danh sách ca thi đã giao (${assignments.length})</div>
        <button class="btn btn-primary" id="btn-new-assignment">
          <i class="fa-solid fa-paper-plane"></i> Giao đề thi mới (BM11)
        </button>
      </div>

      <div class="card">
        ${
          assignments.length === 0
            ? `<div class="empty-state"><i class="fa-regular fa-calendar-xmark"></i><h3>Chưa có ca thi nào được giao</h3><p>Nhấn "Giao đề thi mới" để thiết lập lịch thi cho lớp.</p></div>`
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Đề thi & Lớp học</th>
                      <th>Thời gian mở – đóng</th>
                      <th>Cấu hình</th>
                      <th>Trạng thái</th>
                      <th>Tiến độ / TB</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${assignments
                      .map(
                        (a) => `
                      <tr>
                        <td>
                          <strong>${esc(a.exam_name)}</strong>
                          <div style="font-size:12.5px; color:var(--text-muted);">${esc(
                            a.class_name,
                          )} (${esc(a.join_code)})</div>
                        </td>
                        <td style="font-size:12.5px;">
                          <div>Mở: ${formatDateTime(a.start_time)}</div>
                          <div>Đóng: ${formatDateTime(a.end_time)}</div>
                        </td>
                        <td style="font-size:12px;">
                          <div>${a.duration_minutes} phút • ${a.question_count} câu</div>
                          <div style="margin-top:3px; display:flex; gap:4px; flex-wrap:wrap;">
                            ${
                              a.shuffle_questions
                                ? `<span class="badge badge-info">Trộn câu</span>`
                                : ""
                            }
                            ${
                              a.show_result_immediately
                                ? `<span class="badge badge-success">Hiện điểm ngay</span>`
                                : `<span class="badge badge-warning">Ẩn điểm</span>`
                            }
                          </div>
                        </td>
                        <td>${phaseBadge(a.computed_phase)}</td>
                        <td>
                          <strong>${a.submitted_count}/${a.total_students}</strong> SV<br/>
                          <small style="color:var(--text-muted);">TB: ${
                            a.avg_score !== null
                              ? Number(a.avg_score).toFixed(2)
                              : "—"
                          }</small>
                        </td>
                        <td>
                          <div style="display:flex; gap:6px; flex-wrap:wrap;">
                            <button class="btn btn-primary btn-sm" data-asg-stat="${a.assignment_id}" title="Thống kê">
                              <i class="fa-solid fa-chart-column"></i>
                            </button>
                            <button class="btn btn-secondary btn-sm" data-asg-edit="${a.assignment_id}" title="Cấu hình / Đóng mở">
                              <i class="fa-solid fa-sliders"></i>
                            </button>
                            <button class="btn btn-danger btn-sm" data-asg-del="${a.assignment_id}" title="Thu hồi ca thi">
                              <i class="fa-solid fa-trash"></i>
                            </button>
                          </div>
                        </td>
                      </tr>
                    `,
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    document
      .getElementById("btn-new-assignment")
      ?.addEventListener("click", () => {
        openAssignmentModal(null, exams, classes, () =>
          renderAssignments(container, navigate),
        );
      });

    document.querySelectorAll("[data-asg-stat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        statsState.assignmentId = Number(btn.getAttribute("data-asg-stat"));
        navigate("statistics");
      });
    });

    document.querySelectorAll("[data-asg-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const asg = assignments.find(
          (x) => x.assignment_id === Number(btn.getAttribute("data-asg-edit")),
        );
        openAssignmentModal(asg, exams, classes, () =>
          renderAssignments(container, navigate),
        );
      });
    });

    document.querySelectorAll("[data-asg-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-asg-del"));
        const ok = await confirmDialog({
          title: "Thu hồi ca thi",
          message:
            "Bạn có chắc muốn xóa ca thi này? (Chỉ xóa được khi chưa có sinh viên nào làm bài)",
          confirmText: "Thu hồi",
        });
        if (!ok) return;
        try {
          const r = await api.del(`/assignments/${id}`);
          showToast(r.message, "success");
          renderAssignments(container, navigate);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

function openAssignmentModal(existing, exams, classes, onSaved) {
  const isEdit = Boolean(existing);
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

  openModal({
    title: isEdit
      ? "Cập nhật cấu hình ca thi (BM11)"
      : "Giao đề thi cho lớp học (BM11)",
    bodyHtml: `
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Đề thi *</label>
          <select class="form-control" id="asg-exam" ${isEdit ? "disabled" : ""}>
            ${exams
              .map(
                (e) =>
                  `<option value="${e.exam_id}" data-dur="${e.duration_minutes}" ${
                    existing?.exam_id === e.exam_id ? "selected" : ""
                  }>${esc(e.exam_code)} – ${esc(e.exam_name)}</option>`,
              )
              .join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Lớp học áp dụng *</label>
          <select class="form-control" id="asg-class" ${isEdit ? "disabled" : ""}>
            ${classes
              .map(
                (c) =>
                  `<option value="${c.class_id}" ${
                    existing?.class_id === c.class_id ? "selected" : ""
                  }>${esc(c.class_name)} (${esc(c.join_code)})</option>`,
              )
              .join("")}
          </select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Thời gian mở đề *</label>
          <input type="datetime-local" class="form-control" id="asg-start" value="${toLocalDateTimeInput(
            existing?.start_time || now,
          )}" />
        </div>
        <div class="form-group">
          <label class="form-label">Thời gian đóng đề *</label>
          <input type="datetime-local" class="form-control" id="asg-end" value="${toLocalDateTimeInput(
            existing?.end_time || nextWeek,
          )}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Thời lượng làm bài (phút) *</label>
          <input type="number" class="form-control" id="asg-dur" value="${
            existing?.duration_minutes || exams[0]?.duration_minutes || 30
          }" min="1" max="300" />
        </div>
        ${
          isEdit
            ? `
          <div class="form-group">
            <label class="form-label">Trạng thái ca thi</label>
            <select class="form-control" id="asg-status">
              <option value="OPEN" ${existing.status === "OPEN" ? "selected" : ""}>Đang mở (OPEN)</option>
              <option value="CLOSED" ${existing.status === "CLOSED" ? "selected" : ""}>Đóng ca thi (CLOSED)</option>
              <option value="CANCELLED" ${existing.status === "CANCELLED" ? "selected" : ""}>Hủy ca thi (CANCELLED)</option>
            </select>
          </div>
        `
            : "<div></div>"
        }
      </div>

      <label class="switch-row">
        <div>
          <strong>Trộn thứ tự câu hỏi cho từng sinh viên</strong>
          <div style="font-size:12.5px; color:var(--text-muted);">Thứ tự cố định theo từng lượt thi nên tải lại trang (F5) không bị xáo lại.</div>
        </div>
        <input type="checkbox" id="asg-shuffle" ${
          existing ? (existing.shuffle_questions ? "checked" : "") : "checked"
        } />
      </label>

      <label class="switch-row">
        <div>
          <strong>Cho phép xem điểm & đáp án ngay sau khi nộp bài</strong>
          <div style="font-size:12.5px; color:var(--text-muted);">Tắt tùy chọn này nếu bạn muốn bảo mật đáp án cho đến khi kết thúc đợt thi.</div>
        </div>
        <input type="checkbox" id="asg-show-res" ${
          existing
            ? existing.show_result_immediately
              ? "checked"
              : ""
            : "checked"
        } />
      </label>
    `,
    footerHtml: `
      <button class="btn btn-secondary" id="asg-cancel">Hủy</button>
      <button class="btn btn-primary" id="asg-save">
        <i class="fa-solid fa-floppy-disk"></i> ${isEdit ? "Lưu cấu hình" : "Xác nhận giao đề"}
      </button>
    `,
  });

  if (!isEdit) {
    document.getElementById("asg-exam")?.addEventListener("change", (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt?.dataset.dur) {
        document.getElementById("asg-dur").value = opt.dataset.dur;
      }
    });
  }

  document.getElementById("asg-cancel")?.addEventListener("click", closeModal);
  document.getElementById("asg-save")?.addEventListener("click", async () => {
    const rawStart = document.getElementById("asg-start").value;
    const rawEnd = document.getElementById("asg-end").value;
    if (!rawStart || !rawEnd) {
      showToast("Vui lòng chọn đầy đủ thời gian mở và đóng đề.", "error");
      return;
    }
    const startDate = new Date(rawStart);
    const endDate = new Date(rawEnd);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      showToast("Định dạng thời gian mở/đóng đề không hợp lệ.", "error");
      return;
    }
    if (endDate <= startDate) {
      showToast("Thời gian đóng đề phải diễn ra sau thời gian mở đề.", "error");
      return;
    }
    const payload = {
      exam_id: Number(document.getElementById("asg-exam").value),
      class_id: Number(document.getElementById("asg-class").value),
      start_time: startDate.toISOString(),
      end_time: endDate.toISOString(),
      duration_minutes: Number(document.getElementById("asg-dur").value),
      shuffle_questions: document.getElementById("asg-shuffle").checked,
      show_result_immediately: document.getElementById("asg-show-res").checked,
      status: isEdit ? document.getElementById("asg-status").value : "OPEN",
    };
    try {
      const r = isEdit
        ? await api.put(`/assignments/${existing.assignment_id}`, payload)
        : await api.post("/assignments", payload);
      showToast(r.message, "success");
      closeModal();
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

// ============================================================================
// 6. THỐNG KÊ, PHỔ ĐIỂM, PHÂN TÍCH CÂU HỎI & XUẤT EXCEL / PDF (BM14)
// ============================================================================
async function renderStatistics(container) {
  container.innerHTML = `<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i><p>Đang tải báo cáo thống kê...</p></div>`;
  try {
    const asgRes = await api.get("/assignments");
    const assignments = (asgRes.assignments || []).filter(
      (a) => a.status !== "CANCELLED",
    );

    if (!assignments.length) {
      container.innerHTML = `<div class="card empty-state"><i class="fa-solid fa-chart-column"></i><h3>Chưa có ca thi nào để thống kê</h3><p>Hãy giao ít nhất một đề thi cho lớp học trước.</p></div>`;
      return;
    }

    if (
      !statsState.assignmentId ||
      !assignments.some((a) => a.assignment_id === statsState.assignmentId)
    ) {
      const sorted = [...assignments].sort(
        (a, b) => Number(b.submitted_count) - Number(a.submitted_count),
      );
      statsState.assignmentId = sorted[0].assignment_id;
    }

    const data = await api.get(
      `/statistics/assignment/${statsState.assignmentId}`,
    );
    const {
      assignment,
      kpis,
      score_distribution,
      scoreboard,
      question_analysis,
    } = data;

    const getFilteredBoard = () =>
      scoreboard.filter((s) => {
        if (statsState.scoreFilter === "PASSED" && s.passed !== true)
          return false;
        if (statsState.scoreFilter === "FAILED" && s.passed !== false)
          return false;
        if (statsState.scoreFilter === "NOT_TAKEN" && s.total_score !== null)
          return false;
        if (statsState.scoreSearch.trim()) {
          const kw = statsState.scoreSearch.trim().toLowerCase();
          return (
            s.full_name.toLowerCase().includes(kw) ||
            (s.student_code || "").toLowerCase().includes(kw) ||
            s.email.toLowerCase().includes(kw)
          );
        }
        return true;
      });

    const buildBoardRowsHtml = (rows) =>
      rows.length === 0
        ? `<tr><td colspan="8" style="text-align:center; color:var(--text-muted);">Không có sinh viên nào khớp điều kiện lọc.</td></tr>`
        : rows
            .map(
              (s) => `
          <tr>
            <td><strong>${esc(s.student_code)}</strong></td>
            <td>
              <strong>${esc(s.full_name)}</strong>
              <div style="font-size:12px; color:var(--text-muted);">${esc(s.email)}</div>
            </td>
            <td>
              ${
                s.attempt_status === "Submitted"
                  ? `<span class="badge badge-success">Đã nộp</span>`
                  : s.attempt_status === "Overdue"
                    ? `<span class="badge badge-warning">Quá hạn (Tự nộp)</span>`
                    : s.attempt_status === "In Progress"
                      ? `<span class="badge badge-info">Đang thi</span>`
                      : `<span class="badge badge-muted">Chưa thi</span>`
              }
            </td>
            <td>${
              s.correct_count !== null
                ? `${s.correct_count}/${s.total_questions}`
                : "—"
            }</td>
            <td>${
              s.duration_used_minutes !== null
                ? `${s.duration_used_minutes} phút`
                : "—"
            }</td>
            <td>
              ${
                s.total_score !== null
                  ? `<strong style="font-size:15px; color:${
                      s.passed ? "var(--success)" : "var(--danger)"
                    }">${s.total_score.toFixed(2)}</strong>`
                  : "—"
              }
            </td>
            <td>
              ${
                s.passed === null
                  ? `<span class="badge badge-muted">Chưa thi</span>`
                  : s.passed
                    ? `<span class="badge badge-success">Đạt</span>`
                    : `<span class="badge badge-danger">Không đạt</span>`
              }
            </td>
            <td class="no-print">
              ${
                s.attempt_id && s.total_score !== null
                  ? `<button class="btn btn-secondary btn-sm" data-st-review="${s.attempt_id}">
                      <i class="fa-solid fa-eye"></i> Xem bài
                    </button>`
                  : "—"
              }
            </td>
          </tr>
        `,
            )
            .join("");

    const bindReviewButtons = (scopeEl) => {
      scopeEl?.querySelectorAll("[data-st-review]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openAttemptReviewModal(Number(btn.getAttribute("data-st-review")));
        });
      });
    };

    const updateBoardRowsOnly = () => {
      const tbody = document.getElementById("st-board-tbody");
      if (!tbody) return;
      tbody.innerHTML = buildBoardRowsHtml(getFilteredBoard());
      bindReviewButtons(tbody);
    };

    function drawStats() {
      destroyCharts();
      const filteredBoard = getFilteredBoard();

      const deltaHtml =
        kpis.score_delta !== null
          ? `<div class="kpi-sub" style="color:${
              kpis.score_delta >= 0 ? "var(--success)" : "var(--danger)"
            }; font-weight:600;">
              <i class="fa-solid fa-arrow-${kpis.score_delta >= 0 ? "up" : "down"}"></i>
              ${kpis.score_delta >= 0 ? "+" : ""}${kpis.score_delta} so với ca trước
            </div>`
          : `<div class="kpi-sub" style="color:var(--text-muted);">Ca thi đầu tiên của lớp</div>`;

      container.innerHTML = `
        <div class="toolbar no-print">
          <div class="filter-group">
            <select class="form-control" id="st-asg-select" style="min-width:340px;">
              ${assignments
                .map(
                  (a) =>
                    `<option value="${a.assignment_id}" ${
                      a.assignment_id === statsState.assignmentId
                        ? "selected"
                        : ""
                    }>${esc(a.exam_name)} – ${esc(a.class_name)} (${a.submitted_count}/${
                      a.total_students
                    } SV)</option>`,
                )
                .join("")}
            </select>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-success" id="st-export-excel">
              <i class="fa-solid fa-file-excel"></i> Xuất Excel (.xlsx)
            </button>
            <button class="btn btn-secondary" id="st-print-pdf">
              <i class="fa-solid fa-print"></i> In / Xuất PDF
            </button>
          </div>
        </div>

        <div class="card" style="margin-bottom:18px;">
          <h2 style="font-size:19px; margin-bottom:4px;">${esc(assignment.exam_name)}</h2>
          <div style="font-size:13.5px; color:var(--text-muted);">
            Lớp <strong>${esc(assignment.class_name)}</strong> (${esc(assignment.join_code)}) • Môn ${esc(
              assignment.subject_name,
            )} • ${esc(assignment.semester)}
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-icon primary"><i class="fa-solid fa-users"></i></div>
            <div class="kpi-body">
              <small>Sinh viên đã nộp</small>
              <div class="kpi-value">${kpis.submitted_count} / ${kpis.total_students}</div>
              <div class="kpi-sub" style="color:var(--text-muted);">Chưa thi: ${kpis.not_submitted_count} SV</div>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon info"><i class="fa-solid fa-chart-line"></i></div>
            <div class="kpi-body">
              <small>Điểm trung bình</small>
              <div class="kpi-value">${kpis.avg_score}</div>
              ${deltaHtml}
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon success"><i class="fa-solid fa-trophy"></i></div>
            <div class="kpi-body">
              <small>Cao nhất / Thấp nhất</small>
              <div class="kpi-value">${kpis.max_score} <span style="font-size:15px; color:var(--text-muted);">/ ${kpis.min_score}</span></div>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon warning"><i class="fa-solid fa-percent"></i></div>
            <div class="kpi-body">
              <small>Tỷ lệ Đạt (≥ 5.0)</small>
              <div class="kpi-value">${kpis.pass_rate}%</div>
              <div class="kpi-sub" style="color:var(--text-muted);">Đạt: ${kpis.pass_count} • Chưa đạt: ${kpis.fail_count}</div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:20px;">
          <div class="card-header">
            <div class="card-title">
              <i class="fa-solid fa-chart-column" style="color:var(--primary)"></i>
              ${
                statsState.chartMode === "distribution"
                  ? "Biểu đồ Phổ điểm (6 khoảng điểm)"
                  : "Biểu đồ Tỷ lệ Đạt / Không đạt"
              }
            </div>
            <div class="no-print" style="display:flex; gap:6px;">
              <button class="btn btn-sm ${
                statsState.chartMode === "distribution"
                  ? "btn-primary"
                  : "btn-secondary"
              }" id="st-chart-dist">Phổ điểm</button>
              <button class="btn btn-sm ${
                statsState.chartMode === "passfail"
                  ? "btn-primary"
                  : "btn-secondary"
              }" id="st-chart-pf">Đạt / Không đạt</button>
            </div>
          </div>
          <div class="chart-box" style="height:260px;"><canvas id="st-main-chart"></canvas></div>
        </div>

        <div class="card">
          <div class="tabs no-print">
            <button class="tab-btn ${
              statsState.activeTab === "scoreboard" ? "active" : ""
            }" data-st-tab="scoreboard">
              Bảng điểm sinh viên (${scoreboard.length})
            </button>
            <button class="tab-btn ${
              statsState.activeTab === "questions" ? "active" : ""
            }" data-st-tab="questions">
              Phân tích độ khó câu hỏi (${question_analysis.length})
            </button>
          </div>

          ${
            statsState.activeTab === "scoreboard"
              ? `
            <div class="toolbar no-print">
              <div class="filter-group">
                <input type="text" class="form-control" id="st-board-search" placeholder="Tìm tên hoặc MSSV..." value="${esc(
                  statsState.scoreSearch,
                )}" />
                <select class="form-control" id="st-board-filter">
                  <option value="ALL" ${statsState.scoreFilter === "ALL" ? "selected" : ""}>Tất cả sinh viên</option>
                  <option value="PASSED" ${statsState.scoreFilter === "PASSED" ? "selected" : ""}>Đạt (≥ 5.0)</option>
                  <option value="FAILED" ${statsState.scoreFilter === "FAILED" ? "selected" : ""}>Không đạt (< 5.0)</option>
                  <option value="NOT_TAKEN" ${statsState.scoreFilter === "NOT_TAKEN" ? "selected" : ""}>Chưa thi</option>
                </select>
              </div>
            </div>

            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>MSSV</th>
                    <th>Họ và tên</th>
                    <th>Trạng thái</th>
                    <th>Số câu đúng</th>
                    <th>Thời gian làm</th>
                    <th>Điểm (10)</th>
                    <th>Kết quả</th>
                    <th class="no-print">Bài làm</th>
                  </tr>
                </thead>
                <tbody id="st-board-tbody">
                  ${buildBoardRowsHtml(filteredBoard)}
                </tbody>
              </table>
            </div>
          `
              : `
            <div class="alert-box alert-info">
              <i class="fa-solid fa-lightbulb"></i>
              Danh sách câu hỏi được sắp xếp từ <strong>câu có tỷ lệ trả lời đúng thấp nhất (khó nhất)</strong> đến dễ nhất, giúp giảng viên phát hiện lỗ hổng kiến thức của lớp.
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Nội dung câu hỏi</th>
                    <th>Độ khó</th>
                    <th>Đúng / Sai / Bỏ trống</th>
                    <th>Gắn cờ</th>
                    <th style="min-width:170px;">Tỷ lệ trả lời đúng</th>
                  </tr>
                </thead>
                <tbody>
                  ${question_analysis
                    .map(
                      (q) => `
                    <tr>
                      <td><strong>${esc(q.display_code)}</strong></td>
                      <td style="max-width:430px;">
                        <div style="font-weight:600;">${esc(q.content)}</div>
                        <div style="font-size:12px; color:var(--text-muted);">${esc(
                          q.chapter_name,
                        )}</div>
                      </td>
                      <td>${diffBadge(q.difficulty_level)}</td>
                      <td>
                        <span style="color:var(--success); font-weight:700;">${q.correct_count}</span> /
                        <span style="color:var(--danger); font-weight:700;">${q.incorrect_count}</span> /
                        <span style="color:var(--text-muted);">${q.unanswered_count}</span>
                      </td>
                      <td>${q.flagged_count}</td>
                      <td>
                        <div style="display:flex; justify-content:space-between; font-size:12.5px; font-weight:700; margin-bottom:4px;">
                          <span style="color:${
                            q.correct_rate < 50
                              ? "var(--danger)"
                              : q.correct_rate < 75
                                ? "var(--warning)"
                                : "var(--success)"
                          }">${q.correct_rate}%</span>
                        </div>
                        <div class="progress-track">
                          <div class="progress-fill" style="width:${q.correct_rate}%; background:${
                            q.correct_rate < 50
                              ? "var(--danger)"
                              : q.correct_rate < 75
                                ? "var(--warning)"
                                : "var(--success)"
                          };"></div>
                        </div>
                      </td>
                    </tr>
                  `,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
          }
        </div>
      `;

      document
        .getElementById("st-asg-select")
        ?.addEventListener("change", (e) => {
          statsState.assignmentId = Number(e.target.value);
          renderStatistics(container);
        });

      document
        .getElementById("st-export-excel")
        ?.addEventListener("click", () => {
          const url = `/api/statistics/assignment/${statsState.assignmentId}/export?token=${encodeURIComponent(
            store.token,
          )}`;
          window.open(url, "_blank");
          showToast("Đang tải xuống bảng điểm Excel (.xlsx)...", "success");
        });

      document.getElementById("st-print-pdf")?.addEventListener("click", () => {
        window.print();
      });

      document
        .getElementById("st-chart-dist")
        ?.addEventListener("click", () => {
          statsState.chartMode = "distribution";
          drawStats();
        });
      document.getElementById("st-chart-pf")?.addEventListener("click", () => {
        statsState.chartMode = "passfail";
        drawStats();
      });

      document.querySelectorAll("[data-st-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          statsState.activeTab = btn.getAttribute("data-st-tab");
          drawStats();
        });
      });

      let boardSearchTimer = null;
      document
        .getElementById("st-board-search")
        ?.addEventListener("input", (e) => {
          statsState.scoreSearch = e.target.value;
          clearTimeout(boardSearchTimer);
          boardSearchTimer = setTimeout(updateBoardRowsOnly, 250);
        });
      document
        .getElementById("st-board-filter")
        ?.addEventListener("change", (e) => {
          statsState.scoreFilter = e.target.value;
          updateBoardRowsOnly();
        });

      bindReviewButtons(container);

      if (window.Chart) {
        const ctx = document.getElementById("st-main-chart");
        if (statsState.chartMode === "distribution") {
          activeCharts.push(
            new Chart(ctx, {
              type: "bar",
              data: {
                labels: score_distribution.map((b) => b.label),
                datasets: [
                  {
                    label: "Số lượng sinh viên",
                    data: score_distribution.map((b) => b.count),
                    backgroundColor: [
                      "#ef4444",
                      "#f97316",
                      "#f59e0b",
                      "#3b82f6",
                      "#4f46e5",
                      "#16a34a",
                    ],
                    borderRadius: 8,
                  },
                ],
              },
              options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                plugins: { legend: { display: false } },
              },
            }),
          );
        } else {
          activeCharts.push(
            new Chart(ctx, {
              type: "doughnut",
              data: {
                labels: ["Đạt (≥ 5.0)", "Không đạt (< 5.0)", "Chưa thi"],
                datasets: [
                  {
                    data: [
                      kpis.pass_count,
                      kpis.fail_count,
                      kpis.not_submitted_count,
                    ],
                    backgroundColor: ["#16a34a", "#dc2626", "#cbd5e1"],
                  },
                ],
              },
              options: { responsive: true, maintainAspectRatio: false },
            }),
          );
        }
      }
    }

    drawStats();
  } catch (err) {
    container.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

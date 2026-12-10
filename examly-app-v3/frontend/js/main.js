import { api } from "./api.js";
import { store } from "./store.js";
import { esc, showToast, calcPasswordStrength } from "./ui.js";
import { renderAuthScreen } from "./auth.js";
import { renderLecturerView } from "./lecturer.js";
import { renderStudentView } from "./student.js";

const LECTURER_NAV = [
  { id: "dashboard", label: "Trang chủ Giảng viên", icon: "fa-house" },
  { id: "classes", label: "Quản lý Lớp học", icon: "fa-chalkboard-user" },
  { id: "subjects", label: "Quản lý Môn học", icon: "fa-book-open" },
  { id: "questions", label: "Ngân hàng Câu hỏi", icon: "fa-database" },
  { id: "exams", label: "Quản lý Đề thi", icon: "fa-file-lines" },
  { id: "assignments", label: "Giao đề & Ca thi", icon: "fa-calendar-check" },
  { id: "statistics", label: "Thống kê & Bảng điểm", icon: "fa-chart-column" },
  { id: "profile", label: "Tài khoản & Bảo mật", icon: "fa-user-gear" },
];

let isSidebarCollapsed =
  localStorage.getItem("examly_sidebar_collapsed") === "1";

const STUDENT_NAV = [
  { id: "dashboard", label: "Trang chủ Sinh viên", icon: "fa-house" },
  { id: "student-classes", label: "Lớp học của tôi", icon: "fa-chalkboard" },
  { id: "student-exams", label: "Danh sách Bài thi", icon: "fa-pen-to-square" },
  {
    id: "student-history",
    label: "Lịch sử & Kết quả",
    icon: "fa-clock-rotate-left",
  },
  { id: "profile", label: "Tài khoản & Bảo mật", icon: "fa-user-gear" },
];

function getInitials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "EX";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getNavList() {
  return store.user?.role === "Lecturer" ? LECTURER_NAV : STUDENT_NAV;
}

function navigate(viewId) {
  store.activeView = viewId;
  renderAppShell();
}

function renderAppShell() {
  const app = document.getElementById("app");
  const navItems = getNavList();
  const activeNav =
    navItems.find((n) => n.id === store.activeView) || navItems[0];
  store.activeView = activeNav.id;

  app.innerHTML = `
    <div class="app-shell ${isSidebarCollapsed ? "sidebar-collapsed" : ""}" id="app-shell">
      <aside class="sidebar" id="app-sidebar">
        <div class="sidebar-header">
          <div class="brand-logo" style="font-size:20px;">
            <span class="logo-icon" style="width:34px; height:34px; font-size:15px;">
              <i class="fa-solid fa-graduation-cap"></i>
            </span>
            <span>Examly <small style="font-size:11px; background:var(--primary-soft); padding:2px 6px; border-radius:5px;">v3</small></span>
          </div>
          <button class="btn btn-ghost btn-sm mobile-menu-btn" id="close-sidebar-btn" title="Thu gọn menu">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <nav class="sidebar-nav">
          <div class="nav-section-label">${
            store.user.role === "Lecturer" ? "" : ""
          }</div>
          ${navItems
            .map(
              (item) => `
            <button class="nav-item ${
              item.id === store.activeView ? "active" : ""
            }" data-nav="${item.id}">
              <i class="fa-solid ${item.icon}"></i>
              <span>${item.label}</span>
            </button>
          `,
            )
            .join("")}
        </nav>

        <div class="sidebar-footer">
          <div class="user-chip">
            <div class="user-avatar">${esc(getInitials(store.user.full_name))}</div>
            <div class="user-meta">
              <strong title="${esc(store.user.full_name)}">${esc(
                store.user.full_name,
              )}</strong>
              <small>${
                store.user.role === "Lecturer" ? "Giảng viên" : "Sinh viên"
              } ${store.user.student_code ? `• ${esc(store.user.student_code)}` : ""}</small>
            </div>
          </div>
          <button class="btn btn-secondary btn-full btn-sm" id="logout-btn">
            <i class="fa-solid fa-right-from-bracket"></i> Đăng xuất
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <button class="mobile-menu-btn" id="open-sidebar-btn" title="Mở / Thu gọn menu">
              <i class="fa-solid fa-bars"></i>
            </button>
            <h1 class="topbar-title" id="topbar-title">${activeNav.label}</h1>
          </div>
          <div style="display:flex; align-items:center; gap:10px;">
            <span class="badge ${
              store.user.role === "Lecturer" ? "badge-primary" : "badge-success"
            }">
              <i class="fa-solid ${
                store.user.role === "Lecturer"
                  ? "fa-chalkboard-user"
                  : "fa-user-graduate"
              }"></i>
              ${store.user.role === "Lecturer" ? "Giảng viên" : "Sinh viên"}
            </span>
          </div>
        </header>

        <main class="page-content" id="page-content"></main>
      </div>
    </div>
  `;

  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      store.selectedClassId = null;
      navigate(btn.getAttribute("data-nav"));
    });
  });

  document.getElementById("open-sidebar-btn")?.addEventListener("click", () => {
    const shell = document.getElementById("app-shell");
    const sidebar = document.getElementById("app-sidebar");
    if (window.innerWidth <= 992) {
      sidebar?.classList.toggle("open");
    } else {
      isSidebarCollapsed = !isSidebarCollapsed;
      localStorage.setItem(
        "examly_sidebar_collapsed",
        isSidebarCollapsed ? "1" : "0",
      );
      shell?.classList.toggle("sidebar-collapsed", isSidebarCollapsed);
    }
  });
  document
    .getElementById("close-sidebar-btn")
    ?.addEventListener("click", () => {
      const shell = document.getElementById("app-shell");
      const sidebar = document.getElementById("app-sidebar");
      if (window.innerWidth <= 992) {
        sidebar?.classList.remove("open");
      } else {
        isSidebarCollapsed = true;
        localStorage.setItem("examly_sidebar_collapsed", "1");
        shell?.classList.add("sidebar-collapsed");
      }
    });

  document.getElementById("logout-btn")?.addEventListener("click", () => {
    store.clearAuth();
    showToast("Đã đăng xuất khỏi hệ thống.", "info");
    boot();
  });

  const contentEl = document.getElementById("page-content");
  if (store.activeView === "profile") {
    renderProfileView(contentEl);
  } else if (store.user.role === "Lecturer") {
    renderLecturerView(store.activeView, contentEl, navigate);
  } else {
    renderStudentView(store.activeView, contentEl, navigate);
  }
}

// BM04 Cập nhật hồ sơ & BM05 Đổi mật khẩu (dùng chung 2 vai trò)
function renderProfileView(container) {
  const u = store.user;
  container.innerHTML = `
    <div class="form-row" style="align-items:start;">
      <div class="card">
        <div class="card-header">
          <div class="card-title"><i class="fa-solid fa-id-card" style="color:var(--primary)"></i> Hồ sơ cá nhân (BM04)</div>
        </div>
        <form id="profile-form">
          <div class="form-group">
            <label class="form-label">Email đăng nhập (cố định)</label>
            <input type="email" class="form-control" value="${esc(u.email)}" disabled />
          </div>
          <div class="form-group">
            <label class="form-label">Họ và tên *</label>
            <input type="text" class="form-control" id="pf-name" value="${esc(
              u.full_name,
            )}" required />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">${
                u.role === "Lecturer"
                  ? "Mã giảng viên"
                  : "Mã số sinh viên (MSSV)"
              }</label>
              <input type="text" class="form-control" id="pf-code" value="${esc(
                u.student_code || "",
              )}" />
            </div>
            <div class="form-group">
              <label class="form-label">Số điện thoại</label>
              <input type="text" class="form-control" id="pf-phone" value="${esc(
                u.phone || "",
              )}" placeholder="09xxxxxxxx" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Khoa / Đơn vị công tác</label>
            <input type="text" class="form-control" id="pf-dept" value="${esc(
              u.department || "",
            )}" placeholder="Khoa Công nghệ Thông tin – PTIT" />
          </div>
          <button type="submit" class="btn btn-primary">
            <i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi hồ sơ
          </button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title"><i class="fa-solid fa-shield-halved" style="color:var(--warning)"></i> Đổi mật khẩu (BM05)</div>
        </div>
        <form id="change-pw-form">
          <div class="form-group">
            <label class="form-label">Mật khẩu hiện tại *</label>
            <input type="password" class="form-control" id="cp-current" required />
          </div>
          <div class="form-group">
            <label class="form-label">Mật khẩu mới *</label>
            <input type="password" class="form-control" id="cp-new" required />
            <div class="pw-strength" id="cp-strength"></div>
          </div>
          <div class="form-group">
            <label class="form-label">Xác nhận mật khẩu mới *</label>
            <input type="password" class="form-control" id="cp-confirm" required />
          </div>
          <button type="submit" class="btn btn-warning">
            <i class="fa-solid fa-key"></i> Cập nhật mật khẩu
          </button>
        </form>
      </div>
    </div>
  `;

  document
    .getElementById("profile-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const data = await api.put("/auth/profile", {
          full_name: document.getElementById("pf-name").value.trim(),
          student_code: document.getElementById("pf-code").value.trim(),
          phone: document.getElementById("pf-phone").value.trim(),
          department: document.getElementById("pf-dept").value.trim(),
        });
        store.updateUser(data.user);
        showToast(data.message, "success");
        renderAppShell();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  document.getElementById("cp-new")?.addEventListener("input", (e) => {
    const st = calcPasswordStrength(e.target.value);
    const el = document.getElementById("cp-strength");
    if (el) {
      el.innerHTML = `
        <div class="pw-bars">${[1, 2, 3, 4]
          .map(
            (i) =>
              `<div class="pw-bar" style="background:${
                i <= st.score ? st.color : "#e2e8f0"
              }"></div>`,
          )
          .join("")}</div>
        <div class="pw-label" style="color:${st.color}">${st.label}</div>
      `;
    }
  });

  document
    .getElementById("change-pw-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const data = await api.put("/auth/change-password", {
          current_password: document.getElementById("cp-current").value,
          new_password: document.getElementById("cp-new").value,
          confirm_password: document.getElementById("cp-confirm").value,
        });
        showToast(data.message, "success");
        e.target.reset();
        document.getElementById("cp-strength").innerHTML = "";
      } catch (err) {
        showToast(err.message, "error");
      }
    });
}

async function boot() {
  store.loadCachedUser();
  if (!store.token) {
    renderAuthScreen(() => boot());
    return;
  }

  try {
    const data = await api.get("/auth/me");
    store.updateUser(data.user);
    renderAppShell();
  } catch {
    store.clearAuth();
    renderAuthScreen(() => boot());
  }
}

window.addEventListener("examly:unauthorized", () => {
  showToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "warning");
  boot();
});

boot();

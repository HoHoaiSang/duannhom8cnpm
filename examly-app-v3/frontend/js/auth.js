import { api } from "./api.js";
import { store } from "./store.js";
import { esc, showToast, calcPasswordStrength } from "./ui.js";

let authMode = "login"; // login | register | forgot
let forgotStep = 1; // 1: email, 2: otp, 3: new password
let forgotState = { email: "", otp: "", devOtp: "", cooldown: 0 };

let registerStep = 1; // 1: form thông tin, 2: xác thực otp
let registerState = { payload: null, devOtp: "", cooldown: 0 };

let cooldownTimer = null;

function generateDemoOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function renderStrengthHtml(pw) {
  const st = calcPasswordStrength(pw);
  return `
    <div class="pw-bars">
      ${[1, 2, 3, 4]
        .map(
          (i) =>
            `<div class="pw-bar" style="background:${
              i <= st.score ? st.color : "#e2e8f0"
            }"></div>`,
        )
        .join("")}
    </div>
    <div class="pw-label" style="color:${st.color}">${st.label}</div>
  `;
}

export function renderAuthScreen(onLoginSuccess) {
  const app = document.getElementById("app");
  if (cooldownTimer && authMode !== "forgot" && authMode !== "register") {
    clearInterval(cooldownTimer);
    cooldownTimer = null;
  }

  let bodyHtml = "";

  if (authMode === "login") {
    bodyHtml = `
      <form id="login-form">
        <div class="form-group">
          <label class="form-label">Email hoặc Tên đăng nhập</label>
          <input type="text" class="form-control" id="login-email" placeholder="vd: gv.teo099@ptithcm.edu.vn" required />
        </div>
        <div class="form-group">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <label class="form-label" style="margin:0;">Mật khẩu</label>
            <a href="#" id="go-forgot" style="font-size:12.5px; font-weight:600;">Quên mật khẩu?</a>
          </div>
          <input type="password" class="form-control" id="login-password" placeholder="Nhập mật khẩu..." required />
        </div>
        <button type="submit" class="btn btn-primary btn-full" id="login-submit-btn">
          <i class="fa-solid fa-right-to-bracket"></i> Đăng nhập hệ thống
        </button>
      </form>

      <div class="demo-box">
        <div class="demo-box-title">
          <i class="fa-solid fa-bolt" style="color:var(--warning)"></i>
          Đăng nhập nhanh Demo (Chấm đồ án CNPM)
        </div>
        <div class="demo-grid">
          <button type="button" class="demo-btn" data-demo-email="gv.nguyen001@ptithcm.edu.vn">
            <div>
              <strong><i class="fa-solid fa-chalkboard-user" style="color:var(--primary)"></i> Giảng viên: ThS. Nguyễn Thị Bích Nguyên</strong>
              <span>gv.nguyen001@ptithcm.edu.vn </span>
            </div>
            <span class="badge badge-primary">1-Click</span>
          </button>
          
          <button type="button" class="demo-btn" data-demo-email="n24dccn159@student.ptithcm.edu.vn">
            <div>
              <strong><i class="fa-solid fa-user-graduate" style="color:var(--info)"></i> Sinh viên: Hồ Hoài Sang (N24DCCN159)</strong>
              <span>n24dccn159@student.ptithcm.edu.vn </span>
            </div>
            <span class="badge badge-info">1-Click</span>
          </button>
        </div>
      </div>
    `;
  } else if (authMode === "register") {
    if (registerStep === 1) {
      const prev = registerState.payload || {};
      const isLecturer = prev.role === "Lecturer";

      bodyHtml = `
        <form id="register-form">
          <div class="form-group">
            <label class="form-label">Vai trò tài khoản *</label>
            <select class="form-control" id="reg-role">
              <option value="Student" ${!isLecturer ? "selected" : ""}>Sinh viên (Tham gia lớp & Làm bài thi)</option>
              <option value="Lecturer" ${isLecturer ? "selected" : ""}>Giảng viên (Quản lý lớp, Ngân hàng câu hỏi & Thống kê)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Họ và tên *</label>
            <input type="text" class="form-control" id="reg-name" value="${esc(
              prev.full_name || "",
            )}" placeholder="Nguyễn Văn Tèo" required />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Email *</label>
              <input type="email" class="form-control" id="reg-email" value="${esc(
                prev.email || "",
              )}" placeholder="${
                isLecturer ? "_@ptithcm.edu.vn" : "_@student.ptithcm.edu.vn"
              }" required />
            </div>
            <div class="form-group">
              <label class="form-label">MSSV / Mã GV</label>
              <input type="text" class="form-control" id="reg-code" value="${esc(
                prev.student_code || "",
              )}" placeholder="${isLecturer ? "GV0099" : "N24DCCN999"}" />
            </div>
          </div>
        
          <div class="form-group">
            <label class="form-label">Mật khẩu * (tối thiểu 8 ký tự, gồm hoa, thường, số)</label>
            <input type="password" class="form-control" id="reg-password" value="${esc(
              prev.password || "",
            )}" required />
            <div class="pw-strength" id="reg-pw-strength">${renderStrengthHtml(
              prev.password || "",
            )}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Xác nhận mật khẩu *</label>
            <input type="password" class="form-control" id="reg-confirm" value="${esc(
              prev.confirm_password || "",
            )}" required />
          </div>
          <button type="submit" class="btn btn-primary btn-full">
            <i class="fa-solid fa-paper-plane"></i> Tiếp tục & Nhận mã OTP
          </button>
        </form>
      `;
    } else {
      bodyHtml = `
        <div style="margin-bottom:14px;">
          <button type="button" class="btn btn-ghost btn-sm" id="back-to-reg-step1">
            <i class="fa-solid fa-arrow-left"></i> Quay lại sửa thông tin
          </button>
        </div>
        <h3 style="font-size:17px; margin-bottom:6px;">Xác thực Email đăng ký</h3>
        <p style="font-size:13px; color:var(--text-muted); margin-bottom:16px;">
          Bước 2/2: Nhập mã OTP 6 số vừa gửi tới email của bạn để hoàn tất tạo tài khoản.
        </p>

        <div class="otp-banner">
          <i class="fa-solid fa-envelope-open-text"></i>
          <strong>Chế độ Demo (OTP giả lập):</strong> Mã OTP đăng ký của bạn là
          <span class="otp-code-pill">${esc(registerState.devOtp)}</span>
        </div>

        <form id="register-otp-form">
          <div class="form-group">
            <label class="form-label">Email đăng ký nhận OTP</label>
            <input type="email" class="form-control" value="${esc(
              registerState.payload?.email || "",
            )}" disabled />
          </div>
          <div class="form-group">
            <label class="form-label">Mã xác thực OTP (6 chữ số)</label>
            <input type="text" maxlength="6" class="form-control" id="reg-otp" placeholder="Nhập 6 chữ số..." style="letter-spacing:4px; font-weight:700; text-align:center; font-size:18px;" required />
          </div>
          <div style="display:flex; gap:10px;">
            <button type="button" class="btn btn-secondary" id="resend-reg-otp-btn" ${
              registerState.cooldown > 0 ? "disabled" : ""
            }>
              ${
                registerState.cooldown > 0
                  ? `Gửi lại (${registerState.cooldown}s)`
                  : "Gửi lại OTP"
              }
            </button>
            <button type="submit" class="btn btn-primary" style="flex:1;">
              <i class="fa-solid fa-user-plus"></i> Xác nhận & Tạo tài khoản
            </button>
          </div>
        </form>
      `;
    }
  } else {
    // Forgot Password 3-step flow (BM03)
    bodyHtml = `
      <div style="margin-bottom:14px;">
        <button class="btn btn-ghost btn-sm" id="back-to-login">
          <i class="fa-solid fa-arrow-left"></i> Quay lại đăng nhập
        </button>
      </div>
      <h3 style="font-size:17px; margin-bottom:6px;">Khôi phục mật khẩu qua mã OTP</h3>
      <p style="font-size:13px; color:var(--text-muted); margin-bottom:16px;">
        Bước ${forgotStep}/3: ${
          forgotStep === 1
            ? "Nhập email tài khoản để nhận mã OTP 6 số (hiệu lực 5 phút)."
            : forgotStep === 2
              ? "Nhập mã OTP 6 số vừa nhận để xác thực."
              : "Thiết lập mật khẩu mới an toàn cho tài khoản."
        }
      </p>

      ${
        forgotState.devOtp && forgotStep >= 2
          ? `<div class="otp-banner">
              <i class="fa-solid fa-envelope-open-text"></i>
              <strong>Chế độ Demo (OTP giả lập):</strong> Mã OTP của bạn là
              <span class="otp-code-pill">${esc(forgotState.devOtp)}</span>
            </div>`
          : ""
      }

      ${
        forgotStep === 1
          ? `
        <form id="forgot-step1-form">
          <div class="form-group">
            <label class="form-label">Địa chỉ Email đã đăng ký</label>
            <input type="email" class="form-control" id="fg-email" value="${esc(
              forgotState.email,
            )}" placeholder="gv.nguyen001@ptithcm.edu.vn" required />
          </div>
          <button type="submit" class="btn btn-primary btn-full">
            <i class="fa-solid fa-paper-plane"></i> Gửi mã OTP 6 số
          </button>
        </form>
      `
          : forgotStep === 2
            ? `
        <form id="forgot-step2-form">
          <div class="form-group">
            <label class="form-label">Email nhận OTP</label>
            <input type="email" class="form-control" value="${esc(
              forgotState.email,
            )}" disabled />
          </div>
          <div class="form-group">
            <label class="form-label">Mã xác thực OTP (6 chữ số)</label>
            <input type="text" maxlength="6" class="form-control" id="fg-otp" placeholder="Nhập 6 chữ số..." style="letter-spacing:4px; font-weight:700; text-align:center; font-size:18px;" required />
          </div>
          <div style="display:flex; gap:10px;">
            <button type="button" class="btn btn-secondary" id="resend-otp-btn" ${
              forgotState.cooldown > 0 ? "disabled" : ""
            }>
              ${
                forgotState.cooldown > 0
                  ? `Gửi lại (${forgotState.cooldown}s)`
                  : "Gửi lại OTP"
              }
            </button>
            <button type="submit" class="btn btn-primary" style="flex:1;">
              Xác thực OTP <i class="fa-solid fa-arrow-right"></i>
            </button>
          </div>
        </form>
      `
            : `
        <form id="forgot-step3-form">
          <div class="form-group">
            <label class="form-label">Mật khẩu mới *</label>
            <input type="password" class="form-control" id="fg-new-pw" required />
            <div class="pw-strength" id="fg-pw-strength">${renderStrengthHtml("")}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Xác nhận mật khẩu mới *</label>
            <input type="password" class="form-control" id="fg-confirm-pw" required />
          </div>
          <button type="submit" class="btn btn-success btn-full">
            <i class="fa-solid fa-key"></i> Hoàn tất đặt lại mật khẩu
          </button>
        </form>
      `
      }
    `;
  }

  app.innerHTML = `
    <div class="auth-wrapper">
      <div class="auth-card">
        <div class="auth-header">
          <div class="brand-logo">
            <span class="logo-icon"><i class="fa-solid fa-graduation-cap"></i></span>
            <span>Examly <small style="font-size:12px; font-weight:700; background:var(--primary-soft); padding:2px 7px; border-radius:6px;">v3.0</small></span>
          </div>
          <p>Hệ thống Quản lý Thi Trắc Nghiệm & Ngân Hàng Câu Hỏi – PTITHCM</p>
        </div>

        ${
          authMode !== "forgot"
            ? `
          <div class="auth-tabs">
            <button class="auth-tab ${authMode === "login" ? "active" : ""}" id="tab-login">Đăng nhập</button>
            <button class="auth-tab ${authMode === "register" ? "active" : ""}" id="tab-register">Đăng ký</button>
          </div>
        `
            : ""
        }

        ${bodyHtml}
      </div>
    </div>
  `;

  // Tab & Mode switches
  document.getElementById("tab-login")?.addEventListener("click", () => {
    authMode = "login";
    renderAuthScreen(onLoginSuccess);
  });
  document.getElementById("tab-register")?.addEventListener("click", () => {
    // showToast("Không còn trong thời gian đăng kí", "warning");
    // return;
    authMode = "register";
    registerStep = 1;
    registerState = { payload: null, devOtp: "", cooldown: 0 };
    renderAuthScreen(onLoginSuccess);
  });
  document.getElementById("go-forgot")?.addEventListener("click", (e) => {
    e.preventDefault();
    authMode = "forgot";
    forgotStep = 1;
    forgotState = { email: "", otp: "", devOtp: "", cooldown: 0 };
    renderAuthScreen(onLoginSuccess);
  });
  document.getElementById("back-to-login")?.addEventListener("click", () => {
    authMode = "login";
    renderAuthScreen(onLoginSuccess);
  });

  // Login submit
  document
    .getElementById("login-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("login-email").value.trim();
      const password = document.getElementById("login-password").value;
      try {
        const data = await api.post("/auth/login", { email, password });
        store.setAuth(data.token, data.user);
        showToast(data.message, "success");
        onLoginSuccess();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  // 1-Click Demo buttons
  document.querySelectorAll("[data-demo-email]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.getAttribute("data-demo-email");
      try {
        const data = await api.post("/auth/demo-login", { email });
        store.setAuth(data.token, data.user);
        showToast(data.message, "success");
        onLoginSuccess();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  // Register role placeholder toggle
  document.getElementById("reg-role")?.addEventListener("change", (e) => {
    const isLecturer = e.target.value === "Lecturer";
    const emailInput = document.getElementById("reg-email");
    const codeInput = document.getElementById("reg-code");

    if (emailInput) {
      emailInput.placeholder = isLecturer
        ? "_@ptithcm.edu.vn"
        : "_@student.ptithcm.edu.vn";
    }
    if (codeInput) {
      codeInput.placeholder = isLecturer ? "GV0099" : "N24DCCN999";
    }
  });

  // Register Step 1: password strength & chuyển sang bước nhập OTP
  document.getElementById("reg-password")?.addEventListener("input", (e) => {
    const box = document.getElementById("reg-pw-strength");
    if (box) box.innerHTML = renderStrengthHtml(e.target.value);
  });

  document.getElementById("register-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const payload = {
      role: document.getElementById("reg-role").value,
      full_name: document.getElementById("reg-name").value.trim(),
      email: document.getElementById("reg-email").value.trim(),
      student_code: document.getElementById("reg-code").value.trim(),
      password: document.getElementById("reg-password").value,
      confirm_password: document.getElementById("reg-confirm").value,
    };

    if (payload.password !== payload.confirm_password) {
      showToast("Mật khẩu xác nhận không khớp!", "error");
      return;
    }
    if (payload.password.length < 8) {
      showToast("Mật khẩu phải có tối thiểu 8 ký tự!", "error");
      return;
    }

    registerState.payload = payload;
    registerState.devOtp = generateDemoOtp();
    registerState.cooldown = 60;
    registerStep = 2;
    startCooldown(registerState, "resend-reg-otp-btn");
    showToast(`Đã gửi mã OTP xác thực tới ${payload.email}`, "success");
    renderAuthScreen(onLoginSuccess);
  });

  // Register Step 2: quay lại sửa thông tin, gửi lại OTP & xác thực tạo tài khoản
  document
    .getElementById("back-to-reg-step1")
    ?.addEventListener("click", () => {
      if (cooldownTimer) {
        clearInterval(cooldownTimer);
        cooldownTimer = null;
      }
      registerStep = 1;
      renderAuthScreen(onLoginSuccess);
    });

  document
    .getElementById("resend-reg-otp-btn")
    ?.addEventListener("click", () => {
      registerState.devOtp = generateDemoOtp();
      registerState.cooldown = 60;
      startCooldown(registerState, "resend-reg-otp-btn");
      showToast("Đã gửi lại mã OTP đăng ký mới!", "success");
      renderAuthScreen(onLoginSuccess);
    });

  document
    .getElementById("register-otp-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const enteredOtp = document.getElementById("reg-otp").value.trim();
      if (enteredOtp !== registerState.devOtp) {
        showToast("Mã OTP không chính xác! Vui lòng kiểm tra lại.", "error");
        return;
      }

      try {
        const data = await api.post("/auth/register", registerState.payload);
        if (cooldownTimer) {
          clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
        registerStep = 1;
        registerState = { payload: null, devOtp: "", cooldown: 0 };
        store.setAuth(data.token, data.user);
        showToast(data.message, "success");
        onLoginSuccess();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  // Forgot Step 1
  document
    .getElementById("forgot-step1-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("fg-email").value.trim();
      try {
        const data = await api.post("/auth/forgot-password", { email });
        forgotState.email = data.email;
        forgotState.devOtp = data.dev_otp || "";
        forgotState.cooldown = data.resend_cooldown_seconds || 60;
        forgotStep = 2;
        startCooldown(forgotState, "resend-otp-btn");
        showToast(data.message, "success");
        renderAuthScreen(onLoginSuccess);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  // Forgot Step 2
  document
    .getElementById("forgot-step2-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const otp_code = document.getElementById("fg-otp").value.trim();
      try {
        const data = await api.post("/auth/verify-otp", {
          email: forgotState.email,
          otp_code,
        });
        forgotState.otp = otp_code;
        forgotStep = 3;
        showToast(data.message, "success");
        renderAuthScreen(onLoginSuccess);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  document
    .getElementById("resend-otp-btn")
    ?.addEventListener("click", async () => {
      try {
        const data = await api.post("/auth/forgot-password", {
          email: forgotState.email,
        });
        forgotState.devOtp = data.dev_otp || "";
        forgotState.cooldown = data.resend_cooldown_seconds || 60;
        startCooldown(forgotState, "resend-otp-btn");
        showToast("Đã gửi lại mã OTP mới!", "success");
        renderAuthScreen(onLoginSuccess);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

  // Forgot Step 3
  document.getElementById("fg-new-pw")?.addEventListener("input", (e) => {
    const box = document.getElementById("fg-pw-strength");
    if (box) box.innerHTML = renderStrengthHtml(e.target.value);
  });

  document
    .getElementById("forgot-step3-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const data = await api.post("/auth/reset-password", {
          email: forgotState.email,
          otp_code: forgotState.otp,
          new_password: document.getElementById("fg-new-pw").value,
          confirm_password: document.getElementById("fg-confirm-pw").value,
        });
        showToast(data.message, "success");
        authMode = "login";
        forgotStep = 1;
        renderAuthScreen(onLoginSuccess);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
}

function startCooldown(stateObj, buttonId) {
  if (cooldownTimer) clearInterval(cooldownTimer);
  cooldownTimer = setInterval(() => {
    if (stateObj.cooldown > 0) {
      stateObj.cooldown--;
      const btn = document.getElementById(buttonId);
      if (btn) {
        btn.disabled = stateObj.cooldown > 0;
        btn.textContent =
          stateObj.cooldown > 0
            ? `Gửi lại (${stateObj.cooldown}s)`
            : "Gửi lại OTP";
      }
    } else {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }, 1000);
}

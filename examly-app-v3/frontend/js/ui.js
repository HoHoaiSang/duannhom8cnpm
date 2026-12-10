export function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function showToast(message, type = "info") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const icons = {
    success: "fa-circle-check",
    error: "fa-circle-exclamation",
    warning: "fa-triangle-exclamation",
    info: "fa-circle-info",
  };
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i><span>${esc(
    message
  )}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateX(16px)";
    el.style.transition = "all 0.2s";
    setTimeout(() => el.remove(), 220);
  }, 3800);
}

export function openModal({ title, bodyHtml, footerHtml = "", size = "" }) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-box ${size === "lg" ? "modal-lg" : ""}" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3>${title}</h3>
          <button class="btn btn-ghost btn-sm" id="modal-close-x" title="Đóng">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
      </div>
    </div>
  `;
  const close = () => closeModal();
  document.getElementById("modal-close-x")?.addEventListener("click", close);
  document
    .getElementById("active-modal-backdrop")
    ?.addEventListener("click", (e) => {
      if (e.target.id === "active-modal-backdrop") close();
    });
}

export function closeModal() {
  const root = document.getElementById("modal-root");
  if (root) root.innerHTML = "";
}

export function confirmDialog({
  title = "Xác nhận thao tác",
  message,
  confirmText = "Xác nhận",
  confirmClass = "btn-danger",
}) {
  return new Promise((resolve) => {
    openModal({
      title,
      bodyHtml: `<p style="font-size:14.5px; color:var(--text);">${message}</p>`,
      footerHtml: `
        <button class="btn btn-secondary" id="cf-cancel">Hủy</button>
        <button class="btn ${confirmClass}" id="cf-ok">${esc(confirmText)}</button>
      `,
    });
    document.getElementById("cf-cancel")?.addEventListener("click", () => {
      closeModal();
      resolve(false);
    });
    document.getElementById("cf-ok")?.addEventListener("click", () => {
      closeModal();
      resolve(true);
    });
  });
}

export function formatDateTime(val) {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toLocalDateTimeInput(val) {
  const d = val ? new Date(val) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function diffBadge(level) {
  if (level === "Easy") return `<span class="badge badge-success">Dễ</span>`;
  if (level === "Medium") return `<span class="badge badge-warning">Trung bình</span>`;
  return `<span class="badge badge-danger">Khó</span>`;
}

export function calcPasswordStrength(pw) {
  let score = 0;
  if (!pw) return { score: 0, label: "Chưa nhập mật khẩu", color: "#cbd5e1" };
  if (pw.length >= 8) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw) || pw.length >= 12) score++;

  const map = [
    { label: "Rất yếu", color: "#dc2626" },
    { label: "Yếu (cần chữ hoa, chữ thường & số)", color: "#dc2626" },
    { label: "Trung bình", color: "#d97706" },
    { label: "Mạnh (Đạt chuẩn)", color: "#16a34a" },
    { label: "Rất mạnh", color: "#15803d" },
  ];
  return { score, ...map[score] };
}

export function copyText(text, label = "Đã sao chép") {
  navigator.clipboard
    ?.writeText(text)
    .then(() => showToast(`${label}: ${text}`, "success"))
    .catch(() => showToast(`Mã: ${text}`, "info"));
}

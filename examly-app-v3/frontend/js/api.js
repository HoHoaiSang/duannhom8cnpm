import { store } from "./store.js";

const API_BASE = "/api";

export async function apiRequest(endpoint, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (store.token) {
    headers.Authorization = `Bearer ${store.token}`;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
    body:
      options.body && typeof options.body !== "string"
        ? JSON.stringify(options.body)
        : options.body,
  });

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await res.json()
    : { message: await res.text() };

  if (!res.ok) {
    if (res.status === 401 && !endpoint.startsWith("/auth/")) {
      store.clearAuth();
      window.dispatchEvent(new CustomEvent("examly:unauthorized"));
    }
    const err = new Error(data.message || "Có lỗi xảy ra khi gọi máy chủ.");
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  get: (url) => apiRequest(url, { method: "GET" }),
  post: (url, body) => apiRequest(url, { method: "POST", body }),
  put: (url, body) => apiRequest(url, { method: "PUT", body }),
  patch: (url, body) => apiRequest(url, { method: "PATCH", body }),
  del: (url) => apiRequest(url, { method: "DELETE" }),
  delete: (url) => apiRequest(url, { method: "DELETE" }),
};

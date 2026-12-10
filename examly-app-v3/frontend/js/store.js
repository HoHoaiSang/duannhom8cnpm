const TOKEN_KEY = "examly_v2_token";
const USER_KEY = "examly_v2_user";

export const store = {
  user: null,
  token: localStorage.getItem(TOKEN_KEY) || null,
  activeView: "dashboard",
  subjects: [],
  selectedClassId: null,
  selectedAssignmentId: null,
  activeAttempt: null,

  setAuth(token, user) {
    this.token = token;
    this.user = user;
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },

  updateUser(user) {
    this.user = user;
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },

  clearAuth() {
    this.token = null;
    this.user = null;
    this.activeView = "dashboard";
    this.selectedClassId = null;
    this.selectedAssignmentId = null;
    this.activeAttempt = null;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },

  loadCachedUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      if (raw) this.user = JSON.parse(raw);
    } catch {
      this.user = null;
    }
  },
};

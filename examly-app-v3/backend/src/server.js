const path = require("path");
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { testConnection } = require("./config/db");
const authRoutes = require("./routes/auth");
const subjectRoutes = require("./routes/subjects");
const classRoutes = require("./routes/classes");
const questionRoutes = require("./routes/questions");
const examRoutes = require("./routes/exams");
const assignmentRoutes = require("./routes/assignments");
const attemptRoutes = require("./routes/attempts");
const statisticsRoutes = require("./routes/statistics");

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

// API Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    app: "Examly PTIT v2.0",
    timestamp: new Date().toISOString(),
  });
});

// Mount RESTful API routes
app.use("/api/auth", authRoutes);
app.use("/api/subjects", subjectRoutes);
app.use("/api/classes", classRoutes);
app.use("/api/questions", questionRoutes);
app.use("/api/exams", examRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/attempts", attemptRoutes);
app.use("/api/statistics", statisticsRoutes);

// Serve Frontend static files
const frontendDir = path.resolve(__dirname, "../../frontend");
app.use(express.static(frontendDir));

// Fallback SPA route
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ message: "API endpoint không tồn tại." });
  }
  res.sendFile(path.join(frontendDir, "index.html"));
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("❌ Unhandled Server Error:", err);
  res.status(500).json({ message: "Lỗi máy chủ nội bộ. Vui lòng thử lại." });
});

app.listen(PORT, async () => {
  console.log(`🚀 Examly v2.0 Server đang chạy tại: http://localhost:${PORT}`);
  await testConnection();
});

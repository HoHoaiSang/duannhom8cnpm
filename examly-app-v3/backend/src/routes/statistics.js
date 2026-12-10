const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const statisticsController = require("../controllers/statisticsController");

const router = express.Router();

router.get("/dashboard", requireAuth, statisticsController.getDashboard);
router.get(
  "/assignment/:assignmentId",
  requireAuth,
  requireRole("Lecturer"),
  statisticsController.getAssignmentStatistics
);
router.get(
  "/assignment/:assignmentId/export",
  requireAuth,
  requireRole("Lecturer"),
  statisticsController.exportAssignmentExcel
);

module.exports = router;

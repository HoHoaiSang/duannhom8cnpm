const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const attemptController = require("../controllers/attemptController");

const router = express.Router();

router.post("/start", requireAuth, requireRole("Student"), attemptController.startAttempt);
router.put(
  "/:attemptId/answer",
  requireAuth,
  requireRole("Student"),
  attemptController.saveAnswer
);
router.put(
  "/:attemptId/flag",
  requireAuth,
  requireRole("Student"),
  attemptController.toggleFlag
);
router.post(
  "/:attemptId/submit",
  requireAuth,
  requireRole("Student"),
  attemptController.submitAttempt
);
router.get(
  "/my-history",
  requireAuth,
  requireRole("Student"),
  attemptController.getMyHistory
);
router.get("/:attemptId/review", requireAuth, attemptController.getAttemptReview);

module.exports = router;

const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const subjectController = require("../controllers/subjectController");

const router = express.Router();

router.get("/", requireAuth, subjectController.listSubjects);
router.post("/", requireAuth, requireRole("Lecturer"), subjectController.createSubject);
router.put(
  "/:subjectId",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.updateSubject
);
router.delete(
  "/:subjectId",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.deleteSubject
);

router.post(
  "/:subjectId/chapters",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.createChapter
);
router.put(
  "/:subjectId/chapters/:chapterId",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.updateChapter
);
router.delete(
  "/:subjectId/chapters/:chapterId",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.deleteChapter
);
router.put(
  "/chapters/:chapterId",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.updateChapter
);
router.delete(
  "/chapters/:chapterId",
  requireAuth,
  requireRole("Lecturer"),
  subjectController.deleteChapter
);

module.exports = router;

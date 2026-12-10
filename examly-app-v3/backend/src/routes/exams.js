const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const examController = require("../controllers/examController");

const router = express.Router();

router.use(requireAuth, requireRole("Lecturer"));
router.get("/", examController.listExams);
router.get("/pool-stats", examController.getPoolStats);
router.post("/manual", examController.createManualExam);
router.post("/auto-preview", examController.previewAutoExam);
router.post("/swap-question", examController.swapPreviewQuestion);
router.post("/auto", examController.createAutoExam);
router.get("/:examId", examController.getExamDetail);
router.delete("/:examId", examController.deleteExam);

module.exports = router;

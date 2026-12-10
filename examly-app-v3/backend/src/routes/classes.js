const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const classController = require("../controllers/classController");

const router = express.Router();

router.get("/", requireAuth, classController.listClasses);
router.post("/", requireAuth, requireRole("Lecturer"), classController.createClass);
router.post("/join", requireAuth, requireRole("Student"), classController.joinClass);
router.get("/:classId", requireAuth, requireRole("Lecturer"), classController.getClassDetail);
router.put("/:classId", requireAuth, requireRole("Lecturer"), classController.updateClass);
router.delete(
  "/:classId/students/:studentId",
  requireAuth,
  requireRole("Lecturer"),
  classController.removeStudent
);

module.exports = router;

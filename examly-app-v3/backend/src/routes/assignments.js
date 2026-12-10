const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const assignmentController = require("../controllers/assignmentController");

const router = express.Router();

router.get("/", requireAuth, assignmentController.listAssignments);
router.post(
  "/",
  requireAuth,
  requireRole("Lecturer"),
  assignmentController.createAssignment
);
router.put(
  "/:assignmentId",
  requireAuth,
  requireRole("Lecturer"),
  assignmentController.updateAssignment
);
router.delete(
  "/:assignmentId",
  requireAuth,
  requireRole("Lecturer"),
  assignmentController.deleteAssignment
);

module.exports = router;

const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const questionController = require("../controllers/questionController");

const router = express.Router();

router.use(requireAuth, requireRole("Lecturer"));
router.get("/", questionController.listQuestions);
router.post("/", questionController.createQuestion);
router.put("/:questionId", questionController.updateQuestion);
router.delete("/:questionId", questionController.deleteQuestion);

module.exports = router;

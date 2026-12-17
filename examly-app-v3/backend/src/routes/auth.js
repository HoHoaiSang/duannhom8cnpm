const express = require("express");
const { requireAuth } = require("../middleware/auth");
const authController = require("../controllers/authController");

const router = express.Router();

router.post("/register", authController.register);
router.post("/login", authController.login);
router.post("/demo-login", authController.demoLogin);
router.post("/forgot-password", authController.forgotPassword);
router.post("/verify-otp", authController.verifyOtp);
router.post("/reset-password", authController.resetPassword);
router.post("/check-register", authController.checkRegister);

router.get("/me", requireAuth, authController.getMe);
router.put("/profile", requireAuth, authController.updateProfile);
router.put("/change-password", requireAuth, authController.changePassword);

module.exports = router;

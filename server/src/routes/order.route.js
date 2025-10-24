import express from "express";
import {
  markAsPaid,
  confirmPaymentBySeller,
  verifyRazorpayPayment,
  createRazorpayOrder,
} from "../controllers/order.controller.js";
import auth from "../middleware/auth.js";

const router = express.Router();

router.post("/mark-paid/:cartItemId", auth, markAsPaid);

router.post("/seller/confirm/:orderId", confirmPaymentBySeller);
router.post("/create-razorpay-order/:cartItemId", auth, createRazorpayOrder);
router.post("/verify-razorpay-payment", auth, verifyRazorpayPayment);

export default router;

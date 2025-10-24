import OrderModel from "../models/OrderModel.js";
import CartItemModel from "../models/CartItemModel.js";
import Product from "../models/Product.js";
import sendEmail from "../../config/sendEmail.js";
import UserModel from "../models/user.model.js";
import { v4 as uuidv4 } from "uuid";
import Razorpay from "razorpay";
import crypto from "crypto";

export const markAsPaid = async (req, res) => {
  const userId = req.userId;
  const { cartItemId } = req.params;

  try {
    const cartItem = await CartItemModel.findOne({
      _id: cartItemId,
      userId,
    }).populate({
      path: "productId",
      populate: { path: "seller", select: "email name upi_id mobile" },
    });

    if (!cartItem || !cartItem.productId)
      return res
        .status(404)
        .json({ message: "Cart item not found", success: false });

    // 🟢 Reserve product for 10 minutes
    const reservedUntil = new Date(Date.now() + 10 * 60 * 1000);
    await Product.findByIdAndUpdate(cartItem.productId._id, {
      status: "Reserved",
    });

    const order = await OrderModel.create({
      userId,
      orderId: uuidv4(),
      paymentMethod: "Manual UPI",
      products: [
        {
          productId: cartItem.productId._id,
          product_details: {
            name: cartItem.productId.name,
            image: [cartItem.productId.image],
          },
          quantity: cartItem.quantity,
          price: cartItem.productId.price,
          sellerId: cartItem.productId.seller._id,
        },
      ],
      subTotalAmt: cartItem.productId.price * cartItem.quantity,
      totalAmt: cartItem.productId.price * cartItem.quantity,
      status: "Pending COD Confirmation",
      reservedUntil,
    });

    await sendEmail({
      sendTo: cartItem.productId.seller.email,
      subject: "Manual UPI Payment - Awaiting Confirmation",
      html: `
        <h3>Hello ${cartItem.productId.seller.name},</h3>
        <p>A buyer has marked payment for <strong>${cartItem.productId.name}</strong>.</p>
        <p>Please verify the payment sent to your UPI ID: <strong>${cartItem.productId.seller.upi_id}</strong></p>
        <p>
          <a href="${process.env.FRONTEND_URL}/seller/confirm/${order.orderId}">
            Click here to confirm payment
          </a>
        </p>
      `,
    });

    res.json({
      success: true,
      message:
        "Payment marked as done. Product reserved for 10 minutes, awaiting seller confirmation.",
      order,
    });
  } catch (err) {
    console.error("Error in markAsPaid:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const confirmPaymentBySeller = async (req, res) => {
  const { orderId } = req.params;
  const sellerId = req.userId;

  try {
    const order = await OrderModel.findOne({ orderId }).populate(
      "products.productId"
    );
    if (!order) return res.status(404).json({ message: "Order not found" });

    const product = order.products.find(
      (p) => p.sellerId.toString() === sellerId
    );
    if (!product)
      return res
        .status(403)
        .json({ message: "You are not authorized for this order" });

    // 🟢 Mark product as sold
    await Product.findByIdAndUpdate(product.productId._id, {
      status: "Sold",
    });

    // 🟢 Update order status
    order.isConfirmedBySeller = true;
    order.status = "Completed";
    await order.save();

    res.json({
      success: true,
      message: "Payment confirmed by seller. Product marked as sold.",
      order,
    });
  } catch (err) {
    console.error("Error confirming payment:", err);
    res.status(500).json({ message: "Server error" });
  }
};

const razorpayInstance = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Create Razorpay order
export const createRazorpayOrder = async (req, res) => {
  const { cartItemId } = req.params;
  const userId = req.userId;

  try {
    const cartItem = await CartItemModel.findOne({
      _id: cartItemId,
      userId,
    }).populate({
      path: "productId",
      populate: { path: "seller", select: "name email" },
    });

    if (!cartItem)
      return res.status(404).json({ message: "Cart item not found" });

    const amount = cartItem.productId.price * cartItem.quantity * 100; // in paise

    const options = {
      amount,
      currency: "INR",
      receipt: `receipt_${Date.now()}`,
    };

    const order = await razorpayInstance.orders.create(options);

    res.json({
      success: true,
      id: order.id,
      amount: order.amount,
      currency: order.currency,
      key: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error(error);
    res
      .status(500)
      .json({ success: false, message: "Error creating Razorpay order" });
  }
};

// Verify Razorpay payment
export const verifyRazorpayPayment = async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
    req.body;

  const hmac = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET);
  hmac.update(razorpay_order_id + "|" + razorpay_payment_id);
  const generated_signature = hmac.digest("hex");

  if (generated_signature === razorpay_signature) {
    return res.json({
      success: true,
      message: "Payment verified successfully",
    });
  } else {
    return res
      .status(400)
      .json({ success: false, message: "Invalid payment signature" });
  }
};
export const createCODOrder = async (req, res) => {
  const userId = req.userId;
  const { cartItemId } = req.params;

  try {
    const cartItem = await CartItemModel.findOne({
      _id: cartItemId,
      userId,
    }).populate({
      path: "productId",
      populate: { path: "seller", select: "name email upi_id" },
    });

    if (!cartItem)
      return res.status(404).json({ message: "Cart item not found" });

    // Reserve product for 10 mins
    await Product.findByIdAndUpdate(cartItem.productId._id, {
      status: "Reserved",
    });

    const order = await OrderModel.create({
      userId,
      orderId: uuidv4(),
      paymentMethod: "COD",
      products: [
        {
          productId: cartItem.productId._id,
          quantity: cartItem.quantity,
          price: cartItem.productId.price,
          sellerId: cartItem.productId.seller._id,
        },
      ],
      totalAmt: cartItem.productId.price * cartItem.quantity,
      status: "Pending COD Confirmation",
      reservedUntil: new Date(Date.now() + 10 * 60 * 1000),
    });

    await sendEmail({
      sendTo: cartItem.productId.seller.email,
      subject: "New COD Order on CampusKart",
      html: `
        <h3>Hello ${cartItem.productId.seller.name},</h3>
        <p>A buyer has placed a COD order for <strong>${cartItem.productId.name}</strong>.</p>
        <p>Please prepare for shipment.</p>
      `,
    });

    res.json({ success: true, message: "COD order created. Seller notified." });
  } catch (error) {
    console.error(error);
    res
      .status(500)
      .json({ success: false, message: "Error creating COD order" });
  }
};

import express from "express";
import dotenv from "dotenv";
dotenv.config();

import cors from "cors";
import connectDB from "../config/connectDB.js";
import productRoutes from "./routes/productRoutes.js";
import userRoutes from "./routes/user.router.js";
import cookieParser from "cookie-parser";
import cartRoutes from "./routes/cart.route.js";
import orderRoutes from "./routes/order.route.js";

// Import models used in background cleanup
import Product from "./models/Product.js";
import OrderModel from "./models/OrderModel.js";

const app = express();
const PORT = process.env.PORT || 5000;

// Middlewares
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());

// Routes
app.use("/api/products", productRoutes);
app.use("/api/users", userRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);

// DB Connection + Server Start
connectDB()
  .then(() => {
    console.log("✅ Database connected successfully");

    setInterval(async () => {
      const now = new Date();
      const expiredOrders = await OrderModel.find({
        status: "Pending COD Confirmation",
        reservedUntil: { $lt: now },
      });

      for (const order of expiredOrders) {
        const productId = order.products[0]?.productId;
        if (productId) {
          await Product.findByIdAndUpdate(productId, { status: "Available" });
        }
        order.status = "Cancelled (timeout)";
        await order.save();
      }

      if (expiredOrders.length > 0)
        console.log(`⏳ Cancelled ${expiredOrders.length} expired COD orders`);
    }, 60 * 1000);

    // Start server
    app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error("❌ Failed to connect DB:", err);
  });

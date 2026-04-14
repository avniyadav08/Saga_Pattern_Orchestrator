const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

// const app = express();
// app.use(express.json());
// app.use(cors());

// MongoDB Connection
mongoose.connect(process.env.MONGO_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log('Order Service: Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection error:', err));

// Order Schema
const orderSchema = new mongoose.Schema({
  product: String,
  amount: Number,
  status: { type: String, default: 'CREATED' }, // CREATED, CANCELLED
});
const Order = mongoose.model('Order', orderSchema);

// Create Order (Step 1)
app.post('/orders', async (req, res) => {
  try {
    const { product, amount } = req.body;
    const order = new Order({ product, amount });
    await order.save();
    console.log(`[Order Service] Order Created: ${order._id}`);
    res.status(201).json({ success: true, orderId: order._id, amount: order.amount });
  } catch (error) {
    console.error(`[Order Service] Error creating order:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Cancel Order (Compensating Transaction)
app.post('/orders/:id/cancel', async (req, res) => {
  try {
    const { id } = req.params;
    const order = await Order.findByIdAndUpdate(id, { status: 'CANCELLED' }, { new: true });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    console.log(`[Order Service] Order Cancelled: ${id}`);
    res.json({ success: true, message: 'Order cancelled successfully', order });
  } catch (error) {
    console.error(`[Order Service] Error cancelling order:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Order Service running on port ${PORT}`);
});

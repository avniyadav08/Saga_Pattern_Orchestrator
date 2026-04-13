const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

// MongoDB Connection
mongoose.connect(process.env.MONGO_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log('Payment Service: Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection error:', err));

// Payment Schema
const paymentSchema = new mongoose.Schema({
  orderId: String,
  amount: Number,
  status: { type: String, default: 'PROCESSED' }, // PROCESSED, REFUNDED
});
const Payment = mongoose.model('Payment', paymentSchema);

// Process Payment (Step 2)
app.post('/payments', async (req, res) => {
  try {
    const { orderId, amount, forceFailure } = req.body;
    
    // Simulate Random Failure (~30% chance) or Forced Failure
    const isFailure = forceFailure || Math.random() < 0.3;
    if (isFailure) {
      console.log(`[Payment Service] Payment Failed for Order: ${orderId}`);
      return res.status(400).json({ success: false, message: 'Payment processing failed (Simulated)' });
    }

    const payment = new Payment({ orderId, amount });
    await payment.save();
    console.log(`[Payment Service] Payment Processed: ${payment._id} for Order: ${orderId}`);
    res.status(201).json({ success: true, paymentId: payment._id });
  } catch (error) {
    console.error(`[Payment Service] Error processing payment:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Refund Payment (Compensating Transaction)
app.post('/payments/:orderId/refund', async (req, res) => {
  try {
    const { orderId } = req.params;
    const payment = await Payment.findOneAndUpdate({ orderId }, { status: 'REFUNDED' }, { new: true });
    
    if (!payment) {
      // If payment not found, it might have failed before creation, which is fine
      console.log(`[Payment Service] Refund ignored. Payment not found for Order: ${orderId}`);
      return res.json({ success: true, message: 'No payment to refund' });
    }
    
    console.log(`[Payment Service] Payment Refunded for Order: ${orderId}`);
    res.json({ success: true, message: 'Payment refunded successfully', payment });
  } catch (error) {
    console.error(`[Payment Service] Error refunding payment:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3002;
app.listen(PORT, () => {
  console.log(`Payment Service running on port ${PORT}`);
});

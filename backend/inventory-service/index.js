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
}).then(() => console.log('Inventory Service: Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection error:', err));

// Inventory Schema
const inventorySchema = new mongoose.Schema({
  orderId: String,
  product: String,
  status: { type: String, default: 'DEDUCTED' }, // DEDUCTED, RESTORED
});
const Inventory = mongoose.model('Inventory', inventorySchema);

// Deduct Stock (Step 3)
app.post('/inventory/deduct', async (req, res) => {
  try {
    const { orderId, product, forceFailure } = req.body;
    
    // Simulate Random Failure (~30% chance) or Forced Failure
    const isFailure = forceFailure || Math.random() < 0.3;
    if (isFailure) {
      console.log(`[Inventory Service] Failed to deduct stock for Order: ${orderId}`);
      return res.status(400).json({ success: false, message: 'Stock deduction failed (Simulated)' });
    }

    const inventoryRecord = new Inventory({ orderId, product });
    await inventoryRecord.save();
    console.log(`[Inventory Service] Stock Deducted for Order: ${orderId}`);
    res.status(201).json({ success: true, inventoryId: inventoryRecord._id });
  } catch (error) {
    console.error(`[Inventory Service] Error deducting stock:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Restore Stock (Compensating Transaction)
app.post('/inventory/:orderId/restore', async (req, res) => {
  try {
    const { orderId } = req.params;
    const inventoryRecord = await Inventory.findOneAndUpdate({ orderId }, { status: 'RESTORED' }, { new: true });
    
    if (!inventoryRecord) {
      // If none found, might have failed before allocating
      console.log(`[Inventory Service] Restore ignored. Stock not found for Order: ${orderId}`);
      return res.json({ success: true, message: 'No stock to restore' });
    }
    
    console.log(`[Inventory Service] Stock Restored for Order: ${orderId}`);
    res.json({ success: true, message: 'Stock restored successfully', inventoryRecord });
  } catch (error) {
    console.error(`[Inventory Service] Error restoring stock:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3003;
app.listen(PORT, () => {
  console.log(`Inventory Service running on port ${PORT}`);
});

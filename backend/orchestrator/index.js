const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

mongoose.connect(process.env.MONGO_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log('Orchestrator: Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection error:', err));

// Saga State Model
const sagaSchema = new mongoose.Schema({
  product: String,
  amount: Number,
  status: { type: String, default: 'PENDING' }, // PENDING, COMPLETED, FAILED, ROLLED_BACK
  logs: [{
    step: String,
    status: String,
    message: String,
    timestamp: { type: Date, default: Date.now }
  }],
  orderId: String,
  paymentId: String,
  inventoryId: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const Saga = mongoose.model('Saga', sagaSchema);

const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://localhost:3001';
const PAYMENT_SERVICE_URL = process.env.PAYMENT_SERVICE_URL || 'http://localhost:3002';
const INVENTORY_SERVICE_URL = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3003';

const MAX_RETRIES = 3;

// Helper API call with retry mechanism
async function callWithRetry(apiCall, sagaId, stepName) {
  let attempt = 0;
  while (attempt < MAX_RETRIES) {
    try {
      const result = await apiCall();
      return result;
    } catch (error) {
      attempt++;
      console.log(`[Orchestrator] Attempt ${attempt} failed for ${stepName} of Saga ${sagaId}.`);
      
      const saga = await Saga.findById(sagaId);
      saga.logs.push({ step: stepName, status: 'RETRYING', message: `Attempt ${attempt} failed: ${error.message}` });
      await saga.save();

      if (attempt >= MAX_RETRIES) {
        throw new Error(`${stepName} failed after ${MAX_RETRIES} attempts`);
      }
      
      // Wait before retrying (exponential backoff simulated statically)
      await new Promise(res => setTimeout(res, 1000 * attempt));
    }
  }
}

app.post('/start-saga', async (req, res) => {
  const { product, amount, simulateFailureOn } = req.body;
  
  const saga = new Saga({ product, amount });
  saga.logs.push({ step: 'INITIALIZE', status: 'SUCCESS', message: 'Saga started' });
  await saga.save();
  
  // Respond immediately, processing continues in background
  res.status(202).json({ success: true, sagaId: saga._id, message: 'Saga initiated' });
  
  executeSaga(saga, simulateFailureOn);
});

app.get('/sagas', async (req, res) => {
  try {
    const sagas = await Saga.find().sort({ createdAt: -1 }).limit(20);
    res.json(sagas);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function executeSaga(saga, simulateFailureOn) {
  try {
    // ---- STEP 1: CREATE ORDER ----
    saga.logs.push({ step: 'ORDER', status: 'PENDING', message: 'Creating order...' });
    await saga.save();
    
    const orderRes = await callWithRetry(
      () => axios.post(`${ORDER_SERVICE_URL}/orders`, { product: saga.product, amount: saga.amount }),
      saga._id,
      'ORDER'
    );
    saga.orderId = orderRes.data.orderId;
    saga.logs.push({ step: 'ORDER', status: 'SUCCESS', message: `Order created: ${saga.orderId}` });
    await saga.save();

    // ---- STEP 2: PROCESS PAYMENT ----
    saga.logs.push({ step: 'PAYMENT', status: 'PENDING', message: 'Processing payment...' });
    await saga.save();
    
    const forcePaymentFailure = simulateFailureOn === 'PAYMENT';
    const paymentRes = await callWithRetry(
      () => axios.post(`${PAYMENT_SERVICE_URL}/payments`, { orderId: saga.orderId, amount: saga.amount, forceFailure: forcePaymentFailure }),
      saga._id,
      'PAYMENT'
    );
    saga.paymentId = paymentRes.data.paymentId;
    saga.logs.push({ step: 'PAYMENT', status: 'SUCCESS', message: `Payment successful: ${saga.paymentId}` });
    await saga.save();

    // ---- STEP 3: DEDUCT INVENTORY ----
    saga.logs.push({ step: 'INVENTORY', status: 'PENDING', message: 'Deducting inventory...' });
    await saga.save();

    const forceInventoryFailure = simulateFailureOn === 'INVENTORY';
    const inventoryRes = await callWithRetry(
      () => axios.post(`${INVENTORY_SERVICE_URL}/inventory/deduct`, { orderId: saga.orderId, product: saga.product, forceFailure: forceInventoryFailure }),
      saga._id,
      'INVENTORY'
    );
    saga.inventoryId = inventoryRes.data.inventoryId;
    saga.logs.push({ step: 'INVENTORY', status: 'SUCCESS', message: `Inventory deducted: ${saga.inventoryId}` });

    // SUCCESS
    saga.status = 'COMPLETED';
    saga.updatedAt = new Date();
    saga.logs.push({ step: 'FINALIZE', status: 'SUCCESS', message: 'Saga completed successfully' });
    await saga.save();

  } catch (overallError) {
    console.error(`[Orchestrator] Saga ${saga._id} failed. Initiating rollback...`, overallError.message);
    
    saga.status = 'FAILED';
    saga.logs.push({ step: 'ERROR', status: 'FAILED', message: `Saga failed: ${overallError.message}` });
    await saga.save();

    await rollbackSaga(saga);
  }
}

async function rollbackSaga(saga) {
  let rollbackSuccess = true;
  saga.logs.push({ step: 'ROLLBACK_START', status: 'PENDING', message: 'Starting compensating transactions' });
  await saga.save();

  // Reverse Order: Inventory -> Payment -> Order
  // (We only need to compensate what we successfully initiated based on orderId)
  
  if (saga.orderId) {
    try {
      // Restore Inventory
      saga.logs.push({ step: 'ROLLBACK_INVENTORY', status: 'PENDING', message: 'Restoring inventory if deducted' });
      await saga.save();
      await axios.post(`${INVENTORY_SERVICE_URL}/inventory/${saga.orderId}/restore`);
      saga.logs.push({ step: 'ROLLBACK_INVENTORY', status: 'SUCCESS', message: 'Inventory restored' });
      
      // Refund Payment
      saga.logs.push({ step: 'ROLLBACK_PAYMENT', status: 'PENDING', message: 'Refunding payment if processed' });
      await saga.save();
      await axios.post(`${PAYMENT_SERVICE_URL}/payments/${saga.orderId}/refund`);
      saga.logs.push({ step: 'ROLLBACK_PAYMENT', status: 'SUCCESS', message: 'Payment refunded' });
      
      // Cancel Order
      saga.logs.push({ step: 'ROLLBACK_ORDER', status: 'PENDING', message: 'Cancelling order' });
      await saga.save();
      await axios.post(`${ORDER_SERVICE_URL}/orders/${saga.orderId}/cancel`);
      saga.logs.push({ step: 'ROLLBACK_ORDER', status: 'SUCCESS', message: 'Order cancelled' });

    } catch (err) {
      console.error(`[Orchestrator] Rollback failed for Saga ${saga._id}:`, err.message);
      rollbackSuccess = false;
      saga.logs.push({ step: 'ROLLBACK_ERROR', status: 'FAILED', message: `Failed during rollback: ${err.message}` });
    }
  }

  saga.status = rollbackSuccess ? 'ROLLED_BACK' : 'FAILED_ROLLBACK';
  saga.updatedAt = new Date();
  saga.logs.push({ step: 'ROLLBACK_END', status: rollbackSuccess ? 'SUCCESS' : 'FAILED', message: `Saga rollback ${rollbackSuccess ? 'completed' : 'failed'}` });
  await saga.save();
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Saga Orchestrator running on port ${PORT}`));

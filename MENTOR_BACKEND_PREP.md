# Final Submission Mentor Preparation (Backend)

## 1) Project Overview (What you should say in 60 seconds)

This project implements the **Saga Orchestrator Pattern** for distributed transaction management across microservices.

- `orchestrator-service` coordinates the flow.
- `order-service` creates/cancels orders.
- `payment-service` processes/refunds payment.
- `inventory-service` deducts/restores stock.
- Each service has local persistence in MongoDB via Mongoose.
- The orchestrator tracks transaction state and logs in a `Saga` document.

Key reason for Saga: in microservices, we do not have a single ACID transaction across databases, so we use a sequence of local transactions plus **compensating transactions** for rollback.

---

## 2) Architecture and Flow (Mentor may ask)

### Q1. Why did you choose Saga Orchestrator instead of Choreography?
**Answer:**
I selected orchestration because it gives a single control point for complex multi-step business flows, retry strategy, and rollback logic. This makes failure handling explicit and easier to observe in one place (`orchestrator-service`), which is useful for academic demonstration and debugging.

### Q2. What is the exact success path in your implementation?
**Answer:**
1. Client calls `POST /start-saga`.
2. Orchestrator creates a Saga record with `PENDING`.
3. Orchestrator calls order service (`/orders`).
4. Orchestrator calls payment service (`/payments`).
5. Orchestrator calls inventory service (`/inventory/deduct`).
6. If all succeed, Saga status becomes `COMPLETED`.

### Q3. What is the rollback path?
**Answer:**
If payment or inventory fails after max retries, orchestrator marks Saga as failed and triggers compensating operations in reverse order:
1. inventory restore (`/inventory/:orderId/restore`)
2. payment refund (`/payments/:orderId/refund`)
3. order cancel (`/orders/:id/cancel`)

If rollback completes, Saga status is `ROLLED_BACK`; otherwise `FAILED_ROLLBACK`.

---

## 3) Important Backend Code You Should Explain

### 3.1 Orchestrator State Model

```js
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
```

**What to say:**  
I persist each Saga with step-level logs to provide traceability and auditability. This lets frontend and mentor clearly see retries, failures, and rollback events.

### 3.2 Retry Mechanism

```js
const MAX_RETRIES = 3;

async function callWithRetry(apiCall, sagaId, stepName) {
  let attempt = 0;
  while (attempt < MAX_RETRIES) {
    try {
      const result = await apiCall();
      return result;
    } catch (error) {
      attempt++;
      const saga = await Saga.findById(sagaId);
      saga.logs.push({ step: stepName, status: 'RETRYING', message: `Attempt ${attempt} failed: ${error.message}` });
      await saga.save();

      if (attempt >= MAX_RETRIES) {
        throw new Error(`${stepName} failed after ${MAX_RETRIES} attempts`);
      }
      await new Promise(res => setTimeout(res, 1000 * attempt));
    }
  }
}
```

**What to say:**  
Each external service call retries up to three times with increasing wait. This models transient fault tolerance before deciding the step has permanently failed.

### 3.3 Async Saga Start (Non-blocking API)

```js
app.post('/start-saga', async (req, res) => {
  const { product, amount, simulateFailureOn } = req.body;

  const saga = new Saga({ product, amount });
  saga.logs.push({ step: 'INITIALIZE', status: 'SUCCESS', message: 'Saga started' });
  await saga.save();

  res.status(202).json({ success: true, sagaId: saga._id, message: 'Saga initiated' });
  executeSaga(saga, simulateFailureOn);
});
```

**What to say:**  
I return `202 Accepted` immediately so the request is non-blocking, then process the workflow asynchronously.

### 3.4 Rollback Logic

```js
async function rollbackSaga(saga) {
  let rollbackSuccess = true;
  saga.logs.push({ step: 'ROLLBACK_START', status: 'PENDING', message: 'Starting compensating transactions' });
  await saga.save();

  if (saga.orderId) {
    try {
      await axios.post(`${INVENTORY_SERVICE_URL}/inventory/${saga.orderId}/restore`);
      await axios.post(`${PAYMENT_SERVICE_URL}/payments/${saga.orderId}/refund`);
      await axios.post(`${ORDER_SERVICE_URL}/orders/${saga.orderId}/cancel`);
    } catch (err) {
      rollbackSuccess = false;
      saga.logs.push({ step: 'ROLLBACK_ERROR', status: 'FAILED', message: `Failed during rollback: ${err.message}` });
    }
  }

  saga.status = rollbackSuccess ? 'ROLLED_BACK' : 'FAILED_ROLLBACK';
  await saga.save();
}
```

**What to say:**  
Compensation happens in reverse business order to restore consistency as much as possible.

### 3.5 Example Local Transaction + Compensation (Order Service)

```js
app.post('/orders', async (req, res) => {
  const { product, amount } = req.body;
  const order = new Order({ product, amount });
  await order.save();
  res.status(201).json({ success: true, orderId: order._id, amount: order.amount });
});

app.post('/orders/:id/cancel', async (req, res) => {
  const { id } = req.params;
  const order = await Order.findByIdAndUpdate(id, { status: 'CANCELLED' }, { new: true });
  res.json({ success: true, order });
});
```

**What to say:**  
Each service has its own local transaction and matching compensating endpoint.

---

## 4) Mentor Viva Questions with Strong Answers

### Core Concepts
1. **What problem does Saga solve?**  
   It solves distributed transaction consistency when a single ACID transaction across multiple microservices/databases is not feasible.

2. **Difference between ACID transaction and Saga?**  
   ACID uses atomic commit in one DB scope. Saga is eventual consistency through a sequence of local commits + compensations.

3. **What is compensating transaction?**  
   A semantic undo action (e.g., refund payment, cancel order) to counteract a previously successful local transaction.

4. **Is Saga truly atomic?**  
   No. It is eventually consistent; temporary inconsistency can exist during execution or retries.

5. **Why is idempotency important in compensation APIs?**  
   Because retries and duplicate messages can occur; endpoints should be safe when called more than once.

### Project-Specific
6. **How did you track Saga progress?**  
   I stored each step and status in `logs[]` inside Saga documents in MongoDB.

7. **Why return `202` on `/start-saga`?**  
   Saga is long-running and asynchronous. `202` indicates accepted request and background processing.

8. **How do you simulate failure for demo?**  
   Payment/inventory use random failure (`Math.random() < 0.3`) and forced failure flags (`forceFailure`) for deterministic rollback demos.

9. **How many retries and why?**  
   Three retries (`MAX_RETRIES = 3`) to handle transient faults while avoiding endless loops.

10. **How do you determine what to rollback?**  
    Based on saved IDs (like `orderId`). If a prior step did not happen, compensation safely no-ops.

11. **What if rollback itself fails?**  
    Saga is marked `FAILED_ROLLBACK`, and logs capture the failed rollback step for operational follow-up.

12. **What consistency model is used?**  
    Eventual consistency. System converges to consistent state after retries/compensation.

13. **What are your service boundaries?**  
    Order, payment, and inventory are separate bounded contexts with own APIs and persistence concerns.

14. **How is observability achieved in this implementation?**  
    Through persisted saga logs and service console logs that show step-by-step execution and rollback.

15. **How would you scale orchestrator?**  
    Make workflow execution idempotent, externalize locks/state coordination, and use message queues or workflow engines.

### System Design / Improvement Questions
16. **What are current limitations?**  
    No auth/security, no message broker, no centralized tracing, and no strict idempotency keys.

17. **How would you make this production-grade?**  
    Add outbox pattern, queue-based communication, distributed tracing, dead-letter handling, and stronger validation.

18. **How would you prevent duplicate saga starts?**  
    Use idempotency keys from client, unique constraints, and request deduplication logic.

19. **How do you handle partial service outages?**  
    Retry with backoff, circuit breaker, timeout policies, and fallback to compensation if failure persists.

20. **Would choreography be better here?**  
    Choreography can reduce central coupling but increases distributed complexity; orchestration is clearer for controlled workflow and demo.

---

## 5) Endpoints You Must Memorize

### Orchestrator
- `POST /start-saga`
- `GET /sagas`

### Order Service
- `POST /orders`
- `POST /orders/:id/cancel`

### Payment Service
- `POST /payments`
- `POST /payments/:orderId/refund`

### Inventory Service
- `POST /inventory/deduct`
- `POST /inventory/:orderId/restore`

---

## 6) Demo Script for Mentor (Step-by-Step)

1. Explain architecture diagram in words (orchestrator + three services + MongoDB).
2. Show happy path from frontend (no forced failure).
3. Show saga logs moving to `COMPLETED`.
4. Trigger forced payment failure.
5. Explain retry attempts in logs.
6. Show rollback execution and final `ROLLED_BACK` status.
7. Trigger forced inventory failure and explain payment refund + order cancel sequence.
8. Conclude with trade-offs and future improvements.

---

## 7) Tough Questions Mentor Might Ask (with concise responses)

### Q: How do you ensure exactly-once execution?
**A:** Currently not guaranteed. In production I would add idempotency keys and dedupe storage at each service endpoint.

### Q: Why not use distributed 2PC?
**A:** 2PC introduces coordination overhead and availability concerns across microservices. Saga is more suitable for high-availability distributed systems with business-level compensation.

### Q: What if orchestrator crashes mid-flow?
**A:** Because saga state is persisted in MongoDB, recovery logic can resume or reconcile incomplete workflows by scanning non-terminal states.

### Q: Why is compensation reverse order?
**A:** To unwind side effects safely in inverse dependency order (last successful side effect is reversed first).

### Q: How do you test failure paths?
**A:** I included deterministic forced-failure flags (`simulateFailureOn`) and random failure simulation to validate rollback and retry behavior.

---

## 8) Final Submission Points You Can Say

- Implemented distributed transaction handling with Saga Orchestrator.
- Added retry and compensating transaction flow.
- Persisted Saga logs for traceability and debugging.
- Demonstrated both happy path and rollback scenarios.
- Built clear microservice boundaries with explicit APIs.

---

## 9) Quick Revision Checklist (Before Meeting)

- Know all endpoint names and ports (`3000` to `3003`).
- Remember why `202 Accepted` is used.
- Be ready to explain eventual consistency vs ACID.
- Be ready to explain retry + rollback sequence.
- Be ready with 2-3 production improvements.

---

## 10) Appendix: Ports and Services

- Orchestrator: `3000`
- Order Service: `3001`
- Payment Service: `3002`
- Inventory Service: `3003`
- Frontend (Vite): `5173`

This file is prepared specifically for backend viva and final mentor demonstration.

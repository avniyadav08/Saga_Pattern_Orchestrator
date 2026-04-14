# Saga Orchestrator Pattern with Microservices

This project implements a fully functional Saga Architecture (Orchestrator Pattern) to manage distributed transactions across microservices.

<!-- ## Architecture Structure -->

- **Saga Orchestrator Service**: The central controller coordinating the transactional steps. Maintains local state in MongoDB and triggers rollback on failure.
- **Order Service**: Creates an order. Compensating transaction cancels it.
- **Payment Service**: Processes payment. Includes random failure simulation. Compensating transaction refunds it.
- **Inventory Service**: Deducts inventory stock. Includes random failure simulation. Compensating transaction restores the stock.
- **Frontend Dashboard**: A React + Vite dashboard displaying realtime Saga state and execution logs (Order -> Payment -> Inventory).

## Prerequisites

- Docker and Docker Compose

## How to Run

1. Open a terminal in the root of the project.
2. Run the application suite via Docker Compose:
   ```bash
   docker-compose up -d --build
   ```
3. Allow a few moments for the MongoDB database and Node.js microservices to fully boot.
4. Access the frontend dashboard located at: [http://localhost:5173/](http://localhost:5173/)

## Using the Dashboard

1. **Happy Path:** Make sure "No Forced Failures (Happy Path)" is selected and click "Start Transaction". You will see the entire transaction succeed.
2. **Forced Rollback (Payment):** Select "Force Payment Failure" and start a transaction. The Orchestrator will:
   - Create Order successfully
   - Fail at Payment (re-attempting up to 3 times)
   - Abort overall and trigger compensating rollback (Cancels the Order)
3. **Forced Rollback (Inventory):** Select "Force Inventory Failure" and start a transaction. The Orchestrator will:
   - Create Order successfully
   - Process Payment successfully
   - Fail at Inventory
   - Abort overall and trigger compensating rollbacks (Refund Payment, then Cancel Order).

## Logs and Tracing

You can view the sequential execution paths inside the log viewer directly on the frontend UI card for each transaction. To see backend terminal output, you can use:
```bash
docker-compose logs -f orchestrator
```

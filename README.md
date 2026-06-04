# Apt Sync - Real-Time Database Event Propagation System

This project is a complete real-time database event propagation system designed for the **Apt Interview Assignment**. 

The goal of this system is to automatically propagate changes (`INSERT`, `UPDATE`, `DELETE`) in the database `orders` table to all connected clients in real-time, completely avoiding polling.

---

## ⚡ Key Highlights
* **Zero-Setup Default**: Runs instantly out of the box using a JSON Trigger Database. No native compile steps, python install, or DB server setups required.
* **Production-Grade Adaptability**: Seamlessly switches to native **PostgreSQL** with real database-level triggers and standard `LISTEN` / `NOTIFY` events by editing a configuration variable.
* **Full-Loop Web Dashboard**: A premium, glassmorphic dark-theme dashboard featuring real-time row transitions, live event stream logs, cognitive counters, and direct status buttons to trigger DB changes in-place.
* **Independent CLI Subscriber**: A terminal utility that connects to the stream and outputs database operations dynamically with colored ANSI schemas.
* **External Load Simulator**: An automated script to generate continuous database writes and showcase the event pipe under live conditions.

---

## 🏗️ System Architecture

```
                                  +-------------------+
                                  |   DB Simulator    |
                                  | (HTTP REST Calls) |
                                  +---------+---------+
                                            |
                                            v
+-------------------+             +---------+---------+             +--------------------+
|  Web Dashboard    +<===========>+  Express Server   +<===========>+   CLI Subscriber   |
| (React/HTML UI)   | WebSockets  |  & WS Broadcast   | WebSockets  | (Terminal Client)  |
+-------------------+             +---------+---------+             +--------------------+
                                            |
                                            v
                                  +---------+---------+
                                  | Database Adapter  |
                                  |  (db.js interface)|
                                  +----+-----------+--+
                                       |           |
                      (Default Mode)   |           |   (PostgreSQL Mode)
                                       v           v
                          +------------+--+     +--+------------+
                          |   JSON DB     |     |  PostgreSQL   |
                          | (orders_db)   |     |  (PG Engine)  |
                          +-------+-------+     +-------+-------+
                                  |                     |
                                  v                     v
                          +-------+-------+     +-------+-------+
                          |  JS Triggers  |     |  SQL Triggers |
                          |  (Emulated)   |     | (LISTEN/NOTIFY|
                          +---------------+     +---------------+
```

### Flow of Execution
1. **Mutation**: A database write occurs via the Web UI, the simulator script, or a raw database client.
2. **Trigger Activation**: Inside the database layer, an `AFTER INSERT`, `AFTER UPDATE`, or `AFTER DELETE` trigger fires.
3. **App Notification**:
   * **JSON DB**: The trigger executes a registered callback function passing the affected row data.
   * **PostgreSQL**: The SQL trigger executes `pg_notify('order_updates', payload::text)`. The server's `LISTEN` client receives the notification.
4. **WebSocket Broadcast**: The Node.js WebSocket server captures this event and pushes the JSON payload to all connected WebSocket clients.
5. **Client Rendering**: Connected CLI subscribers and web dashboards receive the event, updating their displays with micro-animations instantly.

---

## 🧠 Design Thinking & Rationale

### 1. Database-Level Triggers vs. Application-Level Events
* **Why Database Triggers?** In many systems, developers emit event messages from their Express routes (e.g. `sendWSUpdate()` in the POST handler). However, this bypasses changes made outside the application code—such as manual queries in a DB console, database migrations, third-party analytics pipelines, or worker scripts.
* By using **Database-Level Triggers** (Postgres `pg_notify` / adapter hooks), the database acts as the single source of truth. *Any* operation modifying the table triggers an update, guaranteeing correctness, completeness, and auditability.

### 2. PostgreSQL `LISTEN`/`NOTIFY` for Enterprise Scalability
* For our production adapter, PostgreSQL's `LISTEN` and `NOTIFY` are used. Since the notifications run at the database socket level, they are extremely lightweight and transactional.
* **Scale-Out Strategy**: If our backend scales to 10 instances behind a load balancer, each backend instance will establish a `LISTEN order_updates` connection to Postgres. When a trigger executes a write on *any* node, the database broadcasts it to *all* listening backend servers, which then push it to their respective WebSocket clients. This solves the horizontal scaling problem without requiring redis-pubsub or extra infrastructure.

### 3. Server-Sent Events (SSE) vs. WebSockets
* While Server-Sent Events (SSE) is simpler for unidirectional push, we selected **WebSockets**. WebSockets allows full-duplex communication on a single TCP channel. This permits bidirectional commands in the future and handles connection handshakes efficiently. The dashboard dashboard utilizes native browser `WebSocket` APIs for zero third-party client weight.

---

## 🛠️ File Structure
* [db.js](file:///c:/Users/Admin/OneDrive/Desktop/Task/db.js) - Contains schema structures, table definitions, database triggers, and operations for both JSON DB and PostgreSQL.
* [server.js](file:///c:/Users/Admin/OneDrive/Desktop/Task/server.js) - Initialises Express routes, static asset delivery, and the WebSocket broadcaster.
* [cli-client.js](file:///c:/Users/Admin/OneDrive/Desktop/Task/cli-client.js) - An independent console client to inspect updates with colored ANSI logging.
* [simulator.js](file:///c:/Users/Admin/OneDrive/Desktop/Task/simulator.js) - Continuous load simulator simulating user checkouts and shipping transitions.
* [public/](file:///c:/Users/Admin/OneDrive/Desktop/Task/public) - The Web Dashboard assets (HTML, CSS styling, UI animations logic).

---

## 🚀 Running the Project

### 1. Setup
Install the dependencies (Express, ws, pg, dotenv):
```bash
npm install
```

### 2. Start the Backend Server
This runs the web server on [http://localhost:3000](http://localhost:3000) and starts the WebSocket server on `ws://localhost:3000`:
```bash
npm start
```

### 3. Launch the Web Dashboard
Simply open [http://localhost:3000](http://localhost:3000) in your web browser. You will see:
* The current list of orders (loaded on initial page load).
* A **Pulsing Green status badge** confirming WebSocket connectivity.
* A form to create custom orders, and inline action buttons (Ship, Deliver, Delete) on each order row.
* A live scrolling database trigger log showing incoming payloads.

### 4. Run the CLI Subscriber (Optional)
In a separate terminal window, launch the command line subscriber to watch updates in real time:
```bash
npm run cli
```

### 5. Start the Database Simulator (Optional)
In another terminal window, start the automated load simulator:
```bash
npm run simulate
```
Watch the Web Dashboard and the CLI subscriber instantly light up with highlighted animations as rows are created, updated, and deleted!

---

## 🐘 Configuring PostgreSQL (Optional)
To use a real PostgreSQL database instead of the JSON Trigger Database:

1. Create a `.env` file in the project root:
   ```env
   DB_TYPE=postgres
   DATABASE_URL=postgresql://username:password@localhost:5432/dbname
   PORT=3000
   ```
2. Restart the backend server. It will detect the configuration, establish a connection to your PostgreSQL database, automatically build the `orders` table, hook the Postgres trigger functions, run `LISTEN order_updates`, and wait for changes.
3. You can execute manual updates directly inside your PGAdmin, psql CLI, or other clients:
   ```sql
   INSERT INTO orders (customer_name, product_name, status) VALUES ('Bruce Wayne', 'Batmobile', 'pending');
   UPDATE orders SET status = 'shipped' WHERE id = 1;
   ```
   You will see these updates stream onto your browser dashboard and CLI client *instantly*!

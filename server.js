const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const dotenv = require('dotenv');
const { initDatabase, getDb } = require('./db');

// Load environment variables
dotenv.config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Store connected WebSocket clients
const clients = new Set();

// WebSocket connection handler
wss.on('connection', (ws, req) => {
  const clientIp = req.socket.remoteAddress;
  console.log(`[WS] Client connected from IP: ${clientIp} (Total clients: ${clients.size + 1})`);
  clients.add(ws);

  // Send initial connection acknowledgement
  ws.send(JSON.stringify({
    event: 'connected',
    message: 'Successfully connected to order update stream.',
    timestamp: new Date().toISOString()
  }));

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[WS] Client disconnected. (Total clients: ${clients.size})`);
  });

  ws.on('error', (err) => {
    console.error('[WS ERROR] Client error:', err);
    clients.delete(ws);
  });
});

/**
 * Broadcasts database event payloads to all connected WebSocket clients.
 * @param {Object} payload The change payload emitted by the database triggers.
 */
function broadcastDbUpdate(payload) {
  const messageString = JSON.stringify({
    event: 'db_change',
    ...payload,
    timestamp: new Date().toISOString()
  });

  console.log(`[WS BROADCAST] Pushing ${payload.operation} event of Order #${payload.id} to ${clients.size} clients.`);
  
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(messageString);
    }
  }
}

// REST API Endpoints
// Fetch all orders
app.get('/api/orders', async (req, res) => {
  try {
    const db = getDb();
    const orders = await db.getOrders();
    res.json({ success: true, count: orders.length, data: orders });
  } catch (err) {
    console.error('[API ERROR] Failed to fetch orders:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Create a new order
app.post('/api/orders', async (req, res) => {
  try {
    const { customer_name, product_name, status } = req.body;
    if (!customer_name || !product_name) {
      return res.status(400).json({ success: false, error: 'customer_name and product_name are required' });
    }

    const db = getDb();
    const id = await db.createOrder(customer_name, product_name, status || 'pending');
    res.status(201).json({ success: true, id, message: 'Order created successfully.' });
  } catch (err) {
    console.error('[API ERROR] Failed to create order:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Update order status
app.put('/api/orders/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!status || !['pending', 'shipped', 'delivered'].includes(status)) {
      return res.status(400).json({ success: false, error: "Valid status ('pending', 'shipped', 'delivered') is required" });
    }

    const db = getDb();
    const updated = await db.updateOrderStatus(id, status);
    if (!updated) {
      return res.status(404).json({ success: false, error: `Order with ID ${id} not found` });
    }

    res.json({ success: true, message: 'Order status updated successfully.' });
  } catch (err) {
    console.error('[API ERROR] Failed to update order:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete an order
app.delete('/api/orders/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = getDb();
    const deleted = await db.deleteOrder(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: `Order with ID ${id} not found` });
    }

    res.json({ success: true, message: 'Order deleted successfully.' });
  } catch (err) {
    console.error('[API ERROR] Failed to delete order:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Serve frontend routing fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialize DB and start HTTP/WS Server
async function start() {
  try {
    // Initialise database and hook triggers into WebSocket broadcast function
    const db = await initDatabase(broadcastDbUpdate);
    console.log(`[SYSTEM] Database adapter initialized. Mode: ${db.type.toUpperCase()}`);

    server.listen(PORT, () => {
      console.log(`[SYSTEM] Server listening on http://localhost:${PORT}`);
      console.log(`[SYSTEM] WebSocket Server is active on ws://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[CRITICAL] System startup failure:', err);
    process.exit(1);
  }
}

start();

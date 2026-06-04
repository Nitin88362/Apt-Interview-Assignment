const fs = require('fs');
const path = require('path');
require('dotenv').config();

let dbInstance = null;
let dbType = process.env.DB_TYPE || 'json'; // 'json' or 'postgres'

/**
 * Initialize the database and setup change triggers.
 * @param {Function} onUpdateCallback Callback function invoked when database changes occur.
 */
async function initDatabase(onUpdateCallback) {
  if (dbType === 'postgres') {
    return initPostgres(onUpdateCallback);
  } else {
    return initJsonDb(onUpdateCallback);
  }
}

/**
 * Initialize a lightweight JSON database with change triggers.
 */
function initJsonDb(onUpdateCallback) {
  const dbPath = path.resolve(__dirname, 'orders_db.json');
  console.log(`[DB] Initializing JSON Database at: ${dbPath}`);

  // Default seed data
  const defaultData = {
    nextId: 4,
    orders: [
      { id: 1, customer_name: 'Alice Johnson', product_name: 'Wireless Headphones', status: 'pending', updated_at: new Date(Date.now() - 3600000 * 2).toISOString() },
      { id: 2, customer_name: 'Bob Smith', product_name: 'Ergonomic Keyboard', status: 'shipped', updated_at: new Date(Date.now() - 3600000).toISOString() },
      { id: 3, customer_name: 'Charlie Brown', product_name: 'UltraWide Monitor', status: 'delivered', updated_at: new Date().toISOString() }
    ]
  };

  // Load from file or create new with seed data
  let dbData;
  if (fs.existsSync(dbPath)) {
    try {
      dbData = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      console.log(`[DB] Loaded ${dbData.orders.length} orders from database file.`);
    } catch (err) {
      console.error('[DB ERROR] Failed to parse database file, resetting to default.', err);
      dbData = defaultData;
      saveDb(dbPath, dbData);
    }
  } else {
    console.log('[DB] Database file not found, seeding database.');
    dbData = defaultData;
    saveDb(dbPath, dbData);
  }

  function saveDb(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  // Trigger emitter helper
  function triggerChangeEvent(operation, orderId, orderData) {
    try {
      const payload = {
        operation,
        id: orderId,
        data: orderData
      };
      console.log(`[DB TRIGGER] Captured JSON Database ${operation} event for Order ID ${orderId}`);
      onUpdateCallback(payload);
    } catch (err) {
      console.error('[DB TRIGGER ERROR] Failed to run trigger callback:', err);
    }
  }

  dbInstance = {
    type: 'json',
    getOrders: () => {
      // Return sorted by updated_at descending
      return [...dbData.orders].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    },
    createOrder: (customerName, productName, status = 'pending') => {
      const newOrder = {
        id: dbData.nextId++,
        customer_name: customerName,
        product_name: productName,
        status: status,
        updated_at: new Date().toISOString()
      };
      dbData.orders.push(newOrder);
      saveDb(dbPath, dbData);

      // Fire database INSERT trigger
      triggerChangeEvent('INSERT', newOrder.id, newOrder);
      return newOrder.id;
    },
    updateOrderStatus: (id, status) => {
      const order = dbData.orders.find(o => o.id === Number(id));
      if (!order) return false;

      order.status = status;
      order.updated_at = new Date().toISOString();
      saveDb(dbPath, dbData);

      // Fire database UPDATE trigger
      triggerChangeEvent('UPDATE', order.id, order);
      return true;
    },
    deleteOrder: (id) => {
      const index = dbData.orders.findIndex(o => o.id === Number(id));
      if (index === -1) return false;

      const deletedOrder = dbData.orders[index];
      dbData.orders.splice(index, 1);
      saveDb(dbPath, dbData);

      // Fire database DELETE trigger
      triggerChangeEvent('DELETE', Number(id), deletedOrder);
      return true;
    }
  };

  return dbInstance;
}

/**
 * Initialize PostgreSQL database and setup LISTEN/NOTIFY triggers.
 */
async function initPostgres(onUpdateCallback) {
  const { Client } = require('pg');
  const connectionString = process.env.DATABASE_URL;
  
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required for PostgreSQL mode.');
  }

  console.log('[DB] Connecting to PostgreSQL database...');
  const client = new Client({ connectionString });
  await client.connect();
  console.log('[DB] Connected to PostgreSQL.');

  // Create table
  await client.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      customer_name VARCHAR(255) NOT NULL,
      product_name VARCHAR(255) NOT NULL,
      status VARCHAR(50) CHECK(status IN ('pending', 'shipped', 'delivered')) NOT NULL DEFAULT 'pending',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create pg_notify trigger function
  await client.query(`
    CREATE OR REPLACE FUNCTION notify_order_change()
    RETURNS trigger AS $$
    DECLARE
      payload json;
    BEGIN
      IF TG_OP = 'DELETE' THEN
        payload = json_build_object(
          'operation', TG_OP,
          'id', OLD.id,
          'data', row_to_json(OLD)
        );
      ELSE
        payload = json_build_object(
          'operation', TG_OP,
          'id', NEW.id,
          'data', row_to_json(NEW)
        );
      END IF;
      PERFORM pg_notify('order_updates', payload::text);
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);

  // Attach trigger to table
  await client.query('DROP TRIGGER IF EXISTS orders_change_trigger ON orders');
  await client.query(`
    CREATE TRIGGER orders_change_trigger
    AFTER INSERT OR UPDATE OR DELETE ON orders
    FOR EACH ROW EXECUTE FUNCTION notify_order_change();
  `);

  console.log('[DB] PostgreSQL triggers registered.');

  // Start listening to pg_notify channel
  await client.query('LISTEN order_updates');
  console.log('[DB] Listening to PostgreSQL channel: "order_updates"');

  // Handle notifications from PostgreSQL
  client.on('notification', (msg) => {
    if (msg.channel === 'order_updates') {
      try {
        const payload = JSON.parse(msg.payload);
        console.log(`[DB TRIGGER] Captured PostgreSQL notify event on channel ${msg.channel}`);
        onUpdateCallback(payload);
      } catch (err) {
        console.error('[DB TRIGGER ERROR] Failed to parse PG notification payload:', err);
      }
    }
  });

  dbInstance = {
    type: 'postgres',
    getOrders: async () => {
      const res = await client.query('SELECT * FROM orders ORDER BY updated_at DESC');
      return res.rows;
    },
    createOrder: async (customerName, productName, status = 'pending') => {
      const res = await client.query(
        'INSERT INTO orders (customer_name, product_name, status, updated_at) VALUES ($1, $2, $3, NOW()) RETURNING id',
        [customerName, productName, status]
      );
      return res.rows[0].id;
    },
    updateOrderStatus: async (id, status) => {
      const res = await client.query(
        'UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2',
        [status, id]
      );
      return res.rowCount > 0;
    },
    deleteOrder: async (id) => {
      const res = await client.query('DELETE FROM orders WHERE id = $1', [id]);
      return res.rowCount > 0;
    }
  };

  return dbInstance;
}

module.exports = {
  initDatabase,
  getDb: () => {
    if (!dbInstance) {
      throw new Error('Database has not been initialized. Call initDatabase first.');
    }
    return dbInstance;
  }
};

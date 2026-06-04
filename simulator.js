require('dotenv').config();

const PORT = process.env.PORT || 3000;
const API_URL = `http://localhost:${PORT}/api/orders`;

// Seed data
const CUSTOMERS = [
  'Emma Watson', 'James Smith', 'Sophia Garcia', 'Liam Martinez', 
  'Olivia Davis', 'Noah Rodriguez', 'Ava Wilson', 'Lucas Anderson', 
  'Isabella Taylor', 'Mason Thomas', 'Mia White', 'Ethan Harris'
];

const PRODUCTS = [
  'Bluetooth Speaker', 'Smart Watch', 'Leather Wallet', 'USB-C Hub', 
  'Water Bottle', 'Coffee Mug', 'Desk Organizer', 'Phone Stand', 
  'Notebook', 'Wireless Mouse', 'Laptop Stand', 'Travel Backpack'
];

const STATUSES = ['pending', 'shipped', 'delivered'];

// Utility to sleep for a bit
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Random integer helper
const randomInt = (max) => Math.floor(Math.random() * max);

// Colors for terminal log
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  magenta: '\x1b[35m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m'
};

async function simulate() {
  console.log(colors.magenta + colors.bright + '==================================================' + colors.reset);
  console.log(colors.magenta + colors.bright + '        Database Change Simulator (Active)        ' + colors.reset);
  console.log(colors.magenta + colors.bright + '==================================================' + colors.reset);
  console.log(`Target API URL: ${API_URL}`);
  console.log('Press Ctrl+C to terminate simulator.\n');

  while (true) {
    try {
      // 1. Fetch current orders to decide whether to update or delete
      const getResponse = await fetch(API_URL);
      if (!getResponse.ok) throw new Error(`HTTP Error fetching orders: ${getResponse.status}`);
      const result = await getResponse.json();
      const orders = result.data || [];

      // Determine action: 
      // 0: Create (50% chance)
      // 1: Update (35% chance)
      // 2: Delete (15% chance, if we have enough orders)
      let action = 0;
      const rand = Math.random();
      if (rand < 0.5) {
        action = 0;
      } else if (rand < 0.85 && orders.length > 0) {
        action = 1;
      } else if (orders.length > 5) {
        action = 2; // Only delete if we have a decent number of orders
      } else {
        action = 0;
      }

      if (action === 0) {
        // CREATE ORDER
        const customer = CUSTOMERS[randomInt(CUSTOMERS.length)];
        const product = PRODUCTS[randomInt(PRODUCTS.length)];
        const status = STATUSES[0]; // Start at pending

        console.log(`[SIMULATOR] Sending POST request to create order for ${customer}...`);
        
        const response = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ customer_name: customer, product_name: product, status })
        });
        
        if (response.ok) {
          const resData = await response.json();
          console.log(colors.green + `✔ [SIMULATOR] Successfully created Order #${resData.id} for ${customer} (${product})` + colors.reset);
        } else {
          console.error(colors.red + `✘ [SIMULATOR] Create order failed with status: ${response.status}` + colors.reset);
        }
      } 
      else if (action === 1) {
        // UPDATE STATUS
        // Pick a random order
        const order = orders[randomInt(orders.length)];
        
        // Advance status logically: pending -> shipped -> delivered -> pending (cycle)
        const currentIdx = STATUSES.indexOf(order.status);
        const nextStatus = STATUSES[(currentIdx + 1) % STATUSES.length];

        console.log(`[SIMULATOR] Sending PUT request to update Order #${order.id} status to '${nextStatus}'...`);

        const response = await fetch(`${API_URL}/${order.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus })
        });

        if (response.ok) {
          console.log(colors.yellow + `✔ [SIMULATOR] Successfully updated Order #${order.id} status to ${nextStatus}` + colors.reset);
        } else {
          console.error(colors.red + `✘ [SIMULATOR] Update order #${order.id} failed with status: ${response.status}` + colors.reset);
        }
      } 
      else if (action === 2) {
        // DELETE ORDER
        // Pick a random order (prefer older ones, e.g. at the bottom of the list, which is top in DESC list)
        // Let's just pick one from the end of the fetched array (which is the oldest since we sort DESC)
        const oldestOrder = orders[orders.length - 1];

        console.log(`[SIMULATOR] Sending DELETE request for Order #${oldestOrder.id}...`);

        const response = await fetch(`${API_URL}/${oldestOrder.id}`, {
          method: 'DELETE'
        });

        if (response.ok) {
          console.log(colors.red + `✔ [SIMULATOR] Successfully deleted Order #${oldestOrder.id} (${oldestOrder.customer_name})` + colors.reset);
        } else {
          console.error(colors.red + `✘ [SIMULATOR] Delete order #${oldestOrder.id} failed with status: ${response.status}` + colors.reset);
        }
      }

    } catch (err) {
      console.error(colors.red + `[SIMULATOR ERROR] Failed in loop execution: ${err.message}` + colors.reset);
      console.log('Check if the backend server is running on http://localhost:3000');
    }

    // Wait between 3 to 6 seconds before next update
    const waitTime = 3000 + randomInt(3000);
    await sleep(waitTime);
  }
}

// Start simulation
simulate();

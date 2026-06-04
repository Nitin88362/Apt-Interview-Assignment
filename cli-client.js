const WebSocket = require('ws');
require('dotenv').config();

const PORT = process.env.PORT || 3000;
const WS_URL = `ws://localhost:${PORT}`;

// Console formatting helpers (ANSI escape codes)
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  gray: '\x1b[90m',
  bgBlack: '\x1b[40m'
};

function logHeader() {
  console.log('\n' + colors.cyan + colors.bright + '==================================================' + colors.reset);
  console.log(colors.cyan + colors.bright + '   Real-Time Database Change Subscriber (CLI)     ' + colors.reset);
  console.log(colors.cyan + colors.bright + '==================================================' + colors.reset);
  console.log(colors.gray + `Connecting to: ${WS_URL}` + colors.reset);
  console.log(colors.gray + 'Waiting for database changes (INSERT, UPDATE, DELETE)...' + colors.reset + '\n');
}

function connect() {
  const ws = new WebSocket(WS_URL);

  ws.on('open', () => {
    console.log(colors.green + colors.bright + '✔ [CONNECTED] ' + colors.reset + colors.cyan + `Real-time WebSocket link established.` + colors.reset);
  });

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());
      
      // Welcome connection message
      if (message.event === 'connected') {
        console.log(colors.cyan + `ℹ [SERVER INFO] ${message.message} (${message.timestamp})` + colors.reset);
        return;
      }

      // DB Change notifications
      if (message.event === 'db_change') {
        const { operation, id, data: order, timestamp } = message;
        const formattedTime = new Date(timestamp).toLocaleTimeString();
        
        switch (operation) {
          case 'INSERT':
            console.log(
              colors.green + colors.bright + `✚ [INSERT] ` + colors.reset +
              `Order ` + colors.green + `#${id}` + colors.reset + ` created! ` +
              `Customer: ` + colors.bright + `${order.customer_name}` + colors.reset +
              ` | Product: ` + colors.bright + `${order.product_name}` + colors.reset +
              ` | Status: ` + colors.cyan + `${order.status}` + colors.reset +
              colors.gray + ` [${formattedTime}]` + colors.reset
            );
            break;
            
          case 'UPDATE':
            console.log(
              colors.yellow + colors.bright + `🗘 [UPDATE] ` + colors.reset +
              `Order ` + colors.yellow + `#${id}` + colors.reset + ` modified. ` +
              `Customer: ${order.customer_name} | Product: ${order.product_name} | ` +
              `New Status: ` + colors.bright + colors.yellow + `${order.status.toUpperCase()}` + colors.reset +
              colors.gray + ` [${formattedTime}]` + colors.reset
            );
            break;
            
          case 'DELETE':
            console.log(
              colors.red + colors.bright + `✖ [DELETE] ` + colors.reset +
              `Order ` + colors.red + `#${id}` + colors.reset + ` removed. ` +
              `Customer: ${order.customer_name} | Product: ${order.product_name}` +
              colors.gray + ` [${formattedTime}]` + colors.reset
            );
            break;
            
          default:
            console.log(colors.gray + `? [UNKNOWN OP] Raw event: ${JSON.stringify(message)}` + colors.reset);
        }
      }
    } catch (err) {
      console.error(colors.red + `✘ [ERROR] Failed to parse message: ${err.message}` + colors.reset);
    }
  });

  ws.on('close', () => {
    console.log(colors.red + colors.bright + '✘ [DISCONNECTED] ' + colors.reset + 'WebSocket link broken. Retrying in 3 seconds...');
    setTimeout(connect, 3000);
  });

  ws.on('error', (err) => {
    // Avoid double logging since close will trigger right after error
    console.error(colors.red + `✘ [SOCKET ERROR] Connection refused/failed: ${err.message}` + colors.reset);
  });
}

// Clear terminal & start
console.clear();
logHeader();
connect();

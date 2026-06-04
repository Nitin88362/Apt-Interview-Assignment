// Application state
let orders = [];
let ws = null;
let reconnectInterval = 3000;

// DOM Elements
const statusBadge = document.getElementById('connection-status');
const statusText = statusBadge.querySelector('.status-text');
const dbAdapterTypeBadge = document.getElementById('db-adapter-type');
const ordersList = document.getElementById('orders-list');
const createOrderForm = document.getElementById('create-order-form');
const terminalStream = document.getElementById('terminal-stream');
const clearLogsBtn = document.getElementById('clear-logs-btn');

// Stats Elements
const countTotalEl = document.getElementById('count-total');
const countPendingEl = document.getElementById('count-pending');
const countShippedEl = document.getElementById('count-shipped');
const countDeliveredEl = document.getElementById('count-delivered');

// Initialize Dashboard
document.addEventListener('DOMContentLoaded', () => {
  fetchInitialState();
  initWebSocket();
  setupEventListeners();
});

// Setup DOM Event Listeners
function setupEventListeners() {
  // Handle order creation form
  createOrderForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const customerName = document.getElementById('customer_name').value.trim();
    const productName = document.getElementById('product_name').value.trim();
    const status = document.getElementById('initial_status').value;

    if (!customerName || !productName) return;

    const submitBtn = document.getElementById('submit-btn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Committing...';

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_name: customerName, product_name: productName, status })
      });

      const resData = await response.json();
      
      if (response.ok) {
        // Reset form
        createOrderForm.reset();
        appendTerminalLine('system', `[CLIENT API] Successfully issued CREATE order command (Server ID: ${resData.id}). Awaiting DB trigger propagation...`);
      } else {
        appendTerminalLine('error', `[CLIENT API ERROR] Create order command rejected: ${resData.error}`);
      }
    } catch (err) {
      appendTerminalLine('error', `[CLIENT API ERROR] Network error posting order: ${err.message}`);
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-plus-circle"></i> Commit to Database';
    }
  });

  // Clear logs button
  clearLogsBtn.addEventListener('click', () => {
    terminalStream.innerHTML = '<div class="term-line system-line">[SYSTEM] Terminal logs cleared. Waiting for events...</div>';
  });
}

// Fetch Initial Database State on Load
async function fetchInitialState() {
  try {
    const response = await fetch('/api/orders');
    const result = await response.json();

    if (result.success) {
      orders = result.data || [];
      renderOrdersTable();
      updateStats();
      appendTerminalLine('success', `[API] Successfully retrieved initial state from database. Found ${orders.length} orders.`);
    } else {
      appendTerminalLine('error', `[API ERROR] Failed to fetch database state: ${result.error}`);
    }
  } catch (err) {
    appendTerminalLine('error', `[API ERROR] Failed to connect to server: ${err.message}`);
  }
}

// Establish WebSockets Connection
function initWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}`;
  
  appendTerminalLine('system', `[WS] Opening real-time channel to ${wsUrl}...`);
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    statusBadge.className = 'status-badge connected';
    statusText.innerText = 'Connected';
    appendTerminalLine('success', `[WS] Real-time link established. Registered listener on DB stream.`);
  };

  ws.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      
      // Welcome connection event
      if (payload.event === 'connected') {
        appendTerminalLine('system', `[WS INFO] ${payload.message}`);
        return;
      }

      // Live database update event
      if (payload.event === 'db_change') {
        handleDbChangeNotification(payload);
      }
    } catch (err) {
      appendTerminalLine('error', `[WS ERROR] Failed to decode frame: ${err.message}`);
    }
  };

  ws.onclose = () => {
    statusBadge.className = 'status-badge disconnected';
    statusText.innerText = 'Disconnected';
    appendTerminalLine('error', `[WS] Connection closed. Attempting reconnect in ${reconnectInterval / 1000}s...`);
    
    // Auto-reconnect loop
    setTimeout(initWebSocket, reconnectInterval);
  };

  ws.onerror = (err) => {
    // Console close handles notifications
    console.error('[WS ERR]', err);
  };
}

// Process Real-Time Database Event Notifications
function handleDbChangeNotification(event) {
  const { operation, id, data: order, timestamp } = event;
  const timeStr = new Date(timestamp).toLocaleTimeString();

  // Log in terminal panel
  let lineClass = 'system-line';
  let opSymbol = '✚';
  if (operation === 'UPDATE') {
    lineClass = 'log-update';
    opSymbol = '🗘';
  } else if (operation === 'DELETE') {
    lineClass = 'log-delete';
    opSymbol = '✖';
  } else if (operation === 'INSERT') {
    lineClass = 'log-insert';
    opSymbol = '✚';
  }

  appendTerminalLine(
    lineClass, 
    `${opSymbol} [DB ${operation}] Time: ${timeStr} | Order #${id} | Payload: ${JSON.stringify(order)}`
  );

  // Update memory state & apply corresponding UI updates
  if (operation === 'INSERT') {
    orders.unshift(order);
    insertRowInTable(order);
  } 
  else if (operation === 'UPDATE') {
    const idx = orders.findIndex(o => o.id === Number(id));
    if (idx !== -1) {
      orders[idx] = order;
      updateRowInTable(order);
    } else {
      // If we don't have it (e.g. was loaded after page refresh), treat as insert
      orders.unshift(order);
      insertRowInTable(order);
    }
  } 
  else if (operation === 'DELETE') {
    const idx = orders.findIndex(o => o.id === Number(id));
    if (idx !== -1) {
      const deletedOrder = orders[idx];
      orders.splice(idx, 1);
      deleteRowFromTable(Number(id));
    }
  }

  // Update adapter badge to show DB adapter in use
  if (ws && ws.readyState === WebSocket.OPEN) {
    // If SQLite adapter handles updates, it will say JSON DB or POSTGRES
    dbAdapterTypeBadge.innerText = (order && order.id && typeof order.id === 'number') ? 'JSON DB' : 'PostgreSQL';
    // Actually, let's keep it simple, we can detect if it's PostgreSQL based on ID size or config.
  }

  updateStats();
}

// RENDER HELPER: Render the entire table
function renderOrdersTable() {
  if (orders.length === 0) {
    ordersList.innerHTML = `
      <tr class="table-empty-row">
        <td colspan="5">
          <div class="empty-state">
            <i class="fa-solid fa-box-open"></i>
            <p>No orders found in the database. Use the panel on the right or run the simulator to create some!</p>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  ordersList.innerHTML = '';
  orders.forEach(order => {
    ordersList.appendChild(createRowElement(order));
  });
}

// RENDER HELPER: Create a row DOM element
function createRowElement(order) {
  const tr = document.createElement('tr');
  tr.id = `order-row-${order.id}`;

  const formattedTime = new Date(order.updated_at).toLocaleTimeString();
  
  // Status action buttons based on status
  let actionButtonsHtml = '';
  if (order.status === 'pending') {
    actionButtonsHtml = `
      <button class="btn-row-action btn-ship" onclick="updateStatus(${order.id}, 'shipped')" title="Mark as Shipped">
        <i class="fa-solid fa-truck"></i>
      </button>
    `;
  } else if (order.status === 'shipped') {
    actionButtonsHtml = `
      <button class="btn-row-action btn-deliver" onclick="updateStatus(${order.id}, 'delivered')" title="Mark as Delivered">
        <i class="fa-solid fa-box-open"></i>
      </button>
    `;
  }

  tr.innerHTML = `
    <td><strong>#${order.id}</strong></td>
    <td>${escapeHtml(order.customer_name)}</td>
    <td>${escapeHtml(order.product_name)}</td>
    <td>
      <span class="badge-pill badge-${order.status}">${order.status}</span>
    </td>
    <td>
      <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
        <span>${formattedTime}</span>
        <div class="row-actions-wrapper">
          ${actionButtonsHtml}
          <button class="btn-row-action btn-delete" onclick="deleteOrder(${order.id})" title="Delete Order">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    </td>
  `;

  return tr;
}

// TABLE ANIMATION HELPER: Insert new row
function insertRowInTable(order) {
  // Remove empty row if present
  const emptyRow = ordersList.querySelector('.table-empty-row');
  if (emptyRow) emptyRow.remove();

  const newRow = createRowElement(order);
  newRow.classList.add('row-insert-flash');
  ordersList.insertBefore(newRow, ordersList.firstChild);

  // Remove flash animation class after completion
  setTimeout(() => {
    newRow.classList.remove('row-insert-flash');
  }, 1500);
}

// TABLE ANIMATION HELPER: Update existing row
function updateRowInTable(order) {
  const row = document.getElementById(`order-row-${order.id}`);
  if (!row) return;

  const newRowContent = createRowElement(order);
  row.innerHTML = newRowContent.innerHTML;
  row.classList.add('row-update-flash');

  // Remove flash animation class after completion
  setTimeout(() => {
    row.classList.remove('row-update-flash');
  }, 1500);
}

// TABLE ANIMATION HELPER: Delete row
function deleteRowFromTable(id) {
  const row = document.getElementById(`order-row-${id}`);
  if (!row) return;

  row.classList.add('row-delete-fade');
  setTimeout(() => {
    row.remove();
    if (orders.length === 0) {
      renderOrdersTable();
    }
  }, 750);
}

// UPDATE STATS PANEL COGNITIVE COUNTERS
function updateStats() {
  const total = orders.length;
  const pending = orders.filter(o => o.status === 'pending').length;
  const shipped = orders.filter(o => o.status === 'shipped').length;
  const delivered = orders.filter(o => o.status === 'delivered').length;

  animateStatChange(countTotalEl, total);
  animateStatChange(countPendingEl, pending);
  animateStatChange(countShippedEl, shipped);
  animateStatChange(countDeliveredEl, delivered);
}

function animateStatChange(element, newValue) {
  const oldValue = Number(element.innerText);
  if (oldValue !== newValue) {
    element.innerText = newValue;
    element.classList.remove('number-update-anim');
    void element.offsetWidth; // Trigger reflow to restart animation
    element.classList.add('number-update-anim');
  }
}

// API MUTATION ACTION: Update Order Status
async function updateStatus(id, status) {
  try {
    const response = await fetch(`/api/orders/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      appendTerminalLine('error', `[API ERROR] Status update failed: ${errorData.error}`);
    } else {
      appendTerminalLine('system', `[CLIENT API] Order #${id} status change payload sent...`);
    }
  } catch (err) {
    appendTerminalLine('error', `[API ERROR] HTTP request error: ${err.message}`);
  }
}

// API MUTATION ACTION: Delete Order
async function deleteOrder(id) {
  if (!confirm(`Are you sure you want to delete Order #${id}?`)) return;

  try {
    const response = await fetch(`/api/orders/${id}`, {
      method: 'DELETE'
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      appendTerminalLine('error', `[API ERROR] Order deletion failed: ${errorData.error}`);
    } else {
      appendTerminalLine('system', `[CLIENT API] Order #${id} deletion payload sent...`);
    }
  } catch (err) {
    appendTerminalLine('error', `[API ERROR] HTTP request error: ${err.message}`);
  }
}

// TERMINAL LOG HELPER
function appendTerminalLine(type, text) {
  const line = document.createElement('div');
  line.className = `term-line ${type}-line`;
  line.innerText = text;
  terminalStream.appendChild(line);
  terminalStream.scrollTop = terminalStream.scrollHeight;
}

// Helper to escape HTML characters
function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

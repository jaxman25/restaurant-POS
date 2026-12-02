// =============================================
// INITIALIZATION
// =============================================

// Override payment modal open to check M-Pesa status
const originalOpenPaymentModal = window.openPaymentModal || function () {};
window.openPaymentModal = function () {
  originalOpenPaymentModal();
  checkMpesaStatus();
};

// Call after login
const originalLoginForMpesa = window.login;
window.login = async function () {
  await originalLoginForMpesa();
  if (currentUser) {
    await checkMpesaStatus();
    initMpesaWebSocket();
  }
};

function checkWebSocketHealth() {
  if (socket && socketConnected) {
    // Send a ping to verify connection is alive
    socket.emit("ping", { timestamp: Date.now() });

    // Set timeout to detect stale connection
    const timeout = setTimeout(() => {
      if (!socketConnected) {
        console.warn("WebSocket appears stale, reconnecting...");
        reconnectWebSocket();
      }
    }, 5000);

    socket.once("pong", () => {
      clearTimeout(timeout);
    });
  }
}

// Run every 30 seconds
setInterval(checkWebSocketHealth, 30000);

let reconnectAttempts = 0;
let reconnectTimeout = null;

function reconnectWebSocket() {
  if (reconnectTimeout) clearTimeout(reconnectTimeout);

  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);

  reconnectTimeout = setTimeout(() => {
    console.log(
      `Attempting WebSocket reconnect (attempt ${reconnectAttempts + 1})`,
    );
    disconnectWebSocket();
    initWebSocket();
    reconnectAttempts++;
  }, delay);
}

// Note: socket.on('disconnect') and socket.on('connect') handlers
// are registered inside initWebSocket() after the socket is created.
// These duplicate top-level handlers were removed to fix
// "Cannot read properties of null (reading 'on')" crash on load.



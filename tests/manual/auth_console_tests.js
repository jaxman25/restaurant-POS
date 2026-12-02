// ============================================
// CATEGORY 1: AUTHENTICATION TESTS
// Run this in the browser console on http://localhost:5001/
// ============================================

console.log("🧪 AUTHENTICATION TEST SUITE");
console.log("=".repeat(50));

let passed = 0;
let failed = 0;
const results = [];

function test(name, fn) {
  try {
    const result = fn();
    if (result === true) {
      console.log(`  ✅ PASS: ${name}`);
      passed++;
      results.push({ name, status: "PASS" });
    } else {
      console.log(`  ❌ FAIL: ${name} — ${result}`);
      failed++;
      results.push({ name, status: "FAIL", reason: result });
    }
  } catch (e) {
    console.log(`  ❌ ERROR: ${name} — ${e.message}`);
    failed++;
    results.push({ name, status: "ERROR", reason: e.message });
  }
}

// ---- Test 1: addPin() ----
console.log("\n📌 Test Group: addPin()");

// Reset PIN first
currentPin = "";
updatePinDisplay();
test("addPin('1') — adds digit", () => {
  currentPin = "";
  addPin("1");
  return currentPin === "1" || currentPin === 1
    ? true
    : `Expected "1", got "${currentPin}"`;
});

test("addPin(0-9) — all digits work", () => {
  currentPin = "";
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (const d of digits) {
    addPin(d);
  }
  return currentPin === "0123456789"
    ? true
    : `Expected "0123456789", got "${currentPin}"`;
});

test("addPin — max 8 chars enforced", () => {
  currentPin = "";
  for (let i = 0; i < 12; i++) {
    addPin(i % 10);
  }
  return currentPin.length === 8
    ? true
    : `Expected length 8, got ${currentPin.length} (value="${currentPin}")`;
});

test("addPin — display updates with dots", () => {
  currentPin = "";
  addPin(5);
  addPin(6);
  const display = document.getElementById("pin-display");
  return display && display.textContent.includes("••")
    ? true
    : `Display not updated correctly: "${display?.textContent}"`;
});

// ---- Test 2: clearPin() ----
console.log("\n📌 Test Group: clearPin()");

test("clearPin — empties PIN string", () => {
  currentPin = "123456";
  clearPin();
  return currentPin === "" ? true : `Expected "", got "${currentPin}"`;
});

test("clearPin — display resets to 8 circles", () => {
  currentPin = "123456";
  clearPin();
  const display = document.getElementById("pin-display");
  return display && display.textContent === "○○○○○○○○"
    ? true
    : `Expected "○○○○○○○○", got "${display?.textContent}"`;
});

test("clearPin — error message cleared", () => {
  const loginError = document.getElementById("login-error");
  if (loginError) {
    loginError.textContent = "Some error";
    clearPin();
    return loginError.textContent === ""
      ? true
      : `Error text not cleared: "${loginError.textContent}"`;
  }
  return true; // No error element, skip
});

// ---- Test 3: deletePin() ----
console.log("\n📌 Test Group: deletePin()");

test("deletePin — removes last digit", () => {
  currentPin = "123456";
  deletePin();
  return currentPin === "12345"
    ? true
    : `Expected "12345", got "${currentPin}"`;
});

test("deletePin — single digit leaves empty", () => {
  currentPin = "7";
  deletePin();
  return currentPin === "" ? true : `Expected "", got "${currentPin}"`;
});

test("deletePin — empty string stays empty", () => {
  currentPin = "";
  deletePin();
  return currentPin === "" ? true : `Expected "", got "${currentPin}"`;
});

test("deletePin — doesn't affect other chars", () => {
  currentPin = "123456";
  deletePin();
  deletePin();
  return currentPin === "1234"
    ? true
    : `Expected "1234", got "${currentPin}"`;
});

// ---- Summary ----
console.log("\n" + "=".repeat(50));
console.log(`RESULTS: ${passed} passed, ${failed} failed out of ${passed + failed}`);
if (failed > 0) {
  console.log("FAILED TESTS:");
  results
    .filter((r) => r.status !== "PASS")
    .forEach((r) => console.log(`  • ${r.name}: ${r.reason}`));
}
console.log("=".repeat(50));

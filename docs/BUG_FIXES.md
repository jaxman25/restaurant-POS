# Restaurant POS — Proposed Bug Fixes

**Created:** August 31, 2026
**For:** BUG #1 (Critical) and BUG #2 (Medium)

---

## Fix #1A — Windows strftime (Critical)

**File:** `app.py`, line 6744

**Current code:**
```python
date_str = datetime.now().strftime('%-m/%-d/%Y')
```

**Fixed code:**
```python
date_str = datetime.now().strftime('%m/%d/%Y')
```

**Why:** `%m/%d/%Y` works on all platforms (Windows, Linux, macOS). The only difference is it zero-pads single-digit months/days (e.g., `08/31/2026` vs `8/31/2026`). Both formats are valid for date parsing.

---

## Fix #1B — Partial commit on order failure (Critical)

**File:** `app.py`, lines 6488-6500

**Current code:**
```python
try:
    result = _process_order_transaction(request.json, idempotency_key, conn)
    
    if result.get('success'):
        idempotency_store.set(
            idempotency_key,
            result['order_internal_id'],
            result['order_id'],
            session.get('user_id'),
            session.get('branch_id')
        )
    
    conn.commit()
    return jsonify(result)
    
except Exception as e:
    conn.rollback()
    logger.error(f"Order processing error: {e}")
    return jsonify({'success': False, 'error': str(e)}), 500
```

**Fixed code:**
```python
try:
    result = _process_order_transaction(request.json, idempotency_key, conn)
    
    if result.get('success'):
        idempotency_store.set(
            idempotency_key,
            result['order_internal_id'],
            result['order_id'],
            session.get('user_id'),
            session.get('branch_id')
        )
        conn.commit()
    else:
        conn.rollback()
    
    return jsonify(result)
    
except Exception as e:
    conn.rollback()
    logger.error(f"Order processing error: {e}")
    return jsonify({'success': False, 'error': str(e)}), 500
```

**Why:** The original code commits the transaction even when order processing fails. This creates orphaned kitchen orders with no corresponding sales record. The fix only commits on success and rolls back on failure.

---

## Fix #2 — Tip tax calculation (Medium)

**File:** `static/js/dashboard.js`, `addTip()` function, line ~14875

**Current code:**
```javascript
const taxKES = discountedSubtotalKES * (taxRate / 100);
```

**Fixed code:**
```javascript
const vatFraction = taxRate / (100 + taxRate);
const taxKES = discountedSubtotalKES * vatFraction;
```

**Also applies to `applyCustomTip()` function, line ~14893:**

**Current code:**
```javascript
const taxKES = discountedSubtotalKES * (taxRate / 100);
```

**Fixed code:**
```javascript
const vatFraction = taxRate / (100 + taxRate);
const taxKES = discountedSubtotalKES * vatFraction;
```

**Why:** Kenya prices are VAT-inclusive. To extract VAT from an inclusive price, use `rate / (100 + rate)`. The formula `rate / 100` treats the price as exclusive, adding VAT on top of an already-tax-inclusive amount.

---

## Testing After Fixes

### Fix #1A Verification
```bash
# After applying fix, repeat order creation test:
curl -s -b cookies.txt \
  -X POST http://localhost:5001/api/orders \
  -H "Content-Type: application/json" \
  -d '{"table":"takeout","items":[{"id":1,"name":"Ugali","price":100,"category":"Mains"}],"subtotal":100,"total":100,"paymentMethod":"cash"}'

# Expected: {"success": true, "order_id": ...}
# Verify: SELECT COUNT(*) FROM daily_sales; -- should increase
```

### Fix #1B Verification
```bash
# After applying fix, verify no orphaned kitchen orders:
# 1. Place an order (should succeed)
# 2. Check: kitchen_orders and daily_sales counts should both increase
# 3. Simulate a failure (e.g., invalid item) and verify rollback:
#    - kitchen_orders count should NOT increase
```

### Fix #2 Verification
```javascript
// After applying fix, in browser console:
// 1. Add items totaling 100 KES
// 2. Click 10% tip
// 3. Expected total: 110.00 (was 126.00 before fix)
```

---

**Document Version:** 1.0
**Last Updated:** August 31, 2026

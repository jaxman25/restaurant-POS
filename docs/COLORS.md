# Color roles

The app uses six semantic color roles. Every color in `static/css/`, the
templates and the scripts comes from one of them. Do not add a new color
without adding a role here first.

The tokens are defined once in `:root` in `static/css/01-base-pos.css`.
Components reference `var(--color-*)`, never a literal value.

## The six roles

| Role | Color | Meaning | Allowed uses |
| --- | --- | --- | --- |
| Primary | `#2563eb`, hover `#1d4ed8` (`--color-primary`, `--color-primary-hover`) | The single main action per view | Process Payment, Save, Send Payment Request, active nav item, links, focus ring |
| Success / M-Pesa | `#16a34a` (`--color-success`) | Money success, M-Pesa, healthy | M-Pesa method button, "Payment successful", "All Stock Good", Ready status, healthy/configured chips |
| Danger | `#dc2626` (`--color-danger`) | Destructive or failed | Delete, Remove, Clear, failed payment, lockout, destructive dialog header |
| Warning | `#d97706` (`--color-warning`) | Attention, not failure | Pending payment, low stock, Preparing, "Not Configured" status chips |
| Neutral surface | sidebar `#1e293b`, deep `#0f172a`, page `#f8fafc`, cards `#ffffff`, subtle `#fafbfc`, muted text `#64748b`, borders `#e2e8f0` | Backgrounds, borders, muted and disabled text, secondary buttons | All surfaces, dividers, disabled states, neutral chips |
| Section header | `#f08a24` (`--color-header`) | Modal and panel header band | Every modal/panel header (Menu Management, Manage Recipe, Process Payment, User Management, Customer Notes, …) |

### Tokens

```
--color-primary            #2563eb
--color-primary-hover      #1d4ed8
--color-primary-light      #60a5fa   tint of primary for dark surfaces
--color-primary-tint       rgba(59, 130, 246, 0.22)  active nav highlight
--color-primary-soft       color-mix(primary 10%, surface)

--color-success            #16a34a
--color-success-strong     color-mix(success 80%, sidebar-deep)
--color-success-soft       color-mix(success 12%, surface)
--color-success-soft-strong color-mix(success 25%, surface)

--color-danger             #dc2626
--color-danger-strong      color-mix(danger 82%, sidebar-deep)
--color-danger-soft        color-mix(danger 10%, surface)
--color-danger-soft-strong color-mix(danger 22%, surface)
--color-danger-tint        color-mix(danger 12%, transparent)

--color-warning            #d97706
--color-warning-soft       color-mix(warning 12%, surface)
--color-warning-soft-strong color-mix(warning 25%, surface)

--color-sidebar            #1e293b
--color-sidebar-deep       #0f172a
--color-surface            #ffffff
--color-surface-page       #f8fafc
--color-surface-subtle     #fafbfc
--color-surface-muted      color-mix(border 45%, surface)
--color-text               #1e293b
--color-text-strong        #0f172a
--color-muted              #64748b
--color-border             #e2e8f0

--color-header             #f08a24
```

The old names (`--primary`, `--secondary`, `--success`, `--warning`, `--danger`,
`--light`, `--very-light`, `--dark`, `--gray`, `--star`) are kept as aliases of
the roles above so older rules keep working. New code uses the `--color-*`
names.

## Rules

1. One primary action per screen, in blue. Secondary buttons are neutral
   outline (slate border and text, blue on hover), not filled blue.
2. Green is only for money success, M-Pesa, and healthy states. It is not used
   for ordinary "connected" devices or point badges.
3. Amber is attention, not error. Printer and scanner "Not Configured" chips,
   low stock, pending payment and "Preparing" use amber. Red is for genuine
   failure and destructive actions.
4. Orange is only a header band. It is not used for buttons or chips.
   `modal-header-blue/-orange/-green/-purple/-dark/-brown/-gold` all render the
   header band; `modal-header-red` stays danger for destructive dialogs.
5. Purple and gold are gone. Loyalty points and tiers use neutral cards with
   amber accents; the tier chip is amber for gold, neutral for silver/bronze.
6. Status chips use only neutral, amber or green (healthy).
7. The top bar has one blue action (Refresh). Branch selector and language
   switch are neutral.
8. Print windows are separate documents, so they repeat the token block in
   their own `<style>`.

## Inventory and mapping

This is the audit of the old palette. Every value below was replaced across
`static/css/`, `templates/` and `static/js/`.

### Primary (old blues)

| Old value | New role |
| --- | --- |
| `#3498db`, `#1976d2`, `#007bff`, `#667eea`, `#1a5d9c`, `#4facfe`, `#00f2fe` | `--color-primary` |
| `#2980b9` | `--color-primary-hover` |
| `#e3f2fd`, `#e8f4fd`, `#f0f7ff`, `#e8f0fe`, `#ebf5ff`, `#f0f4ff` | `--color-primary-soft` |
| `rgba(52,152,219,x)`, `rgba(102,126,234,x)` | `rgba(37,99,235,x)` |

### Success (old greens and teals)

| Old value | New role |
| --- | --- |
| `#27ae60`, `#43a047`, `#4caf50`, `#16a085`, `#1abc9c` | `--color-success` |
| `#219a52`, `#388e3c`, `#2e7d32`, `#1b5e20`, `#1e8449` | `--color-success-strong` |
| `#e8f5e9`, `#f0f9f0` | `--color-success-soft` |
| `#c8e6c9` | `--color-success-soft-strong` |

### Danger (old reds and pinks)

| Old value | New role |
| --- | --- |
| `#e74c3c`, `#d32f2f`, `#c62828`, `#f5576c`, `#fa709a`, `#f093fb` | `--color-danger` |
| `#c0392b` | `--color-danger-strong` |
| `#ffebee`, `#fee` | `--color-danger-soft` |
| `#ffcdd2` | `--color-danger-soft-strong` |
| `#e74c3c20` | `--color-danger-tint` |
| `rgba(231,76,60,x)` | `rgba(220,38,38,x)` |

### Warning (old ambers and golds)

| Old value | New role |
| --- | --- |
| `#f39c12`, `#f57c00`, `#e67e22`, `#f1c40f`, `#fe7f2d`, `#fee140`, `#cd7f32`, `#b8702a` | `--color-warning` |
| `#fff3e0`, `#fff8e1`, `#fff8e7` | `--color-warning-soft` |
| `#ffe0b2` | `--color-warning-soft-strong` |
| `#f39c1220` | `color-mix(warning 12%, transparent)` |

Gold panels, gold tier badges and the purple notes header were folded into
neutral cards with amber accents. No purple or gold value is left.

### Neutral

| Old value | New role |
| --- | --- |
| `#2c3e50`, `#333`, `#000`, `#000000` | `--color-text` / `--color-text-strong` |
| `#34495e`, `#334155`, `#1e293b` | `--color-sidebar` |
| `#1a252f`, `#0f172a`, `#764ba2` | `--color-sidebar-deep` |
| `#7f8c8d`, `#95a5a6`, `#6c757d`, `#495057`, `#4a5568`, `#5d6d7e`, `#bdc3c7`, `#9b59b6`, `#5e35b1`, `#9c27b0` | `--color-muted` |
| `#e0e0e0`, `#ddd`, `#eee`, `#e9ecef`, `#dee2e6`, `#ecf0f1`, `#dfe3e8`, `#e3e6ea`, `#cfd6dd`, `#dbe3ea`, `#b0c0cc`, `#e2e8f0` | `--color-border` |
| `#f8f9fa`, `#fafbfc`, `#fafafa` | `--color-surface-subtle` |
| `#f5f5f5`, `#f5f6f8`, `#f7f8fa`, `#f1f3f5`, `#f0f2f5`, `#eef1f4`, `#e4e6e9`, `#e2e6e9`, `#d5d8dc`, `#f1f1f1`, `#f0f0f0`, `#ede7f6`, `#f3e5f5` | `--color-surface-muted` |
| `#f5f7fa` | `--color-surface-page` |
| `#ffffff`, `#fff`, `white` | `--color-surface` |

Black and white alpha values (`rgba(0,0,0,n)` shadows, `rgba(255,255,255,n)`
on the dark rail) are neutral depth and are kept as they are.

### Header

| Old header value | New role |
| --- | --- |
| `#f39c12` (orange header), `#e67e22` (brown header), gold, blue, green, purple and dark header variants | `--color-header` |

## Checks that assert colors

`tests/browser/sidebar_collapsed.js` asserts the rail background
`rgb(30, 41, 59)`, the active highlight `rgba(59, 130, 246, 0.22)`, the active
icon `rgb(96, 165, 250)` and muted icons `rgba(255, 255, 255, 0.65)`.
`tests/browser/reports_empty_row.js` asserts the empty row `rgb(250, 251, 252)`.
The tokens above keep all of those true. Change the tokens only together with
those checks.

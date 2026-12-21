# MAUSAM — Atmospheric Design System (`DESIGN.md`)

A unified, zero-overlap design specification merging the strongest UI/UX patterns from leading weather platforms (**Windy** floating layer rail + playback dock, **Apple Weather** bento telemetry hierarchy + clarity, **Ventusky** crisp dark-navy atmospheric cartography, **Zoom Earth** pinpoint HUD precision) with zero green/teal/emerald/lime colors.

---

## 1. Visual Identity & Color Tokens (Strictly Non-Green)
- **Void & Map Canvas**
  - `--bg-void: #04070D` (deep space backdrop)
  - `--bg-canvas: #060A14` (flat map ocean / dark basemap floor)
  - `--border-subtle: rgba(148, 163, 184, 0.14)`
  - `--border-strong: rgba(148, 163, 184, 0.28)`
- **HUD Surfaces (Translucent Glass)**
  - `--surface-hud: rgba(9, 14, 26, 0.88)` (backdrop-filter: `blur(16px)`)
  - `--surface-elevated: rgba(15, 23, 42, 0.94)`
  - `--surface-hover: rgba(30, 41, 59, 0.95)`
  - `--surface-sheet: rgba(7, 11, 20, 0.97)` (mobile bottom sheet)
- **Ink & Contrast**
  - `--ink-primary: #F8FAFC` (titles, hero temp, active controls)
  - `--ink-secondary: #A1A8B9` (labels, metadata, inactive tabs)
  - `--ink-muted: #64748B` (timestamps, attribution, disabled states)
- **Semantic Accents (Cobalt + Amber-Coral + Alert Red)**
  - `--accent-primary: #2563EB` / `--accent-bright: #3B82F6` (active layer, active pill, live pin pulse)
  - `--accent-secondary: #F97316` / `--accent-amber: #F59E0B` (wind gusts, UV, radar peak, warm markers)
  - `--accent-alert: #EF4444` (severe warnings, extreme AQI, low GPS accuracy)

---

## 2. Integrated Typography System (Matched Editorial Precision)
- **Display & Headings (`--font-display`)**: `'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif` — tight tracking (`-0.03em`), weights `600 / 700 / 800`.
- **UI Body & Controls (`--font-sans`)**: `'Inter', -apple-system, BlinkMacSystemFont, sans-serif` — crisp optical legibility, weights `400 / 500 / 600`.
- **Telemetry & Numeric Readouts (`--font-mono`)**: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` with `font-variant-numeric: tabular-nums lining-nums` on every temperature, wind speed, pressure, humidity, AQI, UV, timestamp, and coordinate so values never shift layout.
- **Global Inheritance Rule**: `button, input, select, textarea` always inherit app fonts—zero default browser font leakage.

---

## 3. Spatial Architecture & Zero-Overlap Z-Index Tiers
- `z-index: 1` — Full-bleed interactive MapLibre / Globe canvas
- `z-index: 20` — Top bar, Left layer rail, Right Apple-Weather-style bento telemetry panel
- `z-index: 25` — Bottom-center Windy-style playback scrubber & zoom rail
- `z-index: 35` — Mobile bottom sheet & persistent mobile dock
- `z-index: 50` — Modals, search autocomplete dropdowns, preferences popover
- **Pointer-Events Rule**: Every outer HUD wrapper uses `pointer-events: none`; only actual interactive cards/buttons use `pointer-events: auto` so map drag/zoom works effortlessly everywhere.

---

## 4. Multi-Device & Every-Aspect-Ratio Breakpoints
| Viewport | Aspect Ratio | Layout Pattern |
| :--- | :--- | :--- |
| Phone (`320px–640px`) | `9:16` / `9:20` | Compact top bar + swipeable bottom telemetry sheet + 4-tab bottom dock (`Map`, `Weather`, `Layers`, `Timeline`). Zero "Desktop Site" needed. |
| Short Landscape (`max-height: 540px`) | `16:9` / `20:9` | Compact slim rails, collapsible telemetry, unobtrusive timeline. |
| Tablet (`641px–1024px`) | `4:3` / `3:4` | Non-overlapping 2-row header + floating side cards + full-width bottom timeline. |
| Desktop (`1025px–2099px`) | `16:9` / `16:10` | Classic observatory layout: Left layer dock, Top-center search + Globe/Flat toggle, Right bento telemetry panel, Bottom-center timeline. |
| Ultrawide (`2100px+`) | `21:9` / `32:9` | Centered `max-width: 2040px` HUD anchor bounds. |

---

## 5. Single-Source-of-Truth Data Integrity
- **Location Lock**: One atomic `activeLocation` object (`lat`, `lon`, `label`, `subLabel`, `accuracyMeters`) drives the search bar, map pin, station card, and weather API call. Zooming or panning never overwrites the locked location.
- **Weather Consistency**: Hero temperature, condition, feels-like, wind, rain %, humidity, pressure, UV, visibility, AQI, and the bottom timeline "Now" readout all bind to the exact same synchronized weather snapshot.

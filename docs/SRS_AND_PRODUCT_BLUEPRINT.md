# Kōji POS — Software Requirements Specification (SRS) & SaaS Product Blueprint

**Document Version:** 2.0  
**Audit Date:** 2026-12-28  
**Repository:** `E:\Projects\Koji` (App Version `1.0.0`, Android `package: com.niishhh.kojipos`, `versionCode: 1`, Owner: `nishhant`)  
**Status Legend:**
- **`[AS-BUILT]`** — Currently implemented and verified in `E:\Projects\Koji`.
- **`[TARGET — SaaS PRODUCT]`** — Required capability to evolve Kōji into a multi-tenant, white-label Restaurant / Cafe / Food-Cart POS SaaS product (Petpooja-style).
- **`External / Needs Verification`** — Configured outside this repository (e.g., Supabase dashboard RLS policies, Edge Functions, EAS environment variables).

---

## 1. Project Overview & Product Vision (SDLC Phase 1: Planning)

### 1.1 Executive Summary
- **`[AS-BUILT]`** **Kōji POS** is an offline-first, mobile- and tablet-responsive Point-of-Sale (POS) application built with Expo (`~58.1.5`), React Native (`0.88.2`), and TypeScript (`~6.0.3`) for **Kōji – Asian Crafted Fusion** (New Magdalla, Dumas Road, Surat, Gujarat, 395007). Each device keeps a fast local copy using **`AsyncStorage` + an in-memory cache layer** (`src/services/storage/database.ts`) for instant taps and offline resilience, while **Supabase** (`koji_orders`, `koji_menu_items`, `koji_settings`) serves as the shared multi-device source of truth via Realtime sync. The app dispatches thermal Kitchen Order Tickets (KOTs) and customer bills to **RawBT** (`ESCPOS`) and sends pickup notifications and itemized bills through **WhatsApp Business / WhatsApp / SMS**.
- **`[TARGET — SaaS PRODUCT]`** Transform Kōji from a single-brand, single-outlet POS app into a **white-label, multi-tenant POS SaaS platform** comparable to Petpooja — supporting multiple restaurant/cafe/food-cart tenants, multiple outlets per tenant, role-based staff logins, cloud-managed billing & subscriptions, GST-compliant invoicing, table/floor management, inventory/recipe tracking, and aggregator integrations (Zomato/Swiggy).

### 1.2 Stakeholders & Target Personas

| Persona | Scope | Needs & Primary Workflows |
|---|---|---|
| **Super Admin / SaaS Owner** | `[TARGET]` | Onboard tenants, manage subscription plans, monitor system health, feature flags, and support tickets. |
| **Business Owner** | `[AS-BUILT]` / `[TARGET]` | View sales metrics, manage menu & pricing, export PDF/CSV reports, configure UPI QR, monitor live sync, and (target) view multi-outlet dashboards & P&L. |
| **Store Manager** | `[TARGET]` | Manage shifts, cash drawer reconciliation, staff roles, discounts/void approvals, stock/sold-out resets, and daily closing reports. |
| **Cashier** | `[AS-BUILT]` | Rapid order entry (with grouped multi-protein variant chips), customer lookup/autocomplete, split UPI+Cash payments, refunds/cancellations, KOT & bill printing, WhatsApp bill sharing. |
| **Kitchen Staff** | `[AS-BUILT]` | Receive split station KOTs (`VEG SUSHI KOT`, `NON-VEG SUSHI KOT`, `WOK & KITCHEN KOT`), see add-on batches & multi-station hold footers, prep orders. |
| **Customer** | `[AS-BUILT]` | Receive WhatsApp pickup alerts (full order / add-on / single dish) and itemized WhatsApp bills with optional Google review link; pay via dynamic UPI QR or Cash. |

### 1.3 Core Value Proposition
- **Instant in-memory counter operations + offline resilience:** `AsyncStorage` + in-memory cache (`ordersCache`, `menuCache`, `soldOutDatesCache`, `pendingQueueCache`) eliminates native locking errors and serves reads in `< 1 ms` after first load while persisting changes in the background via a serialized write queue.
- **Reduced scrolling on Take Order:** 42 flat menu items collapse visually into **22 display cards** via UI-only grouped variant chips (`Paneer`/`Veg`, `Chicken`, `Prawn`) in **Wok & Crisp** and **Rice & Noodles**.
- **Station-aware kitchen routing with zero extra paper:** Splits orders into up to 3 station KOT slips and prints a bold 2-line cross-station footer only when `activeStationCount >= 2`.
- **Direct customer loop:** Built-in customer directory, phone contact sync (`expo-contacts`), and WhatsApp Business pickup + bill messaging.

### 1.4 Scope Boundaries

| Phase | Included Capabilities |
|---|---|
| **Phase 1 — Current (`[AS-BUILT]`)** | Single-outlet POS (`Take Order`, `Timeline`, `Admin`), modularized `storage/` and `admin/` layers, `AsyncStorage` + in-memory cache + Supabase live sync, 42-item grouped menu with `sortOrder: 1..42`, 16 bundled `300×300` local `.jpg` dish images, UI-only variant chips, 3-state availability (`available` / `sold_out` / `off_menu`), split UPI+Cash payments, refunds/cancellations, `KotBatch` tracking, Timeline `asc`/`desc` sort toggle, Order History defaulting to Today with custom range picker, RawBT ESC/POS printing (48-col & 32-col), WhatsApp/SMS notifications & bill sending, Dish Tally, Customer Directory + VCF/device contact sync, PDF/CSV export, Dim Slate & Soft Sage Dark Mode, 29 Jest unit tests. |
| **Phase 2 — Multi-Tenant SaaS Foundation (`[TARGET]`)** | Supabase Auth + RBAC (`owner`, `manager`, `cashier`, `kitchen`), `tenants`/`outlets` isolation with strict RLS, GST tax slabs & invoice numbering, onboarding wizard, white-label branding per tenant, table/floor plan, cash drawer shift management, audit logs. |
| **Phase 3 — Commercial Scale (`[TARGET]`)** | Inventory & recipe BOM deduction, supplier POs, KDS (Kitchen Display System) tablet mode, QR self-ordering, Zomato/Swiggy order sync, loyalty/CRM campaigns, SaaS subscription billing (Razorpay/Stripe), web admin portal. |

---

## 2. Tech Stack, Repository Structure & Architecture

### 2.1 Dependency Audit (`package.json`)

| Category | Package | Version | Purpose (`[AS-BUILT]`) |
|---|---|---|---|
| **Core** | `expo` | `~58.1.5` | Managed Expo SDK & native runtime |
| **Core** | `react` / `react-dom` | `19.3.0` | UI runtime |
| **Core** | `react-native` | `0.88.2` | Cross-platform native UI framework |
| **Core** | `react-native-web` | `^0.21.4` | Web preview support |
| **Language** | `typescript` | `~6.0.3` | Strict type checking (`strict: true`, `types: ["jest"]`) |
| **Backend / Cloud** | `@supabase/supabase-js` | `^2.120.0` | Postgres CRUD & Realtime WebSocket subscriptions |
| **Backend / Cloud** | `react-native-url-polyfill` | `^4.0.0` | URL polyfill for Supabase in React Native |
| **Storage** | `@react-native-async-storage/async-storage` | `2.2.0` | Offline-first local persistence *(paired with in-memory cache; `expo-sqlite` removed)* |
| **UI & Icons** | `lucide-react-native` | `^1.69.0` | Vector icon system |
| **UI & Icons** | `react-native-svg` | `15.16.0` | SVG rendering (icons & QR codes) |
| **UI & Icons** | `react-native-qrcode-svg` | `^6.3.54` | Dynamic UPI QR code rendering |
| **UI & Icons** | `react-native-safe-area-context` | `~5.11.1` | Safe area insets on notched phones/tablets |
| **Device / Native** | `expo-clipboard` | `~58.0.4` | Copy helpers (UPI/token/phone) |
| **Device / Native** | `expo-contacts` | `~58.0.12` | Sync customer directory to device/Google Contacts (`expo-contacts/legacy`) |
| **Device / Native** | `expo-file-system` | `~58.0.14` | CSV/PDF/VCF export file generation (`expo-file-system/legacy`) |
| **Device / Native** | `expo-haptics` | `~58.0.8` | Tactile feedback on cart, tabs, chips, and save actions |
| **Device / Native** | `expo-image-picker` | `~58.0.10` | Upload custom static UPI QR image |
| **Device / Native** | `expo-intent-launcher` | `~58.0.3` | Direct Android intent to `com.whatsapp.w4b` / `com.whatsapp` |
| **Device / Native** | `expo-keep-awake` | `~58.0.4` | Prevent screen sleep during active shift |
| **Device / Native** | `expo-print` | `~58.0.9` | HTML-to-PDF order report generation |
| **Device / Native** | `expo-sharing` | `~58.0.25` | Native share sheet for CSV/PDF/VCF exports |
| **Device / Native** | `expo-status-bar` | `~58.0.6` | Dynamic light/dark status bar |
| **Testing** | `jest` / `jest-expo` / `@types/jest` | `~30.5.2` / `~58.0.18` / `30.0.0` | Unit testing (`npm test`) |
| **Dev Tools** | `eslint` / `eslint-config-expo` | `^9.0.0` / `~58.0.4` | Linting |
| **Dev Tools** | `@types/react` | `~19.3.0` | React TypeScript types |

**Scripts:** `start` (`expo start`), `android` (`expo run:android`), `ios` (`expo run:ios`), `web` (`expo start --web`), `lint` (`expo lint`), `test` (`jest`).

### 2.2 Repository Structure (`E:\Projects\Koji`)

```text
E:\Projects\Koji
├── index.ts                          # registerRootComponent(App)
├── App.tsx                           # ThemeProvider, SafeAreaProvider, CartProvider, 3-tab AppShell
├── app.json                          # Expo config (name: Kōji, v1.0.0, versionCode: 1, plugins)
├── eas.json                          # EAS Build profiles (development, preview, production)
├── tsconfig.json                     # extends expo/tsconfig.base, strict: true, types: ["jest"]
├── eslint.config.js                  # ESLint flat config
├── package.json                      # Dependencies, Jest preset, scripts
├── .env                              # EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY
├── assets/
│   ├── logo.png
│   ├── images/                       # icon.png, adaptive-icon.png, splash-icon.png
│   └── menu/                         # 16 optimized 300×300 .jpg dish images (340.7 KB total)
├── supabase/
│   └── seed_menu_from_json.sql       # Atomic one-time seed script for public.koji_menu_items
├── docs/
│   └── SRS_AND_PRODUCT_BLUEPRINT.md
└── src/
    ├── __tests__/                    # 3 Jest suites (29 passing tests)
    │   ├── orderMath.test.ts
    │   ├── orderMerge.test.ts
    │   └── whatsappBill.test.ts
    ├── constants/theme.ts            # Legacy COLORS alias, SPACING, FONTS
    ├── context/CartContext.tsx       # Global draft cart persisted to @koji_draft_cart
    ├── data/
    │   ├── menu.json                 # 42 flat menu items with sequential sortOrder: 1..42
    │   └── menuImages.ts             # Static MENU_ITEM_IMAGES map & getMenuItemImage(id)
    ├── hooks/useResponsiveLayout.ts
    ├── screens/
    │   ├── TakeOrderScreen.tsx
    │   ├── OrderListScreen.tsx
    │   ├── AdminScreen.tsx           # Hub (9 cards), BrandHeader theme toggle, view switcher
    │   ├── CloudSyncScreen.tsx
    │   ├── DishTallyView.tsx
    │   └── admin/                    # 7 modular sub-views + shared styles
    │       ├── adminStyles.ts
    │       ├── CustomerDirectoryView.tsx
    │       ├── ExportReportView.tsx
    │       ├── MenuManageView.tsx
    │       ├── NotificationSettingsView.tsx
    │       ├── OrderHistoryView.tsx
    │       ├── PrinterSettingsView.tsx
    │       └── UpiSetupView.tsx
    ├── components/                   # 17 reusable UI & modal components
    │   ├── BrandHeader.tsx
    │   ├── CategoryBar.tsx
    │   ├── CheckoutModal.tsx
    │   ├── CustomerSuggestionsDropdown.tsx
    │   ├── DatePickerModal.tsx
    │   ├── EditOrderModal.tsx
    │   ├── KojiConfirmModal.tsx
    │   ├── MenuItemCard.tsx
    │   ├── OrderTicketCard.tsx
    │   ├── PaymentModal.tsx
    │   ├── PrintOrderModal.tsx
    │   ├── QuickDrinksModal.tsx
    │   ├── RefundModal.tsx
    │   ├── TabletOrderPane.tsx
    │   ├── TokenBadge.tsx
    │   ├── VegBadge.tsx
    │   └── WhatsAppActionModal.tsx
    ├── services/
    │   ├── orderMerge.ts
    │   ├── printService.ts
    │   ├── storage.ts                # Barrel re-exporting all storage/* modules
    │   ├── storage/                  # 9 focused domain modules
    │   │   ├── customerRepo.ts
    │   │   ├── database.ts           # In-memory cache + serialized AsyncStorage persistence
    │   │   ├── exportService.ts
    │   │   ├── helpers.ts
    │   │   ├── menuRepo.ts
    │   │   ├── orderMath.ts
    │   │   ├── orderRepo.ts
    │   │   ├── settingsRepo.ts
    │   │   └── waitTimeService.ts
    │   ├── supabaseClient.ts
    │   ├── supabaseSyncService.ts
    │   └── whatsappService.ts
    ├── theme/
    │   ├── colors.ts
    │   └── ThemeContext.tsx
    ├── types/index.ts
    └── utils/
        ├── customerAutocomplete.ts
        └── groupMenuItems.ts         # UI-only variant grouping for Take Order
```

### 2.3 System Architecture Diagram (`[AS-BUILT]`)

```mermaid
flowchart TB
  subgraph UI["React Native UI Layer (App.tsx)"]
    TP["ThemeProvider (@koji_theme_mode)"]
    CP["CartProvider (@koji_draft_cart)"]
    T1["TakeOrderScreen\n(Grouped Variant Chips)"]
    T2["OrderListScreen (Timeline)\n(FIFO/Newest Sort Toggle)"]
    T3["AdminScreen\n(Hub + 7 admin/* views + CloudSync + DishTally)"]
    TP --> CP --> T1
    CP --> T2
    CP --> T3
  end

  subgraph DATA["Local Static Assets & UI Helpers"]
    MJ["src/data/menu.json\n(42 flat items, sortOrder 1..42)"]
    MI["src/data/menuImages.ts\n(16 × 300×300 local .jpg)"]
    GM["src/utils/groupMenuItems.ts\n(UI-only grouping -> 22 cards)"]
  end

  subgraph SVC["Service Layer (src/services/*)"]
    ST["storage.ts (barrel)\n→ storage/* (9 modules)"]
    MEM["database.ts\nIn-Memory Cache +\nSerialized Write Chain"]
    OM["orderMerge.ts"]
    SS["supabaseSyncService.ts\n(Write-Through Queue + Realtime)"]
    PS["printService.ts\n(ESC/POS 48/32-col + Auto-Cut)"]
    WS["whatsappService.ts\n(Intent + wa.me + SMS Fallback)"]
  end

  subgraph LOCAL["Local Persistence (Offline-First)"]
    AS[("AsyncStorage\nkoji_orders_cache\nkoji_menu_cache\nkoji_sold_out_dates\nkoji_pending_sync_queue\n@koji_* settings")]
    FS[("Device FileSystem\nPDF / CSV / VCF")]
  end

  subgraph CLOUD["Shared Source of Truth & External"]
    SB[("Supabase Postgres + Realtime\nkoji_orders\nkoji_menu_items\nkoji_settings")]
    RBT["RawBT Android App"]
    WA["WhatsApp Business / WhatsApp / SMS"]
    CT["Device / Google Contacts"]
  end

  T1 --> GM
  T1 --> MI
  T3 --> MI
  ST --> MJ
  ST --> MEM
  MEM --> AS
  ST --> OM
  ST --> SS
  ST --> FS
  ST --> CT
  SS --> MEM
  SS <-->|"REST + Realtime WS\n(koji-live-pos-sync)"| SB
  PS -->|"rawbt:data:text/plain;base64,..."| RBT
  WS -->|"Android Intent / wa.me / sms:"| WA
```

### 2.4 Storage & Multi-Phone Sync Architecture (`AsyncStorage` + In-Memory Cache + Supabase)
- **`expo-sqlite` Removed:** Native SQLite (`koji_pos.db` / WAL) has been completely removed and uninstalled to eliminate `database is locked` and overlapping transaction errors.
- **In-Memory Cache + Serialized `AsyncStorage` (`src/services/storage/database.ts`):**
  - After first load, `ordersCache`, `menuCache`, `soldOutDatesCache`, and `pendingQueueCache` stay in memory so screen switches (e.g., **Admin → Menu Management**, **Order History**, **Dish Tally**) return data in `< 1 ms` with zero disk reads.
  - Every mutation updates memory immediately (optimistic feel on **Save Order** and **Mark Dish Done**), schedules a serialized fire-and-forget `AsyncStorage` write (`runSerialized` + `schedulePersist`), and enqueues a background Supabase sync via `pending_sync_queue`.
- **Multi-Phone Model:** Each device maintains its own fast local copy for offline resilience and instant taps, while **Supabase** (`koji_orders`, `koji_menu_items`, `koji_settings`) is the shared source of truth across phones/tablets via `koji-live-pos-sync` Realtime subscriptions and ID-based conflict merging (newer `updated_at` wins; settled paid orders are never reverted).

> **Data Safety Note (Android App Storage vs Cache):**  
> - **Clearing Cache** leaves `AsyncStorage` (local orders, menu, and settings) completely intact.  
> - **Clearing Android Storage** (or **uninstalling the app**) permanently wipes `AsyncStorage` on that device. Always open **Admin → Cloud Sync** and run **Sync & Migrate Existing Data** while online before uninstalling, clearing storage, or switching APK builds.

---

## 3. Complete Feature Inventory (`[AS-BUILT]`)

1. **Bundled Local Dish Images (`src/data/menuImages.ts`, `assets/menu/`):**
   - **16 optimized `300×300` `.jpg` images** (**340.7 KB total**) statically bundled via `require('../../assets/menu/<file>.jpg')` and mapped by exact `item.id` in `MENU_ITEM_IMAGES` (`getMenuItemImage(id)`).
   - **42/42 items mapped (0 unmapped, 0 unused assets):** all 8 Sushi rolls and 4 Mocktails/drinks have unique images; Wok & Crisp variants share `wok-crisp-glaze.jpg` / `wok-tossed.jpg`; Rice & Noodles variants share `fried-rice.jpg` / `noodles.jpg`.
   - `MenuItemCard.tsx` is wrapped in `React.memo` and uses `fadeDuration={0}` for lag-free scrolling; the Spoon-Fork icon (`Utensils`) is shown **only** when `getMenuItemImage(id)` returns `null`.
2. **Take Order Screen — UI-Only Grouped Variant Chips (`src/utils/groupMenuItems.ts`):**
   - All **42 menu items remain flat `item.id` entries** in `src/data/menu.json`, `AsyncStorage`, and Supabase (`sortOrder: 1..42`) so Kitchen Timeline, KOTs, Dish Tally, and reports stay 100% identical.
   - `groupMenuItemsForDisplay()` visually groups matching base dishes in **Wok & Crisp** (5 cards covering 15 items) and **Rice & Noodles** (5 cards covering 15 items), reducing the scrolling list from **42 → 22 display cards** (8 Sushi + 5 Wok & Crisp + 5 Rice & Noodles + 4 Mocktail).
   - Each grouped card displays compact horizontal chips with colored dots: **`Paneer` / `Veg`** (green `#22C55E`), **`Chicken`** (red `#EF4444`), **`Prawn`** (coral `#F97316`).
   - Tapping a chip switches the active variant on that card (updating price, `VegBadge`, bundled image, and `+`/`-` stepper target `item.id`).
   - Variants in the cart display a compact **`×qty`** badge directly on their chip; unavailable variants (`sold_out` / `off_menu`) render muted/strikethrough and disabled, with automatic fallback to the first available variant.
3. **Timeline Tab — Search + Sort Toggle (`src/screens/OrderListScreen.tsx`):**
   - Compact **`40×40` square sort toggle button** sits directly beside the search bar in the same horizontal row, matching search bar height, border radius (`12`), border width (`1.2`), and theme palette.
   - Flips between ascending **`'asc'`** (oldest-first FIFO — default) and descending **`'desc'`** (newest-first) using `ArrowUp` / `ArrowDown` from `lucide-react-native` with dynamic `accessibilityLabel` and non-mutating sort inside `filteredOrders` `useMemo`.
4. **Admin → Order History (`src/screens/AdminScreen.tsx`, `src/screens/admin/OrderHistoryView.tsx`):**
   - Defaults strictly to **`Today`** (local calendar day `00:00:00`–`23:59:59`) so thousands of historical orders never render at once.
   - Filter chips: **`Today`** (default), **`Yesterday`**, and **`Custom`** (opens a custom date/range modal with inclusive **From Date** / **To Date**, **Clear**, and **Apply** buttons reusing `DatePickerModal`).
   - Summary stats (`Total Orders`, `Total Revenue`) calculate strictly from the *filtered* orders inside `useMemo`, rendered with a virtualized `FlatList`.
5. **Admin → Menu Management (`src/screens/admin/MenuManageView.tsx`):**
   - Virtualized `FlatList` with `React.memo` row card (`MenuManageCard`), compact **`44×44` bundled local thumbnails** (`borderRadius: 8`, `fadeDuration={0}`), `sortOrder` ascending sequence, search & category pills, 3-state availability toggles (`available` / `sold_out` / `off_menu`), and Reset All Sold Out.
6. **Admin → Customer Directory (`src/screens/admin/CustomerDirectoryView.tsx`):**
   - **Retained / unchanged** in the current build: deferred aggregation, virtualized `FlatList`, holiday broadcast tracking (`@koji_holiday_sent_<dateKey>`), device/Google Contacts sync (`expo-contacts/legacy`), and `.vcf` export.
7. **Responsive Mobile & Tablet Layout:** `useResponsiveLayout()` detects `isTablet = width >= 768` and `isLargeTablet = width >= 1024`. Tablet renders a 2-pane split POS workstation on `Take Order` and 2-column grids on Timeline, Admin Hub, Menu Management, Order History, and Customer Directory.
8. **Split Payments, Add-On Batches, Refunds, RawBT Printing & WhatsApp:**
   - Supports `UPI` (dynamic QR), `Cash`, `UPI + Cash`, `Partial`, discounts, `KotBatch` tracking, split station KOTs with bold 2-line multi-station footer (`>= 2` stations), hardware auto-cut (`GS V 66 0`), WhatsApp Business/Standard/SMS pickup alerts, and `/-` itemized WhatsApp bills with `Refund / Cancelled` line and `KOJI_GOOGLE_REVIEW_URL`.
9. **Dish Tally (`DishTallyView.tsx`), Report Exports & Dark Mode (`Dim Slate & Soft Sage`):**
   - Everyday local-date switcher + 2-column `Dish | QTY` table, date-range PDF/CSV exports (`expo-print` / `expo-file-system/legacy` / `expo-sharing`), and persistent Light/Dark mode toggled via the Sun/Moon icon in the `AdminScreen` top-right header.

---

## 4. UI Screens, Navigation & Design System (`[AS-BUILT]`)

### 4.1 Navigation Architecture
`App.tsx` implements a custom 3-tab bottom navigation dock:
1. **Take Order** (`activeTab = 'take_order'`) → `<TakeOrderScreen />`
2. **Timeline** (`activeTab = 'orders_timeline'`) → `<OrderListScreen />` (active orders badge `1–99+`)
3. **Admin** (`activeTab = 'admin'`) → `<AdminScreen />` (manages `hub` + 9 sub-views)

### 4.2 Admin Hub Cards — Exact Order, Titles & Subtitles (`src/screens/AdminScreen.tsx`)

| # | Card Title | Subtitle | Component / View |
|---|---|---|---|
| 1 | `Cloud Sync` | `Live multi-device Supabase sync` | `CloudSyncScreen.tsx` |
| 2 | `UPI & QR Code Setup` | `Manage UPI ID & dynamic QR` | `admin/UpiSetupView.tsx` |
| 3 | `Dish Tally` | `Shift item counts & quantities sold` | `DishTallyView.tsx` |
| 4 | `Menu Management` | `View, edit prices, or toggle availability` | `admin/MenuManageView.tsx` |
| 5 | `Order History` | `Full shift history, dates & receipts` | `admin/OrderHistoryView.tsx` |
| 6 | `Customer Directory` | `Sync contact data` | `admin/CustomerDirectoryView.tsx` *(retained/unchanged)* |
| 7 | `Export Report` | `Download order history PDF & CSV` | `admin/ExportReportView.tsx` |
| 8 | `Printer Settings` | `Paper width & RawBT setup` | `admin/PrinterSettingsView.tsx` |
| 9 | `Notification Channel` | Dynamic: `WhatsApp Business` / `Standard WhatsApp` / `SMS (Offline Text Messaging)` | `admin/NotificationSettingsView.tsx` |

### 4.3 Theme Tokens (`src/theme/colors.ts`)

| Token | Light Mode (`lightColors`) | Dark Mode (`darkColors` — *Dim Slate & Soft Sage*) |
|---|---|---|
| `background` | `#F4F6F4` | `#1F2329` |
| `surface` | `#FFFFFF` | `#272C35` |
| `surfaceElevated` | `#FFFFFF` | `#303641` |
| `border` | `#E1E7E2` | `#3B4250` |
| `textPrimary` | `#111813` | `#DCE1E7` |
| `textSecondary` | `#5A6B5E` | `#9BA4B2` |
| `primary` | `#11381E` | `#3B634C` |
| `primaryAccentText` | `#11381E` | `#8DBBA0` |
| `onPrimary` | `#FFFFFF` | `#F4F7F5` |
| `success` / `danger` / `warning` | semantic light | `#89B591` / `#D89090` / `#CFA16B` |
| `inputBg` / `chipBg` | light neutral | `#23272F` / `#2D333D` |

---

## 5. Data Models, Menu Schema & Database Schema

### 5.1 Current Menu Catalog (`src/data/menu.json` — 42 Flat Items, `sortOrder: 1..42`)

| Category | Items | Ordering | Bundled Local Images (`assets/menu/`) |
|---|---:|---|---|
| `Sushi` | 8 | Veg (`sushi-1..3`) → Non-Veg (`sushi-4..8`) | 8 unique `300×300` `.jpg` files |
| `Wok & Crisp` | 15 | Grouped by base dish (`Bang Bang` → `Gochujang` → `Kung Pao` → `Dragon` → `Honey Chilly`), each `Paneer → Chicken → Prawn` | Shared `wok-crisp-glaze.jpg` & `wok-tossed.jpg` |
| `Rice & Noodles` | 15 | Grouped by base dish (`Fried Rice` → `Schezwan Rice` → `Burnt Garlic Rice` → `Chilli Garlic Noodles` → `Hakka Noodles`), each `Veg → Chicken → Prawn` | Shared `fried-rice.jpg` & `noodles.jpg` |
| `Mocktail` | 4 | `Condiments Highball`, `Green Apple Yuzu`, `Diet Coke` (₹50), `Water Bottle` (₹30) | 4 unique `300×300` `.jpg` files |

### 5.2 Supabase Tables (`[AS-BUILT]` Schema Mapped in `supabaseSyncService.ts`)

> **External / Needs Verification:** RLS policies, indexes, triggers, and Realtime publication settings are managed inside the Supabase dashboard and are not checked into this repo.

| Table | Primary Key | Key Columns |
|---|---|---|
| `koji_orders` | `id` | `token_number`, `customer_name`, `customer_phone`, `items`, `total`, `payment_mode`, `status`, `created_at`, `updated_at`, `payload` (full `Order` JSONB incl. `kotBatches`, `payments`, `refunds`) |
| `koji_menu_items` | `id` | `name`, `price`, `category`, `is_veg`, `description`, `image_url`, `is_available`, `availability_status`, `sort_order` (`1..42`), `updated_at` *(seeded atomically via `supabase/seed_menu_from_json.sql`)* |
| `koji_settings` | `id` (`'default'`) | `payload` JSONB (`upiConfig`, `paperWidth`, `autoPrintKot`, `notifyChannel`, wait offsets), `updated_at` |

### 5.3 Complete `AsyncStorage` Key Registry
- **Cached Data:** `koji_orders_cache`, `koji_menu_cache`, `koji_sold_out_dates`, `koji_pending_sync_queue`
- **Migration / Sync Flags:** `@koji_menu_order_normalized_v1`, `@koji_legacy_payment_backfill_v1`, `@koji_last_supabase_sync_at`, `@koji_settings_updated_at`
- **Store / Device Preferences:** `@koji_upi_config`, `@koji_payment_qr`, `@koji_last_active_date`, `@koji_paper_width`, `@koji_autoprint_kot`, `@koji_notify_channel`, `@koji_contact_sync_account`, `@koji_holiday_sent_<dateKey>`, `@koji_sushi_wait_offset`, `@koji_kitchen_wait_offset`, `@koji_draft_cart`, `@koji_theme_mode`

---

## 6. Services, Utilities & Function Catalog

| Module | Key Exports |
|---|---|
| `src/services/storage.ts` | Barrel re-exporting all 9 `src/services/storage/*` modules + `orderMerge` helpers + `resetStaleSoldOutItems` |
| `src/services/storage/database.ts` | `runSerialized`, `dbGetAllOrders`, `dbUpsertOrder`, `dbDeleteOrders`, `dbReplaceAllOrders`, `dbClearAllOrders`, `dbGetAllMenuItems`, `dbReplaceAllMenuItems`, `dbGetAllSoldOutDates`, `dbReplaceAllSoldOutDates`, `dbGetPendingSyncTasks`, `dbReplacePendingSyncQueue` |
| `src/services/storage/orderRepo.ts` | `runLegacyOrderPaymentBackfill` (once via `@koji_legacy_payment_backfill_v1`), `getOrders`, `saveOrder`, express drinks, status/payment/refund/print/notify updates, `clearTodayOrders`, `clearAllOrders`, `getDailyMetrics`, `getNextToken` |
| `src/services/storage/menuRepo.ts` | `normalizeSavedMenuOrder` (no-op preserving `sortOrder`), `getMenuItems`, `resetMenuToDefault`, `addMenuItem`, `updateMenuItem`, `setItemAvailabilityStatus`, `toggleItemAvailability`, `resetAllSoldOutItems`, `deleteMenuItem` |
| `src/services/storage/orderMath.ts` | `calculateTodayToken`, `recalculateOrderTotal`, `getOrderBalanceDue`, `getOrderUpiPaid`, `getOrderCashPaid`, `getOrderAmountPaid`, `isOrderFullyPaid`, `isOrderUnpaid`, `getOrderDueAmount` |
| `src/services/storage/settingsRepo.ts` | UPI config, QR URI, `checkAndHandleDailyRollover`, Sushi/Kitchen wait offsets |
| `src/services/storage/waitTimeService.ts` | Station classification, active kitchen backlog estimators, `formatWaitWindow` |
| `src/services/storage/customerRepo.ts` | `getCustomerProfiles`, `extractUniqueCustomers`, contact sync / `.vcf` export, holiday broadcast tracking |
| `src/services/storage/exportService.ts` | `filterOrdersForExport`, `getItemsSoldSummary`, `getItemsSoldToday`, `generateCsvFromOrders`, `generatePdfHtmlFromOrders`, `exportOrdersReportPdf`, `exportOrdersReport` |
| `src/services/supabaseSyncService.ts` | `startSupabaseRealtimeSync`, `migrateLocalDataToSupabase`, `pullAndMergeFromSupabase`, `flushPendingSyncQueue`, `syncOrderToSupabase`, `syncMenuItemsToSupabase`, `syncSettingsToSupabase`, `resetStaleSoldOutItems` |
| `src/services/printService.ts` | `getOrderStationKots`, `formatMultiStationKotFooterLines`, `formatAllStationKots`, `formatCustomerReceipt`, `printKot`, `printCustomerReceipt`, `sendToRawBt` |
| `src/services/whatsappService.ts` | `KOJI_GOOGLE_REVIEW_URL`, `sendOrderReadyNotification`, `sendAddonReadyNotification`, `sendDishReadyNotification`, `sendWhatsAppBill` (`/-` format) |
| `src/utils/groupMenuItems.ts` | `groupMenuItemsForDisplay`, `getGroupAvailabilityBucket` |
| `src/data/menuImages.ts` | `MENU_ITEM_IMAGES`, `getMenuItemImage(id)` |

---

## 7. Functional & Non-Functional Requirements

| ID | Requirement | Status |
|---|---|---|
| **FR-01** | Create, edit (`KotBatch` add-ons), complete, and cancel orders (`Dine-in`, `Parcel`, `Car`). | `[AS-BUILT]` |
| **FR-02** | Maintain sequential daily tokens resetting on local midnight rollover. | `[AS-BUILT]` |
| **FR-03** | 3-state dish availability (`available`, `sold_out`, `off_menu`) with next-day auto-reset of `sold_out` only. | `[AS-BUILT]` |
| **FR-04** | Split KOT thermal printing (3 stations, multi-station footer `>= 2`, auto-cut, 48/32-col). | `[AS-BUILT]` |
| **FR-05** | Split UPI+Cash payments, partial dues, discounts, and refunds. | `[AS-BUILT]` |
| **FR-06** | WhatsApp Business/Standard/SMS pickup alerts and itemized bills (`/-` format + review link). | `[AS-BUILT]` |
| **FR-07** | Instant in-memory cache + serialized `AsyncStorage` + live Supabase sync with retry queue. | `[AS-BUILT]` |
| **FR-08** | Bundled local `300×300` `.jpg` images (`getMenuItemImage`) with `React.memo` & `fadeDuration={0}`. | `[AS-BUILT]` |
| **FR-09** | UI-only grouped variant chips (`Paneer`/`Veg`, `Chicken`, `Prawn`) in Take Order with `×qty` badges. | `[AS-BUILT]` |
| **FR-10** | Timeline search + inline `asc`/`desc` sort toggle button. | `[AS-BUILT]` |
| **FR-11** | Order History defaulting to **Today**, with `Yesterday` / `Custom` date range & filtered totals. | `[AS-BUILT]` |
| **FR-12** | Multi-tenant Auth/RBAC, strict RLS, GST invoicing, table/floor plan, KDS, inventory/BOM. | `[TARGET]` |

---

## 8. SaaS Product Gap Analysis (`[TARGET — SaaS PRODUCT]`)

| Capability Area | Current `[AS-BUILT]` | Target Petpooja-Style SaaS `[TARGET]` | Priority |
|---|---|---|---|
| **Auth & RBAC** | Shared Supabase anon key, no user login. | Supabase Auth (Email/OTP/PIN) + roles (`super_admin`, `owner`, `manager`, `cashier`, `kitchen`). | **P0** |
| **Multi-Tenancy & RLS** | Single `koji_settings` row (`'default'`). | `tenants`, `outlets`, `tenant_members`, `tenant_id`/`outlet_id` + strict RLS. | **P0** |
| **White-Label Branding** | Hardcoded Kōji address, review URL, and `menuImages.ts`. | Dynamic tenant logo, address, GSTIN, FSSAI, review URL, cloud-hosted menu images. | **P1** |
| **GST & Day-Close** | Subtotal − Discount = Total; daily KPI summary. | CGST/SGST slabs, HSN, FY invoice series, Cash Drawer Z-Report. | **P1** |
| **Tables, Inventory & KDS** | Order type flags; manual availability; RawBT broadcast. | Floor/table grid, recipes/BOM deduction, direct LAN/BT station printers & KDS app. | **P2** |
| **Aggregators & Billing** | None. | Zomato/Swiggy webhooks, web owner portal, Razorpay/Stripe SaaS subscriptions. | **P3** |

---

## 9. Testing, Build, Release & Deployment (SDLC Phases 5–7)

### 9.1 Automated Testing & Verification
```bash
npm test          # Jest (jest-expo): 3 suites, 29 unit tests (orderMath, orderMerge, whatsappBill)
npx tsc --noEmit  # Strict TypeScript check (0 errors)
npx expo lint     # ESLint check
```

### 9.2 Building the Android Preview APK (`eas.json`)
- EAS Project ID: `d0a10cca-2521-46ab-8f46-a556550820a1` (`owner: "nishhant"`, `package: "com.niishhh.kojipos"`, `cli.version: ">= 27.5.0"`).
- Ensure both environment variables are configured in the **`preview`** environment on EAS before building (`External / Needs Verification`):
  - `EXPO_PUBLIC_SUPABASE_URL`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- Build command:
  ```bash
  npx eas-cli build -p android --profile preview
  ```
- **Before installing a new build over an older one:** open **Admin → Cloud Sync** while online and tap **Sync & Migrate Existing Data** so no local-only orders in `AsyncStorage` are lost if Android Storage is cleared or the app is uninstalled.

### 9.3 Android APK Installation Troubleshooting
- **Opening the downloaded APK:** Save/download the file as an ASCII-safe name (e.g., `koji.apk`) and open it directly from Android **My Files** / **Files** app instead of tapping the Chrome download notification (Chrome's installer prompt frequently fails silently or blocks sideloading).
- **Samsung One UI 6+ devices:** If Android shows *"Blocked by Auto Blocker"* or refuses to install, temporarily toggle off **Settings → Security and privacy → Auto Blocker**, install `koji.apk`, and turn Auto Blocker back on afterward.

---

## 10. Risks, Technical Debt & Next Sprint Plan

| Severity | Item | Mitigation |
|---|---|---|
| **Critical** | **No Supabase Auth / RLS (`External / Needs Verification`)** | Add Supabase Auth + strict tenant-scoped RLS before any multi-tenant rollout. |
| **Medium** | **Legacy `expo-contacts/legacy` & `expo-file-system/legacy` imports** | Migrate to modern Expo 58 APIs in a future maintenance sprint. |
| **Medium** | **Large `AdminScreen.tsx` state coordinator (~2,300 lines)** | Already extracted 7 sub-views into `src/screens/admin/`; next step is moving state hooks into dedicated domain hooks. |
| **Low** | **Hardcoded store strings & bundled `assets/menu/*.jpg`** | Move branding, receipt address, review URL, and dish images to tenant cloud config for SaaS. |

### Next Sprint Roadmap
1. **Sprint 1:** Supabase Auth + staff PIN login + checked-in SQL migrations (`supabase/migrations/`).
2. **Sprint 2:** Multi-tenant `tenants` / `outlets` schema, RLS, and white-label receipt/WhatsApp branding.
3. **Sprint 3:** GST tax slabs, FY invoice sequence, Cash Drawer opening/closing & Z-Report.
4. **Sprint 4:** Table/floor plan, dedicated KDS mode, direct LAN/BT station printing, and aggregator adapters.

# Kōji POS — Software Requirements Specification (SRS) & SaaS Product Blueprint

**Document Version:** 1.0  
**Audit Date:** 2026-12-23  
**Repository:** `E:\Projects\Koji` (App Version `1.3.1`, Android `versionCode: 18`)  
**Status Legend:**
- **`[AS-BUILT]`** — Currently implemented and verified in `E:\Projects\Koji`.
- **`[TARGET — SaaS PRODUCT]`** — Required capability to evolve Kōji into a multi-tenant, white-label Restaurant / Cafe / Food-Cart POS SaaS product (Petpooja-style).
- **`External / Needs Verification`** — Configured outside this repository (e.g., Supabase dashboard RLS policies, SQL DDL, Edge Functions, Play Console signing).

---

## 1. Project Overview & Product Vision (SDLC Phase 1: Planning)

### 1.1 Executive Summary
- **`[AS-BUILT]`** **Kōji POS** is an offline-first, mobile- and tablet-responsive Point-of-Sale (POS) application built with Expo (`~58.1.4`), React Native (`0.88.2`), and TypeScript (`~6.0.3`) for **Kōji – Asian Crafted Fusion** (New Magdalla, Dumas Road, Surat, Gujarat, 395007). It runs locally on Android/iOS/Web using `AsyncStorage` as its primary cache, synchronizes across devices in real time via **Supabase** (`koji_orders`, `koji_menu_items`, `koji_settings`), dispatches thermal Kitchen Order Tickets (KOTs) and customer bills to **RawBT** (`ESCPOS`), and sends pickup notifications and itemized bills through **WhatsApp Business / WhatsApp / SMS**.
- **`[TARGET — SaaS PRODUCT]`** Transform Kōji from a single-brand, single-outlet POS app into a **white-label, multi-tenant POS SaaS platform** comparable to Petpooja — supporting multiple restaurant/cafe/food-cart tenants, multiple outlets per tenant, role-based staff logins, cloud-managed billing & subscriptions, centralized analytics, GST-compliant invoicing, table/floor management, inventory/recipe tracking, and aggregator integrations (Zomato/Swiggy).

### 1.2 Stakeholders & Target Personas

| Persona | Scope | Needs & Primary Workflows |
|---|---|---|
| **Super Admin / SaaS Owner** | `[TARGET]` | Onboard tenants, manage subscription plans, monitor system health, feature flags, and support tickets. |
| **Business Owner** | `[AS-BUILT]` / `[TARGET]` | View sales metrics, manage menu & pricing, export PDF/CSV reports, configure UPI QR, monitor live sync, and (target) view multi-outlet dashboards & P&L. |
| **Store Manager** | `[TARGET]` | Manage shifts, cash drawer reconciliation, staff roles, discounts/void approvals, stock/sold-out resets, and daily closing reports. |
| **Cashier** | `[AS-BUILT]` | Rapid order entry, customer lookup/autocomplete, split UPI+Cash payments, refunds/cancellations, KOT & bill printing, WhatsApp bill sharing. |
| **Kitchen Staff** | `[AS-BUILT]` | Receive split station KOTs (`VEG SUSHI KOT`, `NON-VEG SUSHI KOT`, `WOK & KITCHEN KOT`), see add-on batches & multi-station hold footers, prep orders. |
| **Customer** | `[AS-BUILT]` | Receive WhatsApp pickup alerts (full order / add-on / single dish) and itemized WhatsApp bills with optional Google review link; pay via dynamic UPI QR or Cash. |

### 1.3 Core Value Proposition
- **Zero-latency offline-first counter operations:** Orders are written immediately to `AsyncStorage` and queued in `koji_pending_sync_queue` for background Supabase retry.
- **Station-aware kitchen routing with zero extra paper:** Splits orders into up to 3 station KOT slips and prints a bold 2-line cross-station footer only when `activeStationCount >= 2`.
- **Fast mobile + tablet split workstation:** Phone single-column POS and tablet (`>= 768px`) 2-pane split view with live pinned cart pane.
- **Direct customer loop:** Built-in customer directory, phone contact sync (`expo-contacts`), and WhatsApp Business pickup + bill messaging.

### 1.4 Scope Boundaries

| Phase | Included Capabilities |
|---|---|
| **Phase 1 — Current (`[AS-BUILT]`)** | Single-outlet POS (`Take Order`, `Timeline`, `Admin`), dynamic menu with 3-state availability (`available` / `sold_out` / `off_menu`), split UPI+Cash payments, refunds/cancellations, `KotBatch` tracking, RawBT ESC/POS printing (48-col & 32-col), WhatsApp/SMS notifications & bill sending, Dish Tally, Order History, Customer Directory + VCF/device contact sync, PDF/CSV export, Dim Slate & Soft Sage Dark Mode, Supabase real-time sync. |
| **Phase 2 — Multi-Tenant SaaS Foundation (`[TARGET]`)** | Supabase Auth + RBAC (`owner`, `manager`, `cashier`, `kitchen`), `tenants`/`outlets` isolation with strict RLS, GST tax slabs & invoice numbering, onboarding wizard, white-label branding per tenant, table/floor plan, cash drawer shift management, audit logs. |
| **Phase 3 — Commercial Scale (`[TARGET]`)** | Inventory & recipe BOM deduction, supplier POs, KDS (Kitchen Display System) tablet mode, QR self-ordering, Zomato/Swiggy order sync, loyalty/CRM campaigns, SaaS subscription billing (Razorpay/Stripe), web admin portal. |

---

## 2. Tech Stack, Repository Structure & Architecture

### 2.1 Dependency Audit (`package.json`)

| Category | Package | Version | Purpose (`[AS-BUILT]`) |
|---|---|---|---|
| **Core** | `expo` | `~58.1.4` | Managed Expo SDK & native runtime |
| **Core** | `react` | `19.3.0` | UI runtime |
| **Core** | `react-native` | `0.88.2` | Cross-platform native UI framework |
| **Core** | `react-native-web` | `^0.21.4` | Web preview support |
| **Language** | `typescript` | `~6.0.3` | Strict type checking (`strict: true` in `tsconfig.json`) |
| **Backend / Cloud** | `@supabase/supabase-js` | `^2.120.0` | Postgres CRUD & Realtime WebSocket subscriptions |
| **Backend / Cloud** | `react-native-url-polyfill` | `^4.0.0` | URL polyfill for Supabase in React Native |
| **Storage** | `@react-native-async-storage/async-storage` | `2.2.0` | Offline-first local persistence |
| **UI & Icons** | `lucide-react-native` | `^1.69.0` | Vector icon system |
| **UI & Icons** | `react-native-svg` | `15.16.0` | SVG rendering (icons & QR codes) |
| **UI & Icons** | `react-native-qrcode-svg` | `^6.3.54` | Dynamic UPI QR code rendering |
| **UI & Icons** | `react-native-safe-area-context` | `~5.11.1` | Safe area insets on notched phones/tablets |
| **Device / Native** | `expo-clipboard` | `~58.0.4` | Copy helpers (UPI/token/phone) |
| **Device / Native** | `expo-contacts` | `~58.0.12` | Sync customer directory to device/Google Contacts (uses `expo-contacts/legacy`) |
| **Device / Native** | `expo-file-system` | `~58.0.14` | CSV/PDF/VCF export file generation (`expo-file-system/legacy`) |
| **Device / Native** | `expo-haptics` | `~58.0.8` | Tactile feedback on cart, tabs, and save actions |
| **Device / Native** | `expo-image-picker` | `~58.0.10` | Upload custom static UPI QR image |
| **Device / Native** | `expo-intent-launcher` | `~58.0.3` | Direct Android intent to `com.whatsapp.w4b` / `com.whatsapp` |
| **Device / Native** | `expo-keep-awake` | `~58.0.4` | Prevent screen sleep during active shift |
| **Device / Native** | `expo-print` | `~58.0.9` | HTML-to-PDF order report generation |
| **Device / Native** | `expo-sharing` | `~58.0.24` | Native share sheet for CSV/PDF/VCF exports |
| **Device / Native** | `expo-status-bar` | `~58.0.6` | Dynamic light/dark status bar |
| **Dev Tools** | `eslint` / `eslint-config-expo` | `^9.0.0` / `~58.0.4` | Linting |
| **Dev Tools** | `@types/react` | `~19.3.0` | React TypeScript types |

**Scripts:** `start` (`expo start`), `android` (`expo start --android`), `ios` (`expo start --ios`), `web` (`expo start --web`), `lint` (`expo lint`).

### 2.2 Repository Structure (`E:\Projects\Koji`)

```text
E:\Projects\Koji
├── index.ts                      # registerRootComponent(App)
├── App.tsx                       # ThemeProvider, SafeAreaProvider, CartProvider, 3-tab AppShell
├── app.json                      # Expo config (name: Kōji, v1.3.1, versionCode: 18, plugins)
├── eas.json                      # EAS Build profiles (development, preview, production)
├── tsconfig.json                 # extends expo/tsconfig.base, strict: true
├── eslint.config.js              # ESLint flat config
├── package.json                  # Dependencies & scripts
├── .env                          # EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY
├── old-keystore.jks              # Legacy Android keystore (see Section 10 security risk)
├── assets/                       # logo.png, images/adaptive-icon.png, icon.png, splash-icon.png
├── screenshots/                  # Screenshot_1.jpg .. Screenshot_10.jpg
├── docs/
│   └── SRS_AND_PRODUCT_BLUEPRINT.md
└── src/
    ├── constants/theme.ts        # Legacy COLORS alias, SPACING, FONTS
    ├── context/CartContext.tsx   # Global draft cart state persisted to @koji_draft_cart
    ├── data/menu.json            # 23 seed dishes across 4 categories
    ├── hooks/useResponsiveLayout.ts
    ├── screens/                  # 5 screens
    │   ├── TakeOrderScreen.tsx
    │   ├── OrderListScreen.tsx
    │   ├── AdminScreen.tsx
    │   ├── CloudSyncScreen.tsx
    │   └── DishTallyView.tsx
    ├── components/               # 17 components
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
    ├── services/                 # 6 services
    │   ├── orderMerge.ts
    │   ├── printService.ts
    │   ├── storage.ts
    │   ├── supabaseClient.ts
    │   ├── supabaseSyncService.ts
    │   └── whatsappService.ts
    ├── theme/                    # 2 files
    │   ├── colors.ts
    │   └── ThemeContext.tsx
    ├── types/index.ts            # 30 exported types/interfaces
    └── utils/customerAutocomplete.ts
```

### 2.3 System Architecture Diagram (`[AS-BUILT]`)

```mermaid
flowchart TB
  subgraph UI["React Native UI Layer (App.tsx)"]
    TP["ThemeProvider (@koji_theme_mode)"]
    CP["CartProvider (@koji_draft_cart)"]
    T1["TakeOrderScreen"]
    T2["OrderListScreen (Timeline)"]
    T3["AdminScreen (Hub + 9 Sub-Views)"]
    T3A["CloudSyncScreen"]
    T3B["DishTallyView"]
    TP --> CP --> T1
    CP --> T2
    CP --> T3
    T3 --> T3A
    T3 --> T3B
  end

  subgraph SVC["Service Layer (src/services/*)"]
    ST["storage.ts\n(CRUD, Wait Est., Exports, Contacts)"]
    OM["orderMerge.ts\n(Conflict Merge, Availability, KOT Batches)"]
    SS["supabaseSyncService.ts\n(Write-Through Queue & Realtime)"]
    SC["supabaseClient.ts"]
    PS["printService.ts\n(ESC/POS 48/32-col + Auto-Cut)"]
    WS["whatsappService.ts\n(Intent + wa.me + SMS Fallback)"]
  end

  subgraph LOCAL["Local Persistence (Offline-First)"]
    AS[("AsyncStorage\nkoji_orders_cache\nkoji_menu_cache\nkoji_sold_out_dates\nkoji_pending_sync_queue\n@koji_* settings")]
    FS[("Device FileSystem\nPDF / CSV / VCF")]
  end

  subgraph CLOUD["Cloud & External Integrations"]
    SB[("Supabase Postgres + Realtime\nkoji_orders\nkoji_menu_items\nkoji_settings")]
    RBT["RawBT Android App\n(rawbt:data:text/plain;base64,...)"]
    WA["WhatsApp Business / WhatsApp / SMS\n(IntentLauncher / Linking)"]
    CT["Device / Google Contacts\n(expo-contacts/legacy)"]
  end

  T1 --> ST
  T2 --> ST
  T3 --> ST
  T3A --> SS
  T1 --> PS
  T2 --> PS
  T3 --> PS
  T2 --> WS
  T3 --> WS

  ST --> OM
  ST --> AS
  ST --> SS
  ST --> FS
  ST --> CT
  SS --> OM
  SS --> AS
  SS --> SC
  SC <-->|"REST + Realtime WS\n(koji-live-pos-sync)"| SB
  PS -->|"ESC/POS Base64"| RBT
  WS -->|"Android Intent / wa.me / sms:"| WA
```

### 2.4 Environment & Config Notes
- `.env` contains only two public client variable names (values intentionally omitted):
  - `EXPO_PUBLIC_SUPABASE_URL`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- If env vars are missing, `src/services/supabaseClient.ts` gracefully falls back to offline-only mode (`connectionState: 'unconfigured'`).
- **Managed Workflow:** No local `android/` or `ios/` folders exist (Continuous Native Generation). Native permissions and plugins are declared solely in `app.json`.
- **Note on `plugins/withGradleVersion.js`:** Not currently present in the workspace and not registered in `app.json`.

---

## 3. Complete Feature Inventory (`[AS-BUILT]`)

1. **Responsive Mobile & Tablet Layout:** `useResponsiveLayout()` detects `isTablet = width >= 768` and `isLargeTablet = width >= 1024`. Phone uses single-column flows; Tablet renders a 2-pane split POS workstation on `Take Order` (dish grid left + pinned `TabletOrderPane` right) and 2-column grids on Timeline, Admin Hub, Menu Management, Order History, and Customer Directory.
2. **Global Persistent Draft Cart (`CartContext`):** Persists uncommitted cart items to `@koji_draft_cart` across tab switches and restarts.
3. **Smart Category & Dietary Menu Ordering:** 4 default categories (`Sushi`, `Wok & Crisp`, `Rice & Noodles`, `Mocktail`) plus dynamic custom categories derived from saved dishes. Adding a Veg item inserts it immediately after the last Veg item in that category; Non-Veg inserts at the end of that category.
4. **3-State Dish Availability (`available` | `sold_out` | `off_menu`):**
   - `available`: Active and orderable.
   - `sold_out`: Paused for the current local shift day; tracked in `koji_sold_out_dates` (local `YYYY-MM-DD`, never UTC) and **automatically reset to `available` the next local calendar day** via `resetStaleSoldOutItems()`.
   - `off_menu`: Paused indefinitely across days; **protected from daily auto-reset**.
   - On `Take Order`, unavailable items sink to the bottom of their category section.
5. **Express Quick Drinks (`QuickDrinksModal`):** Fast single-tap drink sales (`isExpressDrink: true`) excluded from kitchen token numbering and tracked via `getTodayShiftDrinkCounts()` / `getTodayShiftDrinkItemCounts()`.
6. **Live Station Wait-Time Estimator:** Calculates active kitchen backlog and wait windows for Veg Sushi, Non-Veg Sushi, and Kitchen (`calculateAllWaitEstimates`), excluding completed/delivered/served/cancelled and prior-day orders. Supports manual admin offsets (`@koji_sushi_wait_offset`, `@koji_kitchen_wait_offset`).
7. **Joint Customer Autocomplete (`customerAutocomplete.ts`):** Deduplicates returning customers by normalized 10-digit phone number (so multiple customers sharing a name remain distinct). Prefix/word-start matching prevents `"Om"` from matching `"Komal"`, and narrows down on **1 digit** when a name (`>= 2` chars) is already typed.
8. **Token Generation & Midnight Rollover Safeguard:** Sequential `#01`, `#02`, ... per local calendar day (`calculateTodayToken`). `App.tsx` checks `checkAndHandleDailyRollover()` on mount, foreground transition (`AppState`), and every 30 seconds.
9. **Split Payments, Partial Dues & Discounts:** Supports `UPI`, `Cash`, `UPI + Cash`, `Pending`, `Partial`, `Paid`, `Refunded`, flat/percentage discounts, and payment history ledger (`PaymentRecord[]`).
10. **Order Editing, Add-On Batches & Refunds:**
    - Add-on dishes append a new `KotBatch` (`batchIndex: 1, 2, ...`, label `Add-on 1`, etc.) while keeping `order.items` as the combined flat list.
    - Partial/full cancellations with UPI/Cash refund tracking (`RefundModal`, `cancelOrderItemWithRefund`, `cancelFullOrder`, `updateOrderItemsWithRefund`).
11. **Split Station Thermal Printing (`printService.ts`):**
    - Partitions active items into up to 3 station slips: `VEG SUSHI KOT`, `NON-VEG SUSHI KOT`, `WOK & KITCHEN KOT`.
    - **Zero-extra-paper 2-line Multi-Station Footer:** Printed inside existing station KOTs only when `activeStationCount >= 2`.
    - Batch-scoped KOT headers (`INITIAL`, `ADD-ON X`, `FULL REPRINT`), cancelled-item KOTs, full-order cancellation KOTs, and 48-col (80mm) / 32-col (58mm) customer invoices with ESC/POS hardware auto-cut (`GS V 66 0`).
12. **WhatsApp & SMS Notifications (`whatsappService.ts`):**
    - 2-option Timeline WhatsApp modal (`WhatsAppActionModal`): **Send Bill** (`sendWhatsAppBill`) vs. **Order Pickup Message** (`sendOrderReadyNotification` / `sendAddonReadyNotification` / `sendDishReadyNotification`).
    - Direct Android package targeting (`com.whatsapp.w4b` -> `com.whatsapp` -> `wa.me` -> native SMS fallback).
    - Bill uses `/-` currency formatting (prevents Android WhatsApp green currency underlines), transparent `Refund / Cancelled` line, optional `Discount` line, and Google Review URL.
13. **Dish Tally (`DishTallyView.tsx`):** Everyday local-date switcher (`<` / `>` / recorded-dates picker defaulting to Today), compact summary (`Total Dishes Sold`, `Total Orders`), search bar, and clean **2-column table (`Dish` | `QTY`)** sorted descending by quantity.
14. **Order History & Legacy Payment Backfill:** Searchable/filterable full order history with odd-card alignment on tablets, Tap-to-Toggle `Paid` / `Pending` status, reprint KOT/bill, and automatic startup backfill (`runLegacyOrderPaymentBackfill()`).
15. **Customer Directory & Contact Sync:** Deferred aggregation with virtualized `FlatList` (`initialNumToRender={12}`, `maxToRenderPerBatch={10}`, `windowSize={5}`, `removeClippedSubviews`), holiday announcement broadcast tracking (`@koji_holiday_sent_<dateKey>`), and device/Google Contacts sync (`expo-contacts/legacy`) + `.vcf` export.
16. **Report Exports:** Date-range filtering (`today`, `yesterday`, `this_week`, `this_month`, `all`, `custom`) generating formatted **PDF** (`expo-print`) and **CSV** (`expo-file-system/legacy`) via `expo-sharing`.
17. **Live Multi-Device Sync (`supabaseSyncService.ts`):** Offline-first write-through queue (`koji_pending_sync_queue`), idempotent upsert migration (`migrateLocalDataToSupabase()`), two-way ID merge keeping newer `updated_at`, Realtime channel (`koji-live-pos-sync`) listening to `postgres_changes` on all 3 tables, and automatic retry every 20 seconds + on app foreground.
18. **Persistent Light & Dark Theme (`Dim Slate & Soft Sage`):** `ThemeProvider` persists `@koji_theme_mode`, controlled by an icon-only Sun/Moon button in the top-right header of `AdminScreen`. Print output and WhatsApp templates are unaffected.

---

## 4. UI Screens, Navigation & Design System (`[AS-BUILT]`)

### 4.1 Navigation Architecture
`App.tsx` implements a custom 3-tab bottom navigation dock (no React Navigation / Expo Router stack):
1. **Take Order** (`activeTab = 'take_order'`) → `<TakeOrderScreen />`
2. **Timeline** (`activeTab = 'orders_timeline'`) → `<OrderListScreen />` (displays active orders badge `1–99+`)
3. **Admin** (`activeTab = 'admin'`) → `<AdminScreen />` (internally manages 10 `AdminView` states: `'hub'`, `'cloud_sync'`, `'upi_setup'`, `'dish_tally'`, `'menu_manage'`, `'all_orders'`, `'customer_directory'`, `'export'`, `'printer_settings'`, `'notification_settings'`)

### 4.2 Screens Catalog (5 files in `src/screens/`)

| Screen File | Export & Key Props | Primary Purpose |
|---|---|---|
| `src/screens/TakeOrderScreen.tsx` | `TakeOrderScreen({ onOrderSaved, menuRefreshTrigger, ordersRefreshTrigger, isActive })` | Menu browsing, category filter bar, wait-time banner, customer name/phone autocomplete, Quick Drinks button, cart management, checkout/payment modals, tablet 2-pane layout (`TabletOrderPane`). |
| `src/screens/OrderListScreen.tsx` | `OrderListScreen({ refreshTrigger, onNavigateToPOS, onOrdersChanged })` | Live shift timeline cards (`OrderTicketCard`), status toggles, item served stepper, `PrintOrderModal` (KOT batches vs Customer Bill), `WhatsAppActionModal` (Send Bill vs Pickup Message), `EditOrderModal`, `RefundModal`, `PaymentModal`, Delete Shift button. |
| `src/screens/AdminScreen.tsx` | `AdminScreen({ isActive, onMenuChanged, onOrdersRestored })` | Top-right `BrandHeader` icon-only theme toggle (`Sun`/`Moon`, `34×34`, `borderRadius: 8`, `toggleTheme()`). Houses the **Restaurant Operations** summary banner and 9-card Hub + all inline sub-views. |
| `src/screens/CloudSyncScreen.tsx` | `CloudSyncScreen({ supabaseStatus, isSyncingSupabase, supabaseSyncMessage, onSyncAndMigrateSupabase, orderCount, menuItemCount })` | Supabase connection status badge (`Live Connected` / `Offline / Local Only`), last synced timestamp, order/dish/pending counts, and **Sync & Migrate Existing Data** button. |
| `src/screens/DishTallyView.tsx` | `DishTallyView({ orders, selectedDateKey, onChangeSelectedDateKey })` | Local-date switcher bar, compact summary card (`Total Dishes Sold` / `Total Orders`), search input, 2-column `Dish` / `QTY` table, and recorded-dates picker modal. |

### 4.3 Admin Hub Cards — Exact Order, Titles & Subtitles (`src/screens/AdminScreen.tsx`)

| # | Card Title (Verbatim) | Subtitle (Verbatim) | Target `AdminView` |
|---|---|---|---|
| 1 | `Cloud Sync` | `Live multi-device Supabase sync` | `'cloud_sync'` |
| 2 | `UPI & QR Code Setup` | `Manage UPI ID & dynamic QR` | `'upi_setup'` |
| 3 | `Dish Tally` | `Shift item counts & quantities sold` | `'dish_tally'` |
| 4 | `Menu Management` | `View, edit prices, or toggle availability` | `'menu_manage'` |
| 5 | `Order History` | `Full shift history, dates & receipts` | `'all_orders'` |
| 6 | `Customer Directory` | `Sync contact data` | `'customer_directory'` |
| 7 | `Export Report` | `Download order history PDF & CSV` | `'export'` |
| 8 | `Printer Settings` | `Paper width & RawBT setup` | `'printer_settings'` |
| 9 | `Notification Channel` | Dynamic: `WhatsApp Business` / `Standard WhatsApp` / `SMS (Offline Text Messaging)` | `'notification_settings'` |

> **Note:** The former body **Appearance** card/row was removed and replaced by the compact icon-only Sun/Moon theme toggle in the top-right corner of the `AdminScreen` header.

### 4.4 Reusable Components Registry (17 files in `src/components/`)

| Component | Props Interface | Role |
|---|---|---|
| `BrandHeader.tsx` | `BrandHeaderProps` | Shared top header with brand identity and optional right-side action slot (`NEXT TOKEN`, Delete Shift, Theme Toggle). |
| `CategoryBar.tsx` | `CategoryBarProps` | Horizontal category filter chips (`All` + base/custom categories). |
| `CheckoutModal.tsx` | `CheckoutModalProps` | Order type (`Dine-in`/`Parcel`/`Car`), customer details, notes, discount, and Place Order trigger. |
| `CustomerSuggestionsDropdown.tsx` | `CustomerSuggestionsDropdownProps` | Dropdown list of deduplicated returning customers matching name/phone. |
| `DatePickerModal.tsx` | `DatePickerModalProps` | Custom date/range picker for Order History and Report Exports. |
| `EditOrderModal.tsx` | `EditOrderModalProps` | Add new items (creating a new `KotBatch`), edit quantities, or modify order details. |
| `KojiConfirmModal.tsx` | `KojiConfirmModalProps` | Branded confirmation modal (`confirmModalMaxWidth: 420` on tablet). |
| `MenuItemCard.tsx` | `MenuItemCardProps` | Dish card with veg badge, title, price, `- qty +` stepper, `Sold Out` / `OFF MENU` states. Uniform opaque surface with `overflow: 'hidden'` and `elevation: 0` on active/disabled/off-menu states. |
| `OrderTicketCard.tsx` | `OrderTicketCardProps` | Timeline ticket card with token, status, payment badge, item checklist, served progress, Print/WhatsApp/Edit/Pay/Complete actions. |
| `PaymentModal.tsx` | `PaymentModalProps` | UPI QR (`react-native-qrcode-svg` or uploaded QR image), Cash, Split UPI+Cash, discount, and settle bill controls. |
| `PrintOrderModal.tsx` | `PrintOrderModalProps` | 2-step Print modal: **KOT** (selectable `Initial` / `Add-on X` / `Full Order` chips with unprinted indicators) vs. **Customer Bill**. |
| `QuickDrinksModal.tsx` | `QuickDrinksModalProps` | Express beverage checkout modal for fast counter sales. |
| `RefundModal.tsx` | `RefundModalProps` | Item cancellation & partial/full UPI/Cash refund workflow. |
| `TabletOrderPane.tsx` | `TabletOrderPaneProps` | Pinned right-hand live cart & checkout panel shown when `isTablet` (`width >= 768`). |
| `TokenBadge.tsx` | `TokenBadgeProps` | Displays `NEXT TOKEN #XX` or order token badge. |
| `VegBadge.tsx` | `VegBadgeProps` | Standard Indian green-dot (Veg) / red-dot (Non-Veg) square indicator. |
| `WhatsAppActionModal.tsx` | `WhatsAppActionModalProps` | 2-option Timeline WhatsApp sheet: **Send Bill** vs. **Order Pickup Message**. |

### 4.5 Theme Tokens (`src/theme/colors.ts`)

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
| `success` | *(semantic green)* | `#89B591` |
| `danger` | *(semantic red)* | `#D89090` |
| `warning` | `#D97706` | `#CFA16B` |
| `inputBg` | *(light input)* | `#23272F` |
| `chipBg` | *(light chip)* | `#2D333D` |
| `primarySoft` | *(light tint)* | `rgba(141, 187, 160, 0.14)` |
| `successBg` | *(light tint)* | `rgba(137, 181, 145, 0.14)` |
| `dangerBg` | *(light tint)* | `rgba(216, 144, 144, 0.14)` |
| `warningBg` | *(light tint)* | `rgba(207, 161, 107, 0.14)` |
| `overlay` | *(light scrim)* | `rgba(15, 18, 22, 0.65)` |

- **Typography (`src/constants/theme.ts`):** `FONTS` weights `regular (400)`, `medium (500)`, `semibold (600)`, `bold (700)`, `heavy (800)`.
- **Spacing (`src/constants/theme.ts`):** `xs: 4`, `sm: 8`, `md: 12`, `lg: 16`, `xl: 20`, `xxl: 24`, `xxxl: 32`.

---

## 5. Data Models, Types & Database Schema

### 5.1 TypeScript Types Catalog (`src/types/index.ts` — 30 Exported Symbols)
- **Menu & Availability:** `AvailabilityStatus` (`'available' | 'sold_out' | 'off_menu'`), `MenuItem`, `ItemStatus`
- **Cart & Orders:** `CartItem`, `OrderStatus`, `OrderType` (`'Dine-in' | 'Parcel' | 'Car' | 'Take Away'`), `KotBatch`, `Order`, `OrderDiscountInput`, `OrderInput`
- **Payments:** `PaymentMethod`, `PaymentStatus`, `PaymentRecord`, `UpiConfig`
- **Express Drinks:** `ExpressDrinkCounts`, `ExpressDrinkItemSale`, `SaveExpressDrinkSaleOptions`
- **Analytics & CRM:** `DailyMetrics`, `CustomerProfile`, `ItemSalesSummary`, `DateRangeOption`
- **Kitchen Wait Estimates:** `StationWaitEstimate`, `AllWaitEstimates`, `SushiWaitEstimate`, `SushiWaitOptions`, `KitchenWaitEstimate`, `KitchenWaitOptions`
- **Sync Status:** `SupabaseConnectionState`, `SupabaseSyncStatus`, `SupabaseSyncResult`

### 5.2 Entity-Relationship Diagram (Supabase + Local Cache)

```mermaid
erDiagram
  KOJI_ORDERS {
    text id PK
    text token_number
    text customer_name
    text customer_phone
    jsonb items
    numeric total
    text payment_mode
    text status
    timestamptz created_at
    timestamptz updated_at
    jsonb payload "Full Order incl. kotBatches, payments, refunds"
  }

  KOJI_MENU_ITEMS {
    text id PK
    text name
    numeric price
    text category
    boolean is_veg
    text description
    text image_url
    boolean is_available
    text availability_status "available | sold_out | off_menu"
    integer sort_order
    timestamptz updated_at
  }

  KOJI_SETTINGS {
    text id PK "Always 'default'"
    jsonb payload "upiConfig, paperWidth, autoPrintKot, notifyChannel, wait offsets"
    timestamptz updated_at
  }

  ORDER_ITEM_EMBEDDED {
    text id
    text name
    numeric price
    integer quantity
    integer servedQuantity
    text category
    boolean isVeg
    text status "pending | completed | cancelled"
    text notes
  }

  KOT_BATCH_EMBEDDED {
    integer batchIndex "0 = Initial, 1+ = Add-on"
    text label
    jsonb items
    timestamptz createdAt
    boolean isPrinted
  }

  KOJI_ORDERS ||--o{ ORDER_ITEM_EMBEDDED : "contains (items[])"
  KOJI_ORDERS ||--o{ KOT_BATCH_EMBEDDED : "tracks (payload.kotBatches[])"
```

### 5.3 Supabase Tables (`[AS-BUILT]` Schema Mapped in `supabaseSyncService.ts`)

> **External / Needs Verification:** SQL DDL, indexes, foreign keys, RLS policies, Realtime publication settings, and backups live inside the Supabase dashboard and are **not** stored in this repository.

1. **`koji_orders`**: Mapped via `orderToSupabaseRow` / `supabaseRowToOrder`. Columns: `id`, `token_number`, `customer_name`, `customer_phone`, `items`, `total`, `payment_mode`, `status`, `created_at`, `updated_at`, `payload`.
2. **`koji_menu_items`**: Mapped via `menuItemToSupabaseRow` / `supabaseRowToMenuItem`. Columns: `id`, `name`, `price`, `category`, `is_veg`, `description`, `image_url`, `is_available`, `availability_status` (gracefully falls back if missing), `sort_order`, `updated_at`.
3. **`koji_settings`**: Single row (`id: 'default'`). Supports `payload` JSONB (primary), with fallback for `data` JSONB or flat columns (`upi_id`, `merchant_name`, `paper_width`, `autoprint_kot`, `notify_channel`, `sushi_wait_offset`, `kitchen_wait_offset`, `updated_at`).

### 5.4 Seed Menu Summary (`src/data/menu.json`)
Total: **23 seed dishes** across **4 categories**:
- `Sushi`: 8 items (3 Veg, 5 Non-Veg)
- `Wok & Crisp`: 6 items (3 Veg, 3 Non-Veg)
- `Rice & Noodles`: 6 items (3 Veg, 3 Non-Veg)
- `Mocktail`: 3 items (3 Veg, 0 Non-Veg)

### 5.5 Complete `AsyncStorage` Key Registry

| Key | Owner File | Purpose |
|---|---|---|
| `koji_orders_cache` | `storage.ts`, `supabaseSyncService.ts` | Full array of local `Order` records |
| `koji_menu_cache` | `storage.ts`, `supabaseSyncService.ts` | Full array of `MenuItem` records |
| `koji_sold_out_dates` | `supabaseSyncService.ts` | Map `menuItemId -> local YYYY-MM-DD` for daily auto-reset |
| `koji_pending_sync_queue` | `supabaseSyncService.ts` | Offline write-through mutation queue (`PendingSyncTask[]`) |
| `@koji_menu_order_normalized_v1` | `storage.ts` | One-time migration flag for smart Veg ordering |
| `@koji_upi_config` | `storage.ts`, `supabaseSyncService.ts` | `{ upiId, merchantName }` |
| `@koji_payment_qr` | `storage.ts`, `supabaseSyncService.ts` | Static UPI QR image URI (local `file://` URIs excluded from cloud apply) |
| `@koji_last_active_date` | `storage.ts`, `supabaseSyncService.ts` | Last local shift date (`YYYY-MM-DD`) for midnight token rollover |
| `@koji_last_supabase_sync_at` | `supabaseSyncService.ts` | ISO timestamp of last successful cloud sync |
| `@koji_settings_updated_at` | `supabaseSyncService.ts` | ISO timestamp for last-write-wins settings sync |
| `@koji_paper_width` | `printService.ts`, `supabaseSyncService.ts` | `'48'` (80mm) or `'32'` (58mm) |
| `@koji_autoprint_kot` | `printService.ts`, `supabaseSyncService.ts` | `'true'` or `'false'` |
| `@koji_notify_channel` | `whatsappService.ts`, `supabaseSyncService.ts` | `'whatsapp_business' \| 'whatsapp' \| 'sms'` |
| `@koji_contact_sync_account` | `storage.ts`, `supabaseSyncService.ts` | Preferred device Contacts account |
| `@koji_holiday_sent_<dateKey>` | `storage.ts` | List of phone numbers already sent holiday notice |
| `@koji_sushi_wait_offset` | `storage.ts`, `supabaseSyncService.ts` | Manual minutes offset for Sushi wait banner |
| `@koji_kitchen_wait_offset` | `storage.ts`, `supabaseSyncService.ts` | Manual minutes offset for Kitchen wait banner |
| `@koji_draft_cart` | `CartContext.tsx` | Uncommitted active cart items |
| `@koji_theme_mode` | `ThemeContext.tsx` | `'light' \| 'dark'` |

---

## 6. Services, Hooks, Utilities & Function Catalog

### 6.1 `src/services/storage.ts` (Key Exported Functions)
- **Settings & Rollover:** `getUpiConfig()`, `saveUpiConfig(config)`, `getPaymentQrUri()`, `savePaymentQrUri(uri)`, `resetPaymentQrUri()`, `getLastActiveDate()`, `setLastActiveDate(dateStr)`, `checkAndHandleDailyRollover()`
- **Date & Formatting:** `isOrderFromToday(ts)`, `formatTime(iso)`, `formatDate(iso)`, `formatDateYYYYMMDD(date)`, `formatDateClean(input)`, `formatDateTimeDDMMYYYY(input)`, `formatCurrency(amount)`
- **Calculations:** `calculateTodayToken(orders)`, `recalculateOrderTotal(items)`, `getOrderBalanceDue(order)`, `getOrderUpiPaid(order)`, `getOrderCashPaid(order)`, `getOrderAmountPaid(order)`, `isOrderFullyPaid(order)`, `isOrderUnpaid(order)`, `getOrderDueAmount(order)`
- **Menu:** `normalizeSavedMenuOrder(items)`, `getMenuItems()`, `resetMenuToDefault()`, `addMenuItem(dish)`, `updateMenuItem(item)`, `setItemAvailabilityStatus(id, status)`, `toggleItemAvailability(id)`, `resetAllSoldOutItems()`, `deleteMenuItem(id)`
- **Orders:** `runLegacyOrderPaymentBackfill()`, `getOrders()`, `saveOrder(orderData)`, `saveExpressDrinkSale(...)`, `getTodayShiftDrinkCounts()`, `getTodayShiftDrinkItemCounts()`, `updateOrderStatus(...)`, `updateOrderItemStatus(...)`, `incrementItemServedQuantity(...)`, `toggleOrderPaymentStatus(...)`, `updateOrderPayment(...)`, `updateOrderItems(...)`, `cancelOrderItemWithRefund(...)`, `cancelFullOrder(...)`, `updateOrderItemsWithRefund(...)`, `markOrderItemsAsPrinted(...)`, `markKotBatchAsPrinted(...)`, `markOrderItemNotified(...)`, `markOrderNotified(orderId)`, `markSpecificItemsNotified(...)`, `clearTodayOrders()`, `clearAllOrders()`, `getDailyMetrics()`, `getNextToken()`
- **Reports & CRM:** `getCustomerProfiles()`, `filterOrdersForExport(...)`, `getItemsSoldSummary(orders)`, `getItemsSoldToday()`, `generateCsvFromOrders(orders)`, `generatePdfHtmlFromOrders(orders, periodLabel)`, `exportOrdersReportPdf(...)`, `exportOrdersReport(...)`, `extractUniqueCustomers(ordersList)`, `getContactSyncAccount()`, `setContactSyncAccount(...)`, `getAvailableContactContainers(...)`, `importCustomersViaVcf(...)`, `syncCustomerContactsToPhone(...)`, `getHolidaySentPhones(dateKey)`, `markHolidaySentPhone(...)`
- **Wait Estimates:** `isSushiItem`, `isVegItem`, `isVegSushiItem`, `isNonVegSushiItem`, `isKitchenItem`, `calculateStationWaitEstimate(count)`, `isActiveKitchenOrderToday(order)`, `getPendingItemQuantity(item)`, `calculateAllWaitEstimates(...)`, `formatWaitWindow(...)`, `getSushiWaitOffset()`, `setSushiWaitOffset(offset)`, `calculateSushiWaitEstimate(...)`, `getKitchenWaitOffset()`, `setKitchenWaitOffset(offset)`, `calculateKitchenWaitEstimate(...)`

### 6.2 `src/services/orderMerge.ts`
`getLocalDateKey`, `toEpochMs`, `getOrderCreatedMs`, `getOrderFreshnessMs`, `getOrderProgressionScore`, `mergeOrderArrays(local, cloud)`, `parseOrdersJson(raw)`, `isOrderSettledPaid(order)`, `normalizeMenuCategory(cat)`, `isAvailabilityStatus(val)`, `getMenuItemAvailabilityStatus(item)`, `withSyncedAvailability(item, override?)`, `insertMenuItemInCategoryOrder(items, newItem)`, `getOrderKotBatches(order)`

### 6.3 `src/services/supabaseClient.ts` & `src/services/supabaseSyncService.ts`
- `supabaseClient.ts`: `hasSupabaseCredentials`, `supabase`, `isSupabaseConfigured()`, `getSupabaseClient()` (`autoRefreshToken: false`, `persistSession: true`, `detectSessionInUrl: false`, `eventsPerSecond: 10`).
- `supabaseSyncService.ts`: `subscribeToOrdersSync`, `subscribeToMenuSync`, `subscribeToSettingsSync`, `subscribeToSyncStatus`, `getSupabaseSyncStatus()`, `orderToSupabaseRow`, `supabaseRowToOrder`, `menuItemToSupabaseRow`, `supabaseRowToMenuItem`, `recordSoldOutDate`, `clearSoldOutDates`, `resetStaleSoldOutItems()`, `flushPendingSyncQueue()`, `syncOrderToSupabase(order)`, `syncOrderDeletesToSupabase(ids)`, `syncMenuItemsToSupabase(items?)`, `syncMenuItemDeleteToSupabase(id)`, `syncSettingsToSupabase()`, `migrateLocalDataToSupabase()`, `pullAndMergeFromSupabase()`, `startSupabaseRealtimeSync()`.

### 6.4 `src/services/printService.ts` (RawBT ESC/POS Templates)
- **Hardware Commands:** `ESCPOS_AUTO_CUT = '\n\n\n\x1D\x56\x42\x00'`, `ESCPOS_BOLD_ON/OFF`, `ESCPOS_DOUBLE_HEIGHT_ON`, `ESCPOS_DOUBLE_SIZE_ON/OFF`, `ESCPOS_ALIGN_LEFT/CENTER`.
- **Station Partitioning (`getOrderStationKots`):**
  1. `VEG SUSHI KOT` (`category === 'Sushi' && isVeg === true`)
  2. `NON-VEG SUSHI KOT` (`category === 'Sushi' && isVeg === false`)
  3. `WOK & KITCHEN KOT` (`category !== 'Sushi'`)
- **Zero-Extra-Paper 2-Line Multi-Station Footer (`formatMultiStationKotFooterLines`):**
  - Shown only when `activeStationCount >= 2`.
  - Line 1 (Bold): `FULL ORDER: {totalOrderItems} ITEMS ({breakdown.join(', ')})`
  - Line 2 (Bold): `WAIT FOR ALL ITEMS BEFORE PACKING!` (for `Parcel` / `Car`) or `CHECK ALL ITEMS FOR THIS TABLE!` (for `Dine-in`).
- **KOT Batch Headers:** `KOT — #<token> (INITIAL)` | `*** ADD-ON X — #<token> ***` | `KOT — #<token> (FULL REPRINT)`.
- **Customer Receipt (`formatCustomerReceipt`):** Strict 48-col (`ITEM 24 | QTY 5 | RATE 9 | AMOUNT 10`) or 32-col invoice with Kōji address, metadata, subtotal, optional discount & net taxable amount, `GRAND TOTAL Rs.X.00`, payment mode status, footer, and auto-cut.
- **Dispatch (`sendToRawBt`):** Encodes UTF-8 string to Base64 (`encodeUtf8Base64`), tries `rawbt:data:text/plain;base64,...` then `rawbt:base64,...`, and opens Play Store (`ru.a402d.rawbtprinter`) if RawBT is missing.

### 6.5 `src/services/whatsappService.ts` (Exact Verbatim Templates)
- **Review URL Constant:** `export const KOJI_GOOGLE_REVIEW_URL = 'https://maps.app.goo.gl/MZbZ2KpbB22ihAya7';`
- **Pickup Message — Full Order (`sendOrderReadyNotification`):**
  ```text
  Hi <customerName>! 🍣 Your order (Token #<cleanToken>) at Kōji is freshly prepared and ready for pickup at the counter:

  - <qty>x <itemName>

  Best enjoyed fresh—see you at the counter!
  ```
- **Pickup Message — Add-on / Single Dish (`sendAddonReadyNotification` / `sendDishReadyNotification`):**
  ```text
  Hi <customerName>! 🥢 Your added items for (Token #<cleanToken>) are ready for pickup at Kōji:

  - <qty>x <itemName>

  Please collect them from the counter!
  ```
- **Itemized WhatsApp Bill (`sendWhatsAppBill(order)`):** Uses `/-` suffix (no `Rs.` / `₹`) to avoid Android WhatsApp green currency underlines, includes `Refund / Cancelled: -<refundAmount>/-` only when `> 0`, `Discount: -<discount>/-` only when `> 0`, `*Total Paid:*` vs `*Total Payable:*`, `Hi there,` fallback, and `https://wa.me/91<last10>?text=...`:
  ```text
  Hi <customerName>, thanks for ordering from *Kōji*! 🍣

  *Order #<orderNo>* (<DD MMM, h:mm A>)
  • <qty> × <itemName> — <lineTotal>/-

  Subtotal: <subtotal>/-
  Refund / Cancelled: -<refundAmount>/-   [omitted if 0]
  Discount: -<discount>/-                 [omitted if 0]
  *Total Paid: <total>/-*                 [or Total Payable]

  Hope you enjoy your meal!
  Loved it? Leave us a quick Google review:
  https://maps.app.goo.gl/MZbZ2KpbB22ihAya7
  ```

### 6.6 Hooks & Utilities
- `src/hooks/useResponsiveLayout.ts`: `width`, `height`, `isTablet (>= 768)`, `isLargeTablet (>= 1024)`, `isLandscape`, `modalMaxWidth`, `confirmModalMaxWidth`.
- `src/utils/customerAutocomplete.ts`: `normalizePhone`, `formatTenDigitPhone`, `buildCustomerIndex`, `getCustomerSuggestions` (max 5), `getJointCustomerSuggestions` (max 6, 1-digit phone narrowing when name `>= 2` chars).

---

## 7. Functional & Non-Functional Requirements

### 7.1 Functional Requirements

| ID | Requirement | Status |
|---|---|---|
| **FR-01** | Support creating, editing (with `KotBatch` add-ons), completing, and cancelling orders with `Dine-in`, `Parcel`, `Car` types. | `[AS-BUILT]` |
| **FR-02** | Maintain sequential daily tokens (`#01`, `#02`, ...) resetting automatically at local midnight rollover. | `[AS-BUILT]` |
| **FR-03** | Support 3-state dish availability (`available`, `sold_out`, `off_menu`) with automatic next-day reset of `sold_out` only. | `[AS-BUILT]` |
| **FR-04** | Split KOT thermal printing across 3 stations with batch headers, multi-station footer (`>= 2` stations), and hardware auto-cut. | `[AS-BUILT]` |
| **FR-05** | Support `UPI` (dynamic QR), `Cash`, `UPI + Cash` split payments, partial dues, discounts, and UPI/Cash refunds. | `[AS-BUILT]` |
| **FR-06** | Send WhatsApp Business / WhatsApp / SMS pickup alerts and itemized bills (`/-` format + review link). | `[AS-BUILT]` |
| **FR-07** | Persist all orders/menu/settings offline in `AsyncStorage` and sync live via Supabase Realtime with retry queue. | `[AS-BUILT]` |
| **FR-08** | Provide Dish Tally (2-column `Dish`/`QTY`), Order History, Customer Directory, and PDF/CSV exports. | `[AS-BUILT]` |
| **FR-09** | Provide persistent Light/Dark mode (`Dim Slate & Soft Sage`) via top-right Admin header icon button. | `[AS-BUILT]` |
| **FR-10** | Multi-tenant onboarding, Supabase Auth, RBAC (`owner`/`manager`/`cashier`/`kitchen`), and strict tenant RLS isolation. | `[TARGET]` |
| **FR-11** | GST-compliant tax engine (CGST/SGST/IGST, HSN/SAC, sequential financial-year invoice series). | `[TARGET]` |
| **FR-12** | Table/floor management, KOT KDS screen, inventory/recipe BOM deduction, and aggregator webhooks (Zomato/Swiggy). | `[TARGET]` |

### 7.2 Non-Functional Requirements

| Category | Requirement | Status / Target |
|---|---|---|
| **Offline Resilience** | Orders must save in `< 100 ms` locally with zero network dependency; failed cloud writes remain queued until sync succeeds. | `[AS-BUILT]` |
| **Timezone Accuracy** | Shift rollovers, Dish Tally dates, and `sold_out` resets must use local device `YYYY-MM-DD`, never UTC. | `[AS-BUILT]` |
| **UI Performance** | Customer Directory must open instantaneously using deferred aggregation + virtualized `FlatList`. | `[AS-BUILT]` |
| **Multi-Device Consistency** | Concurrent edits merge by `id` keeping newer `updated_at`; Realtime echoes never revert settled paid/completed orders. | `[AS-BUILT]` |
| **Security & Isolation** | Zero hardcoded secrets in client bundle; strict Postgres RLS scoped by `tenant_id` / `outlet_id`; PIN/SSO login for staff. | `[TARGET]` *(currently open anon key without auth — External / Needs Verification)* |
| **Availability / SLA** | 99.9% cloud API uptime, automated daily DB backups, and PITR on Supabase Pro tier. | `[TARGET]` |
| **Accessibility / Ergonomics** | High-contrast Dim Slate & Soft Sage palette for evening shifts; minimum 44px touch targets on primary actions. | `[AS-BUILT]` |

---

## 8. SaaS Product Gap Analysis: Converting Kōji into a Petpooja-Style POS (`[TARGET]`)

| Capability Area | Current `[AS-BUILT]` | Target Petpooja-Style SaaS `[TARGET]` | Priority |
|---|---|---|---|
| **Authentication & RBAC** | None — devices share one Supabase anon key. | Supabase Auth (Email/OTP/PIN), roles (`super_admin`, `owner`, `manager`, `cashier`, `kitchen`), shift login audit trail. | **P0** |
| **Multi-Tenancy & RLS** | Hardcoded Kōji branding, single `id: 'default'` settings row, flat tables. | `tenants`, `outlets`, `tenant_members` tables; `tenant_id` + `outlet_id` columns on every table; strict RLS policies. | **P0** |
| **Database Versioning** | Schema lives only in Supabase dashboard (`External / Needs Verification`). | Checked-in `supabase/migrations/*.sql`, seed scripts, and automated CI schema validation. | **P0** |
| **White-Label Branding** | Hardcoded `"Koji - Asian Crafted Fusion"`, address, and review URL in `printService.ts` / `whatsappService.ts`. | Dynamic tenant config (logo, brand name, receipt address, GSTIN, FSSAI, review URL, theme accent). | **P1** |
| **Taxation & GST Invoicing** | Subtotal − Discount = Total; no GST breakdown. | Configurable CGST/SGST slabs, inclusive/exclusive pricing, HSN codes, FY invoice sequence (`KJ/26-27/0001`). | **P1** |
| **Floor / Table Management** | Only `Dine-in` / `Parcel` / `Car` flags. | Sections (Indoor/Outdoor/Roof), table grid, occupied timers, table merge/transfer, split bills. | **P1** |
| **Cash Drawer & Day-Close** | Daily KPI totals only. | Opening float, cash-in/out petty cash log, expected vs. actual cash variance, Z-Report PDF. | **P1** |
| **Inventory & Recipes** | Manual 3-state availability only. | Raw ingredients, recipes/BOM, auto-deduction per order, low-stock alerts, wastage & supplier POs. | **P2** |
| **KDS & Multi-Printer Routing** | Single RawBT Android intent broadcasting all 3 station slips sequentially. | Direct TCP/IP / LAN / Bluetooth ESC/POS per station + dedicated KDS tablet app with live prep timers. | **P2** |
| **Online Aggregators** | None. | Zomato / Swiggy webhook adapter, unified menu push, auto-accept/KOT, commission reporting. | **P2** |
| **Web Back-Office & Billing** | Mobile/tablet Admin tab only. | Web SaaS dashboard for owners + subscription/licensing billing (Razorpay/Stripe) & onboarding wizard. | **P3** |

---

## 9. Testing, Build, Release & Deployment (SDLC Phases 5–7)

### 9.1 Managed Expo Build Configuration (`eas.json` & `app.json`)
- **App Identity:** Name `Kōji`, slug `koji`, version `1.3.1`, Android package `com.niishhh.kojipos`, `versionCode: 18`, EAS `projectId: "ff6b13df-ff61-4632-b7e3-2401f741b12d"`.
- **Managed Workflow:** No local `android/` or `ios/` folders exist. Expo's default Gradle version for SDK `58.x` is used during EAS cloud prebuild (no `plugins/withGradleVersion.js` is currently present).
- **EAS Profiles (`eas.json`, CLI `>= 27.5.0`, `appVersionSource: "remote"`):**
  - `development`: `developmentClient: true`, `distribution: "internal"`
  - `preview`: `distribution: "internal"` (APK for sideloading/QA)
  - `production`: `autoIncrement: true` (Play Store AAB / release build)
- **ASCII-Safe APK Renaming:** Because the display name contains a macron (`Kōji`), rename downloaded APKs to ASCII-safe filenames (e.g., `Koji-POS-v1.3.1-b18.apk`) before distributing via WhatsApp, Drive, or Android sideloading to avoid file-manager/installer issues.

### 9.2 Verification Commands
```bash
npx tsc --noEmit     # TypeScript strict typecheck
npx expo lint        # ESLint check
npx expo-doctor      # SDK / config / dependency health
eas build --platform android --profile preview
```

### 9.3 Manual QA Regression Checklist
- [ ] **Order Flow:** Create `Dine-in`, `Parcel`, and `Car` orders; verify `#01` token rollover on new local day.
- [ ] **Tablet Split Layout:** Verify `>= 768px` shows 2-column grid + pinned `TabletOrderPane` and centered modals (`maxWidth: 560`).
- [ ] **Add-On Batching:** Add items to an existing order -> confirm new `Add-on 1` batch in `PrintOrderModal` highlights unprinted state.
- [ ] **Station Printing:** Verify `VEG SUSHI KOT`, `NON-VEG SUSHI KOT`, `WOK & KITCHEN KOT`, auto-cut, and bold 2-line multi-station footer only when `activeStationCount >= 2` (both 48-col and 32-col).
- [ ] **Payments & Refunds:** Test `UPI` QR, `Cash`, `UPI + Cash`, discount, partial item cancellation, and refund receipt math.
- [ ] **WhatsApp Actions:** Verify `Send Bill` uses `/-` (no green underlines), shows `Refund / Cancelled` when `> 0`, omits `0` lines, and includes review URL. Verify Pickup Message works independently.
- [ ] **Availability:** Mark one dish `sold_out` and one `off_menu`; simulate next local day -> confirm only `sold_out` resets to `available`.
- [ ] **Offline & Realtime:** Toggle airplane mode, punch an order, reconnect -> confirm `koji_pending_sync_queue` flushes and second device receives order live without reverting paid status.
- [ ] **Exports & Tally:** Export PDF & CSV for Today/Custom range; verify Dish Tally shows exact 2-column `Dish | QTY` for local dates.
- [ ] **Theme:** Toggle Sun/Moon icon in Admin header -> verify Dim Slate & Soft Sage persists across app restarts and `MenuItemCard` active state has uniform opaque fill.

---

## 10. Risks, Technical Debt & Next Sprint Plan

### 10.1 Key Risks & Technical Debt

| Severity | Item | Impact & Mitigation |
|---|---|---|
| **Critical** | **No Auth / RLS on Supabase (`External / Needs Verification`)** | Client uses `EXPO_PUBLIC_SUPABASE_ANON_KEY` directly; anyone with the key could read/modify tables unless RLS/keys are locked down. Migrate to Supabase Auth + strict RLS before any multi-tenant rollout. |
| **High** | **`old-keystore.jks` at Repository Root** | Committing/leaving signing keystores in the repo risks credential exposure. Remove from git history, rotate if exposed, and rely exclusively on EAS managed credentials. |
| **High** | **Monolithic `AdminScreen.tsx` (5,426 lines) & `storage.ts` (3,916 lines)** | Increases merge conflicts and re-render risk. Split sub-views (`MenuManageView`, `OrderHistoryView`, `CustomerDirectoryView`, `SettingsViews`) and split `storage.ts` into domain repositories. |
| **Medium** | **No Automated Tests (Unit / E2E)** | Financial math (discounts, split payments, refunds, merge order) lacks automated Jest tests. |
| **Medium** | **Legacy `expo-contacts/legacy` & `expo-file-system/legacy` Imports** | Will eventually be removed in future Expo SDK upgrades; migrate to modern Expo 58 APIs. |
| **Medium** | **No Checked-In Supabase SQL Migrations** | Schema drift risk between environments (note fallback code for `availability_status` and `koji_settings` columns). |
| **Low** | **Hardcoded Store Metadata** | `"Koji - Asian Crafted Fusion"` address, phone rules (`91`), and `KOJI_GOOGLE_REVIEW_URL` must become tenant-driven settings for SaaS. |

### 10.2 Phased 4-Sprint Plan

| Sprint | Goal | Key Deliverables |
|---|---|---|
| **Sprint 1: Hygiene, Modularity & Tests** | De-risk current `[AS-BUILT]` codebase | Remove `old-keystore.jks` from repo; check in `supabase/migrations/001_initial_schema.sql`; add Jest unit tests for `orderMerge.ts`, `recalculateOrderTotal`, `printService.ts` formatting, and `whatsappService.ts` bill builder; extract sub-views from `AdminScreen.tsx`. |
| **Sprint 2: Auth & Multi-Tenant Foundation** | Unlock safe SaaS data isolation | Add `tenants`, `outlets`, `tenant_members` tables; add `tenant_id` / `outlet_id` columns + strict RLS; implement Supabase Auth login + staff PIN switcher; replace hardcoded brand/receipt/review URL strings with dynamic tenant config. |
| **Sprint 3: Core Restaurant SaaS Parity** | Commercial readiness | GST tax slabs & FY invoice series; Cash Drawer opening/closing & Z-Report; Table/Floor plan view; role-based permission checks for voids/refunds/discounts. |
| **Sprint 4: Scale, KDS & Commercialization** | Petpooja-style expansion | Direct LAN/Bluetooth station printing; dedicated KDS mode; web back-office dashboard; subscription billing & tenant onboarding wizard; Zomato/Swiggy webhook integration phase 1. |

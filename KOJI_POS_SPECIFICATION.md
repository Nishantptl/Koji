# Kōji POS — Master System Specification & Architecture Manual

> **System:** Kōji POS  
> **Repository:** `E:\Projects\Koji`  
> **Package:** `com.niishhh.kojipos` (v1.0.0 • Android `versionCode: 6`)  
> **Target Devices:** Android POS Terminals, Tablets (`>= 768px` Landscape & Portrait) & Mobile Handhelds (`< 768px`)  
> **Printing Harness:** Posiflow KP307-UEWB (ESC/POS 80mm/58mm via RawBT)  
> **Updated:** 2026-12-02  

---

## Table of Contents
1. [Executive Overview & Tech Stack](#1-executive-overview--tech-stack)
2. [Application Shell & Navigation](#2-application-shell--navigation)
   - [2.1 Root Structure (`App.tsx`)](#21-root-structure-apptsx)
   - [2.2 Responsive Tablet & Mobile Breakpoint Hook (`src/hooks/useResponsiveLayout.ts`)](#22-responsive-tablet--mobile-breakpoint-hook-srchooksuseresponsivelayoutts)
   - [2.3 Bottom Navigation Dock (3 Tabs)](#23-bottom-navigation-dock-3-tabs)
3. [Screens & Exact UI Layouts](#3-screens--exact-ui-layouts)
   - [3.1 Take Order Screen](#31-take-order-screen-srcscreenstakeorderscreentsx)
   - [3.2 Orders Timeline Screen](#32-orders-timeline-screen-srcscreensorderlistscreentsx)
   - [3.3 Admin & Management Screen](#33-admin--management-screen-srcscreensadminscreentsx)
4. [Modals, Bottom Sheets & Dialogs Registry](#4-modals-bottom-sheets--dialogs-registry)
5. [Core Business Logic & Mathematical Formulas](#5-core-business-logic--mathematical-formulas)
   - [5.1 Live Station Queue Wait Estimator](#51-live-station-queue-wait-estimator)
   - [5.2 Multi-Tender Payment, Auto-Balancing Split & Post-Order Discount Engine](#52-multi-tender-payment-auto-balancing-split--post-order-discount-engine)
   - [5.3 Add-On Batch Isolation Logic](#53-add-on-batch-isolation-logic)
   - [5.4 Refund & Cancellation Accounting](#54-refund--cancellation-accounting)
   - [5.5 Automatic Ticket Completion Gatekeeper](#55-automatic-ticket-completion-gatekeeper)
6. [Hardware Thermal Printing & Messaging Specifications](#6-hardware-thermal-printing--messaging-specifications)
   - [6.1 RawBT Integration & ESC/POS Command Map](#61-rawbt-integration--escpos-command-map)
   - [6.2 Split Station Kitchen Order Ticket (KOT)](#62-split-station-kitchen-order-ticket-kot)
   - [6.3 Customer Bill / Tax Invoice](#63-customer-bill--tax-invoice)
   - [6.4 Customer Notification Pipeline (WhatsApp & SMS)](#64-customer-notification-pipeline-whatsapp--sms)
7. [Data Models & Storage Key Registry](#7-data-models--storage-key-registry)
   - [7.1 AsyncStorage Key Registry](#71-asyncstorage-key-registry)
   - [7.2 Complete TypeScript Type Definitions](#72-complete-typescript-type-definitions-srctypesindexts)
   - [7.3 Native Permissions & Configuration (`app.json`)](#73-native-permissions--configuration-appjson)

---

## 1. Executive Overview & Tech Stack

Kōji POS is a unified mobile-and-tablet Point of Sale application engineered specifically for cloud-kitchen and dine-in Pan-Asian restaurants. A single APK adapts seamlessly across handheld Android phones (`< 768px`) and Android counter-stand tablets (`>= 768px` in landscape or portrait via `"orientation": "default"` in `app.json`), handling high-velocity ordering, live split-station kitchen dispatching, multi-tender payments with post-order discounting, automated wait estimations, device contact synchronization, and hardware-level ESC/POS thermal printing.

### Tech Stack
* **Framework:** React Native 0.88.1 / React 19.3.0 / Expo SDK 58 (`~58.0.26`, Continuous Native Generation).
* **Language:** TypeScript 6.0 (`~6.0.3`, Strict Mode).
* **State Management:** React Context API (`CartProvider`) with persistent AsyncStorage cache.
* **Responsive Layout:** Custom `useResponsiveLayout()` hook powered by `useWindowDimensions()`.
* **Vector Icons:** `lucide-react-native` (`^1.69.0`).
* **Haptics:** `expo-haptics` on all tactile actions.
* **Display Awake:** `expo-keep-awake` (terminal never dims during active service).
* **QR Codes:** `react-native-qrcode-svg` (live NPCI UPI QR generation).
* **Contacts Sync:** `expo-contacts` (direct write to Android Google Contact accounts + `.vcf` export/import).
* **Printing Driver:** ESC/POS binary string streaming via Android RawBT intent dispatch.
* **Export Engines:** `expo-file-system`, `expo-sharing`, and `expo-print` for Landscape A4 PDF reports and Excel-compatible CSV exports.

---

## 2. Application Shell & Navigation

### 2.1 Root Structure (`App.tsx`)
* **SafeAreaProvider & SafeAreaView:** Handles Android notches and status bar padding (`edges={['top', 'left', 'right']}`).
* **StatusBar:** Configured to `dark` theme matching the warm ivory canvas (`COLORS.ivory` / `#FBF9F5`).
* **Active Order Metric Sync:** Listens to `ordersRefreshTrigger` and queries `getDailyMetrics()` to keep the tab badge synchronized with uncompleted orders.
* **Midnight Rollover Safeguard:**
  * Checks date on: (1) cold app launch, (2) `AppState` foreground transition (`active`), and (3) a recurring 30-second interval (`setInterval`).
  * Compares current date against `@koji_last_active_date`.
  * When a midnight rollover occurs:
    1. Archives all existing orders to history.
    2. Resets the sequential token sequence back to `#01`.
    3. Re-triggers UI refresh across all tabs.

### 2.2 Responsive Tablet & Mobile Breakpoint Hook (`src/hooks/useResponsiveLayout.ts`)
Centralized layout hook driven by `useWindowDimensions()` so screens and modals adapt dynamically to window width and orientation changes (`"orientation": "default"` in `app.json`):

| Property | Derivation | Purpose |
|---|---|---|
| `width`, `height` | `useWindowDimensions()` | Live viewport dimensions across portrait & landscape rotations. |
| `isTablet` | `width >= 768` | Activates tablet 2-pane split POS, 2-column grids, and centered tablet dialogs. |
| `isLargeTablet` | `width >= 1024` | Wide-screen tablet breakpoint flag. |
| `isLandscape` | `width > height` | Current orientation indicator. |
| `modalMaxWidth` | `isTablet ? 560 : '100%'` | Constrains bottom-sheet modals (`CheckoutModal`, `QuickDrinksModal`, `EditOrderModal`) into centered `560px` dialogs on tablet (`borderRadius: 20`). |
| `confirmModalMaxWidth` | `isTablet ? 420 : '90%'` | Constrains compact confirmation alerts on tablet. |

### 2.3 Bottom Navigation Dock (3 Tabs)
Fixed bottom bar rendered inside an edge-safe wrapper (`edges={['bottom']}`):
1. **Take Order (`take_order`):** Uses icon `<UtensilsCrossed size={18} />`. Fast POS cart and menu catalog.
2. **Timeline (`orders_timeline`):** Uses icon `<ClipboardList size={18} />`. Live kitchen ticket lifecycle. Features an apricot notification badge with the current active order count (e.g., `4`).
3. **Admin (`admin`):** Uses icon `<Settings size={18} />`. System management hub.

---

## 3. Screens & Exact UI Layouts

### 3.1 Take Order Screen (`src/screens/TakeOrderScreen.tsx`)

#### A. Mobile Handheld Layout (`isTablet === false`, `width < 768px`)
Single-column menu list with floating bottom cart bar and `CheckoutModal`:

```
+-------------------------------------------------------------------------+
| [Crest Logo] KŌJI - Asian Crafted Fusion        NEXT TOKEN [#07] (Ctr)  |
+-------------------------------------------------------------------------+
| [2x2 Station Queue & Express Sale Grid]                                 |
| +-----------------------------------+ +-------------------------------+ |
| | (Veg Dot) Veg         10m         | | (Non-Veg Dot) Non-Veg   15m   | |
| | 3 in queue • +1 cart              | | 4 in queue                    | |
| +-----------------------------------+ +-------------------------------+ |
| | (Zap) Kitchen         5m          | | (Cup) Quick Drinks        [8] | |
| | 1 in queue                        | | Water & Diet Coke Express     | |
| +-----------------------------------+ +-------------------------------+ |
+-------------------------------------------------------------------------+
| [Search Dishes Bar (Full Width - 100%)]                                 |
+-------------------------------------------------------------------------+
| [Menu Item Cards List (Single-Column FlatList)]                         |
| +---------------------------------------------------------------------+ |
| | [56x56 Img] (Veg Dot) Spicy Avocado Roll                            | |
| |             ₹420                                  [- 2 +] / [+ ADD] | |
| +---------------------------------------------------------------------+ |
+-------------------------------------------------------------------------+
| [Floating Bottom Bar (Rendered when cart items > 0)]                    |
|  [Bag] 3 items   ₹840            [Reset Cart]   [ Review & Save -> ]    |
+-------------------------------------------------------------------------+
```

#### B. Tablet 2-Pane Split POS Workstation (`isTablet === true`, `width >= 768px`)
Side-by-side split layout (`flexDirection: 'row'`, `gap: 12`, `paddingHorizontal: 12`) with a live 2-column dish grid on the left and a permanently pinned **Current Order** checkout workstation (`TabletOrderPane.tsx`) on the right (replacing the mobile floating bottom bar and `CheckoutModal`):

```
+-----------------------------------------------+-------------------------------+
| LEFT PANE (flex: 0.62)                        | RIGHT PANE (flex: 0.38)       |
| [Crest Logo] KŌJI         NEXT TOKEN [#07]    | Current Order  [#07]  [Reset] |
| +-------------------+ +---------------------+ | ----------------------------- |
| | (Veg) Veg    10m  | | (NV) Non-Veg   15m  | | DISHES (3)               ₹840 |
| | (Zap) Kitchen 5m  | | (Cup) Quick Drinks  | | * Avocado Roll   [- 2 +] ₹520 |
| +-------------------+ +---------------------+ | * Crispy Tofu    [- 1 +] ₹320 |
| [Search Dishes Bar (100% of Left Pane)]       | ----------------------------- |
| +---------------------+ +-------------------+ | Subtotal                 ₹840 |
| | [Img] (V) Cheese    | | [Img] (NV) Burnt  | | Discount (%)          [ 0 % ] |
| | Corn Cheddar Maki   | | Garlic Rice (Chk) | | Total Payable            ₹840 |
| | ₹320      [+ ADD]   | | ₹340     [- 1 +]  | | ----------------------------- |
| +---------------------+ +-------------------+ | CUSTOMER DETAILS (* Required) |
| | (2-Column FlatList: numColumns={2})       | | [Customer Name *] (Auto-sugg) |
| +---------------------+ +-------------------+ | [10-Digit Mobile Number *]    |
|                                               | [Special Instructions + Chips]|
|                                               | ORDER TYPE: Dine-in|Parcel|Car|
|                                               | PAYMENT:    UPI | Cash | Split|
|                                               | [Auto-Print KOT Toggle]       |
|                                               | [ Confirm & Save Order -> ]   |
+-----------------------------------------------+-------------------------------+
```

#### Detailed Layout Components:
1. **Brand Header:**
   - Left: Circular logo badge (`36×36`, border `COLORS.organic`), brand title `"KŌJI"`, subtitle `"Asian Crafted Fusion"`.
   - Right: Center-aligned vertical stack containing `"NEXT TOKEN"` label (`fontSize: 9`, heavy) directly above the peach apricot `#XX` `TokenBadge` pill (`alignItems: 'center'`).
2. **2×2 Station Wait & Express Grid:**
   - **Row 1 - Left (`Veg`):** Green `VegBadge`, station title `"Veg"`, wait time (`0m`, `5m`, `10m`, etc.), subtitle (`X in queue` + `• +Y cart`). Color-coded urgency (low: `#F0FDF4` / `#86EFAC`; medium: `#FFFBEB` / `#FDE68A`; high: `#FEF2F2` / `#FECACA`).
   - **Row 1 - Right (`Non-Veg`):** Red `VegBadge`, station title `"Non-Veg"`, wait time, subtitle (`X in queue` + `• +Y cart`).
   - **Row 2 - Left (`Kitchen`):** Amber `Zap` icon, station title `"Kitchen"`, wait time, subtitle (`X in queue` + `• +Y cart`).
   - **Row 2 - Right (`Quick Drinks`):** Green `CupSoda` icon, title `"Quick Drinks"`, live shift sold badge (`shiftDrinksCount`), subtitle (`"{count} drinks sold today"` or `"Water & Diet Coke Express"`). Tapping opens `QuickDrinksModal`.
3. **Search Bar:**
   - Full 100% width container without side clutter. Instant search with clear button.
4. **Menu Item Cards (`MenuItemCard.tsx`):**
   - Phone: Single-column list, `paddingVertical: 10`, `paddingHorizontal: 12`, `marginBottom: 8`, dish title `numberOfLines={1}` (`fontSize: 15`, `lineHeight: 19`).
   - Tablet: 2-column `FlatList` (`key="tablet-menu-grid"`, `numColumns={2}`, `columnWrapperStyle={{ gap: 10 }}`, `flex: 1`, `marginHorizontal: 0`), tighter horizontal padding (`paddingHorizontal: 10`), and **2-line dish title wrapping** (`numberOfLines={2}`, `fontSize: 13.5`, `lineHeight: 17`) so long names and `(Veg)` / `(Chicken)` suffixes remain fully readable.
   - Left thumbnail (`56×56`, `borderRadius: 10`), fallback `<Utensils size={18} />`, dark `"SOLD OUT"` overlay if `isAvailable === false`.
   - Bottom line: Price (`₹400`) on left, `+ ADD` or `[- 1 +]` counter stepper pill on right.
5. **Checkout Controls (Mobile Floating Bar vs. Tablet Right Pane):**
   - **Phone (`< 768px`):** Persistent floating bottom bar when `totalQuantity > 0`, opening `CheckoutModal.tsx`.
   - **Tablet (`>= 768px`):** Permanent `TabletOrderPane.tsx` on the right (`flex: 0.38`) displaying `Current Order` + `TokenBadge`, empty cart placeholder when empty, inline `[- qty +]` dish steppers, subtotal + numeric `%` discount box, customer name (with directory suggestions) + 10-digit phone validator, multiline notes + quick note chips (`Extra Spicy`, `Mild / Less Spicy`, `No Cucumber`, `No Onion/Garlic`, `Less Ice`, `Pack Separately`, `Extra Sauce`), `OrderType` pills, `UPI` (with live QR) / `Cash` / `Split` (auto-balancing) selector, Auto-Print KOT preference toggle, and instant order confirmation.

---

### 3.2 Orders Timeline Screen (`src/screens/OrderListScreen.tsx`)

```
+-------------------------------------------------------------------------+
| [Header] Shift: ₹18,450 (Cash: ₹7,200 | UPI: ₹11,250) • Active: 4       |
+-------------------------------------------------------------------------+
| [Search Bar]  [Filter: Active (4) | All (32) | Unpaid (1)]              |
+-------------------------------------------------------------------------+
| [Order Ticket Card (1-Col on Phone | 2-Col Grid on Tablet)]             |
| +-----------------------------------+ +-------------------------------+ |
| | [#04] [Dine-in]  [Print]  ₹820    | | [#05] [Parcel] [Print]  ₹540  | |
| |       08:42 PM            (Paid)  | |       08:48 PM     (Payment)  | |
| | Customer: Aniket (+91 9876543210) | | Customer: Riya (+91 98...)    | |
| | ...                               | | ...                           | |
| +-----------------------------------+ +-------------------------------+ |
+-------------------------------------------------------------------------+
```

#### Detailed Layout & Responsive Behavior:
1. **Tablet Container & Grid (`isTablet === true`):**
   - Top Shift Metrics Accordion, Timeline Filter Tabs, Search Bar, and list container are centered with `tabletConstrainedContainer` (`maxWidth: 960`, `width: '100%'`, `alignSelf: 'center'`).
   - Orders `FlatList` switches via `key={isTablet ? 'tablet-orders' : 'phone-orders'}` to `numColumns={2}` with `columnWrapperStyle={{ gap: 12, alignItems: 'flex-start' }}` and per-card `flex: 1, maxWidth: '49%', marginBottom: 12` so lone odd cards stay left-aligned at half width.
2. **Shift Metrics Accordion:**
   - Displays real-time Shift Sales total, Cash vs. UPI revenue breakdown, active order count, and completed count. Collapsible.
3. **Timeline Filters & Search:**
   - Tabs: `Active` (uncompleted orders), `All` (all shift orders), `Unpaid` (orders with balance due > 0).
   - Search: Searches token, customer name, customer phone, or dish name.
4. **Order Ticket Cards (`OrderTicketCard.tsx`):**
   - **Header Row:** Token Badge (`#04`), Order Type pill (`Dine-in`, `Parcel`, `Car`, `Quick Drink`), time (`08:42 PM`), **Print** button, and Total Amount + Payment badge (`UPI`, `Cash`, `Split`, `₹X Due`, `Payment`, or `Refunded`).
   - **Customer Row:** Displays customer name, phone, dialer link, and whole-order `Notify Ready` / `Notified` pill.
   - **Dish Preparation Checklist:** `VegBadge`, dish name, `servedCount/qty Done` button (`onIncrementServed`), red `Cancel` pill (`Capped to unserved units`), and per-dish WhatsApp notify icon.
   - **Add-On Separation:** Dishes added via `EditOrderModal` are tagged `isAddon: true` and rendered under a centered **Add-on Items** divider with independent served counters.
   - **Card Action Bar:** Equal-width `Edit Order`, `Payment` / `₹X Due` / `Paid`, and `Mark Done`.
   - **Stacked Modal Overlap Prevention:** When confirming a dish cancellation in `KojiConfirmModal`, `OrderListScreen` unmounts `KojiConfirmModal` (`setConfirmModal(null)`) and delays opening `RefundModal` by `150ms` (`setTimeout(..., 150)`) so the two modals never overlap simultaneously.

---

### 3.3 Admin & Management Screen (`src/screens/AdminScreen.tsx`)

Structured with a central Hub Navigation Dashboard (`'hub'`) routing to 8 specialized views. On tablets (`isTablet === true`), all Admin views constrain outer width to `maxWidth: 960` (`tabletConstrainedContainer`) and switch list sections to 2-column grids:

```
+-------------------------------------------------------------------------+
| KŌJI ADMIN HUB (2-Column Tablet Grid: width 48.8% | 1-Col on Phone)     |
| [Restaurant Operations Banner: X active menu dishes • Y total orders]   |
|                                                                         |
| [UPI & QR Code Setup]             [Dish Tally]                          |
| [Menu Management]                 [Customer Directory]                  |
| [Export Report]                   [Order History]                       |
| [Printer Settings]                [Notification Channel]                |
+-------------------------------------------------------------------------+
```

1. **UPI & QR Code Setup (`upi_setup`):**
   - Configures Merchant VPA (`upiId`, e.g., `koji@okaxis`) and Merchant Name (`Kōji`). Generates live preview QR code to verify scannability in banking apps.
2. **Dish Tally (`dish_tally`):**
   - Live tally of all items ordered and prepared during today's shift, ranked descending by quantity sold, with search bar.
   - **Phone (`< 768px`):** 3-column table (`Sr. No.`, `Dish Name`, `Count`).
   - **Tablet (`>= 768px`):** 2-column card grid (`dishTallyGridTablet`, each card `width: '48.8%'`).
3. **Menu Management (`menu_manage`):**
   - **Dynamic Category Derivation (`dynamicCategories`):** Computed via `useMemo` from live `menuItems`: preserves `STANDARD_CATEGORIES` (`['Sushi', 'Wok & Crisp', 'Rice & Noodles', 'Mocktail']`) first, then automatically appends any unique custom categories present in `menuItems` (e.g., `'Sandwich'`, `'Quick Drinks'`) in both:
     - **Menu Management Filter Pills:** `['All', ...dynamicCategories]`
     - **Add / Edit Dish Modal Category Chips:** `[...dynamicCategories]` alongside the `+ Custom` chip.
   - **Layout:**
     - **Phone (`< 768px`):** Single-column card list (`numberOfLines={1}`).
     - **Tablet (`>= 768px`):** 2-column wrap grid (`tabletDishGrid`, `gap: 12`, per card `flex: 1, minWidth: '48%', maxWidth: '49.2%'` so an odd final card remains aligned in the left column) with 2-line dish names (`numberOfLines={2}`).
   - **End-of-Category Dish Insertion (`addMenuItem`):** Adding a new dish locates the last item in `menuItems` matching the target category (case-insensitive) and inserts the new dish immediately after it (`lastIndex + 1`), or appends to the end for a brand-new category—never prepending to the top of the list.
   - **Add / Edit Dish Modal:** Centered on tablet (`tabletDishModalCard`: `maxWidth: 580`, `width: '92%'`, `borderRadius: 20`). Inputs: Dish Name (`*`), Price in `₹` (`*`), Veg / Non-Veg toggle (`*`), dynamic Category chips + `+ Custom` text input (`*`), optional **Description** (multiline `numberOfLines={2}`), optional **Image URL**, and Availability toggle (`In Stock` / `Sold Out`).
   - **Toggle Availability & Reset Menu:** One-tap `In Stock` / `Sold Out` toggle per card; `Reset` restores factory seed (`defaultMenuSeed` in `menu.json`).
4. **Customer Directory & Phone Sync (`customer_directory`):**
   - Deduplicated customer directory compiled from active shift & saved orders.
   - **Phone (`< 768px`):** Single-column list (`phoneCustomerList`).
   - **Tablet (`>= 768px`):** 2-column wrap grid (`tabletCustomerGrid`, `gap: 12`, per card `flex: 1, minWidth: '48%', maxWidth: '49.2%'`).
   - **Android Contact Sync & VCF Export/Import:** Syncs profiles to native Google Contacts via `expo-contacts` with account container picker (`CONTACT_SYNC_ACCOUNT_KEY`), plus `.vcf` export/import and holiday greeting WhatsApp tracker (`HOLIDAY_SENT_STORAGE_PREFIX`).
5. **Export Shift Reports (`export`):**
   - Presets: `Today`, `Last 7 Days`, `Last 30 Days`, `Custom Range` (`DatePickerModal`).
   - Live preview counts & metrics, exporting **Landscape A4 PDF** (`exportOrdersReportPdf`) and **Excel-compatible CSV** (`exportOrdersReportCsv`).
6. **All Orders History (`all_orders`):**
   - Chronological archive across all shifts with search, date filters, itemized breakdown, payment breakdown, and Bill/KOT reprint triggers.
   - **Tablet (`>= 768px`):** 2-column `FlatList` (`key="tablet-history"`, `numColumns={2}`, `columnWrapperStyle` `gap: 12`, per card `flex: 1, maxWidth: '49%'` so a lone odd card stays left-aligned at half width).
7. **Thermal Printer Settings (`printer_settings`):**
   - **Paper Width Selection:** Toggle between `80mm (48 Columns)` and `58mm (32 Columns)`.
   - **Auto-Print KOT:** Toggle automatic printing of split station KOT slips immediately upon order placement.
8. **Notification Channel (`notification_settings`):**
   - Choose default messaging client: **WhatsApp Business** (`com.whatsapp.w4b`), **Standard WhatsApp** (`com.whatsapp`), or **Native SMS**.

---

## 4. Modals, Bottom Sheets & Dialogs Registry

All bottom-sheet modals adapt to tablet displays via `useResponsiveLayout()` (`isTablet = width >= 768`), centering into constrained dialogs (`maxWidth: 560`, `width: '90%'`, `borderRadius: 20`), while compact action dialogs remain centered cards across all screen sizes:

| Component | Trigger Source | Responsive Sizing | Primary Inputs & Controls | Primary Action & Business Logic |
|---|---|---|---|---|
| **`CheckoutModal.tsx`** | "Review & Save" CTA on mobile `TakeOrderScreen` (`< 768px`) | Bottom sheet on phone; centered dialog (`modalMaxWidth: 560`, `borderRadius: 20`) on tablet | Customer name & 10-digit phone (with directory auto-suggestions), Order Type pills (`Dine-in`, `Parcel`, `Car`), Payment method (`Cash`, `UPI`, `Split`, or unpaid), Discount input (`%`), Notes + quick chips, Auto-Print toggle | Validates mandatory name & 10-digit phone, generates live NPCI UPI QR code, dispatches split station KOTs via RawBT (if auto-print active), clears cart, saves order with sequential token. |
| **`QuickDrinksModal.tsx`** | "Quick Drinks" tile in Take Order 2×2 grid | Bottom sheet on phone; centered dialog (`modalMaxWidth: 560`, `borderRadius: 20`) on tablet | **Dynamic beverage steppers** discovered from available `menuItems` (`Water Bottle` #1, `Diet Coke` #2, plus any available item in `'Quick Drinks'` category or matching `'water'`/`'coke'`), live shift `Sold: X` pill badge per drink, Payment pills (`Cash`, `UPI`, `Split`), side-by-side `UPI ₹` & `Cash ₹` inputs (no `50/50`/`Clear` chips) + compact dynamic UPI QR | Express grab-and-go checkout assigning token `QD` without printing KOT or consuming kitchen token. Persists dynamic `items[]` via `saveExpressDrinkSale()` and refreshes live `Sold: X` counts via `getTodayShiftDrinkItemCounts()`. Compact spacing keeps QR + `Complete Sale` visible without scrolling. |
| **`EditOrderModal.tsx`** | "Edit Order" on Timeline card | Bottom sheet on phone; centered dialog (`modalMaxWidth: 560`, `borderRadius: 20`) on tablet | Menu item picker to add items, item steppers, customer name/phone inputs, order notes | Appends newly added dishes as **isolated add-on items** (`isAddon: true`, `servedQuantity: 0`), recalculates bill, triggers optional **Add-On KOT print** (`printAddonStationKots`). Triggers `RefundModal` if item reduction drops bill below `alreadyPaid`. |
| **`PaymentModal.tsx`** | "Payment" / "₹X Due" on Timeline card | Centered card (`maxWidth: 410`, `borderRadius: 22`) | **Post-Order Discount Row** (`%` / `₹` mode toggle + numbers-only `TextInput`, no preset chips, pre-populated from `order.discountPercent` / `order.discount`), Tender options (`UPI`, `Cash`, `Split`), Split `50/50` & `Clear` chips + auto-balancing `UPI ₹` / `Cash ₹` inputs + live Split QR | Recalculates `discountAmount`, `newTotal`, and `newBalanceDue` live; syncs NPCI UPI QR (`am=amountToCollect`) and Split inputs; supports `₹0 Due` instant settlement; persists `OrderDiscountInput` + `payments[]` entry via `recordOrderPayment()`. |
| **`RefundModal.tsx`** | Item cancellation, quantity reduction in `EditOrderModal`, or full order cancellation (`150ms` after `KojiConfirmModal` closes on dish cancel) | Centered card (`maxWidth: 390`) | Refund tender selector (`UPI`, `Cash`, `Split`), refund breakdown preview, cancellation reason input | Updates `refundedUpi`, `refundedCash`, recalculates bill total and balance due, records cancellation reason without printing KOTs. |
| **`PrintOrderModal.tsx`** | Printer icon on Timeline card or History card | Centered card (`maxWidth: 390`) | Paper width selector (`58mm` vs `80mm`), print target buttons | Formats plain-text ESC/POS payload and streams to RawBT for **Customer Bill Receipt** or **Split Station KOTs**. |
| **`DatePickerModal.tsx`** | "Custom Range" button in Export screen or History | Centered card (`maxWidth: 360`) | Interactive calendar range picker (Start Date, End Date) | Restricts order reporting and history queries to selected ISO date window. |
| **`AdminScreen` Add/Edit Dish Modal** | `New` button or card `Edit` icon in Menu Management | Centered card (`maxWidth: 580`, `width: '92%'`, `borderRadius: 20` on tablet) | Dish Name (`*`), Price (`₹`, `*`), Veg/Non-Veg toggle, dynamic Category chips + `+ Custom`, Description, Image URL, Availability toggle | Creates dish at the end of its category (`addMenuItem`) or updates existing dish (`updateMenuItem`), refreshing POS menu immediately. |
| **`KojiConfirmModal.tsx`** | Throughout application | Centered card (`maxWidth: 400`) | Title, message, highlight banner, badge tag, primary, secondary, & cancel action callbacks | Universal notice and confirmation modal for cart clear, shift reset, dish delete, dish/order cancellation, and unserved/unpaid warnings. |

---

## 5. Core Business Logic & Mathematical Formulas

### 5.1 Live Station Queue Wait Estimator
The system computes three completely separate live kitchen queues based strictly on unserved items across active shift orders (`status !== 'completed' && status !== 'cancelled'`):

```
                        Active Shift Orders
                                 |
              +------------------+------------------+
              |                                     |
         Sushi Items                          Kitchen Items
       (category: Sushi)              (Wok & Crisp, Rice & Noodles)
              |                                     |
       +------+------+                              |
       |             |                              |
      Veg         Non-Veg                        Kitchen
   (isVeg=true)  (isVeg=false)                 Queue Count
       |             |                              |
  Veg Sushi     Non-Veg Sushi                       |
  Queue Count    Queue Count                        |
       |             |                              |
       +-------------+------------------------------+
                     |
         Formula: Raw Mins = Count x 3.5
                     |
         Rounding: Ceil(Raw Mins / 5) x 5
                     |
         Display: 0m, 5m, 10m, 15m, 20m...
```

* **Calculation Formula:**
  $$\text{Raw Minutes} = \text{Unserved Quantity} \times 3.5\text{ minutes}$$
* **Display Output Rules:**
  * When `Count === 0`: Outputs clean `0m`.
  * When `Count > 0`: Rounds up to the nearest 5-minute increment:
    $$\text{Display Time} = \left\lceil \frac{\text{Raw Minutes}}{5} \right\rceil \times 5\text{ mins}\quad (\text{e.g., } 5\text{m}, 10\text{m}, 15\text{m}, 20\text{m})$$
* **Urgency Tiers:**
  * Low (Green): $\le 10\text{ mins}$
  * Medium (Amber): $15\text{ to } 25\text{ mins}$
  * High (Red): $> 25\text{ mins}$

---

### 5.2 Multi-Tender Payment, Auto-Balancing Split & Post-Order Discount Engine
The application supports multi-tender transactions across Cash and UPI, as well as pre-order (`CheckoutModal` / `TabletOrderPane`) and post-order (`PaymentModal`) discounts.

* **Post-Order Discount Formula (`PaymentModal.tsx` & `recordOrderPayment`):**
  * Supports numeric-only input in either **Percentage (`%`)** mode (default, capped at `100`) or **Flat Rupee (`₹`)** mode (capped at `subtotal`), with no preset percentage chips.
  * Active items subtotal:
    $$\text{Subtotal} = \sum_{\text{item} \neq \text{cancelled}} (\text{price} \times \text{quantity})$$
  * Computed discount amount:
    $$\text{Discount} = \begin{cases} \operatorname{round}\!\left(\dfrac{\text{Subtotal} \times \text{Value}}{100}\right) & \text{if mode is } \% \\ \min(\text{Subtotal},\, \text{Value}) & \text{if mode is } ₹ \end{cases}$$
  * Recalculated bill total & remaining balance due:
    $$\text{New Total} = \max(0,\, \text{Subtotal} - \text{Discount})$$
    $$\text{Amount To Collect} = \max(0,\, \text{New Total} - \text{Already Paid})$$
  * Persists `subtotal`, `discount`, `discountPercent` (when `%` mode), `grandTotal`, `totalAmount`, and `balanceDue` on `Order` via `OrderDiscountInput`. If `Amount To Collect === 0`, staff can settle immediately via `Confirm & Settle Order (₹0 Due)`.

* **Auto-Balancing Split Engine:**
  * When `Split` is initialized in `CheckoutModal`, `TabletOrderPane`, or `QuickDrinksModal` (or via the `50 / 50` chip in `PaymentModal`):
    $$\text{UPI Share} = \left\lceil \frac{\text{Amount To Collect}}{2} \right\rceil, \quad \text{Cash Share} = \text{Amount To Collect} - \text{UPI Share}$$
  * Editing either input dynamically balances the other (`Cash = Amount To Collect - UPI` or `UPI = Amount To Collect - Cash`), clamped to prevent negative values or totals exceeding `Amount To Collect`.

* **Dynamic NPCI UPI QR URI Format:**
  ```
  upi://pay?pa={UPI_ID}&pn={MERCHANT_NAME}&am={AMOUNT}&cu=INR&tn={TRANSACTION_NOTE}
  ```
  * Single UPI: `AMOUNT = amountToCollect` (post-discount payable balance)
  * Split UPI: `AMOUNT = upiNum` (synced live with discount and split edits)

---

### 5.3 Add-On Batch Isolation Logic
When dishes are added to an existing order in `EditOrderModal`:
* Even if an identical dish already exists on the ticket (e.g. `Spicy Avocado Roll`), the system **never increments** the existing item's quantity (which would turn a `1/1` served dish back into `1/2`).
* Instead, it creates an independent line item marked with `isAddon: true`, `servedQuantity: 0`, and a unique timestamp.
* The original dish stays marked `1/1 Done`, and the new dish appears in an **Add-On Batch** checklist with its own `0/1` counter.
* Printing an Add-On KOT dispatches only the new items with `*** STATION (ADD-ON) ***` header.

---

### 5.4 Refund & Cancellation Accounting
When a line item or full order is cancelled:
1. **Quantity Reduction / Item Cancellation:**
   - User confirms cancellation in `KojiConfirmModal`; if `alreadyPaid > newGrandTotal`, `OrderListScreen` closes `KojiConfirmModal` and opens `RefundModal` after a `150ms` delay to prevent stacked modal overlap.
   - User selects refund tender (`UPI`, `Cash`, or `Split`).
   - Line total is calculated: $\text{Dish Price} \times \text{Cancelled Quantity}$.
   - Order totals are updated:
     $$\text{newTotal} = \max(0, \text{oldTotal} - \text{refundAmount})$$
     $$\text{balanceDue} = \max(0, \text{newTotal} - \text{amountPaid})$$
   - Refund amounts are added to `order.refundedUpi` or `order.refundedCash`.
   - Cancellation reason is recorded in `order.cancelReason`.
2. **KOT Printing Safeguard:**
   - Cancellation slips (`formatCancelledItemKot` / `formatCancelledOrderKot`) exist for manual cancellation kitchen alerts if dispatched, while `OrderListScreen` automated item/order refund flows focus on accounting without popping print dialogs automatically.

---

### 5.5 Automatic Ticket Completion Gatekeeper
An order cannot transition to `completed` unless **both** criteria are fulfilled:
$$\text{All non-cancelled dishes have } \text{status} = \text{'completed'}$$
$$\text{AND}\quad \text{balanceDue} \le 0$$

If staff taps `MARK DONE` while dishes are unserved or balance is unpaid, `KojiConfirmModal` blocks the action with a warning dialog.

---

## 6. Hardware Thermal Printing & Messaging Specifications

### 6.1 RawBT Integration & ESC/POS Command Map
Printing dispatches an Android URL scheme to the RawBT print server (`rawbt:data:text/plain;base64,<BASE64>` with `rawbt:base64,<BASE64>` fallback and Play Store redirect if uninstalled):

#### ESC/POS Control Codes:
* `ESCPOS_BOLD_ON`: `\x1B\x45\x01` (ESC E 1)
* `ESCPOS_BOLD_OFF`: `\x1B\x45\x00` (ESC E 0)
* `ESCPOS_DOUBLE_HEIGHT_ON`: `\x1D\x21\x01` (GS ! 0x01 — 2× tall × 1× wide)
* `ESCPOS_DOUBLE_SIZE_ON`: `\x1D\x21\x11` (GS ! 0x11 — Double height + double width)
* `ESCPOS_DOUBLE_SIZE_OFF`: `\x1D\x21\x00` (GS ! 0x00 — Standard text)
* `ESCPOS_ALIGN_LEFT`: `\x1B\x61\x00` (ESC a 0)
* `ESCPOS_ALIGN_CENTER`: `\x1B\x61\x01` (ESC a 1)
* `ESCPOS_AUTO_CUT`: `\n\n\n\x1D\x56\x42\x00` (Feed 3 lines + GS V 66 0 partial cut)

---

### 6.2 Split Station Kitchen Order Ticket (KOT)
Formatted as strict monospace text across **80mm (48-col)** or **58mm (32-col)** widths with zero bracket tags:

```
                  K O J I
            Asian Crafted Fusion
================================================
             *** VEG SUSHI KOT ***
================================================
             Token : #04  Dine-in
Customer : Aniket (9876543210)  Time : 08:42 PM
------------------------------------------------
QTY   ITEM
------------------------------------------------
2x   Dynamite Roll
     * Note: Less spicy mayo
1x   Spicy Avocado Roll
------------------------------------------------
NOTES: Customer has sesame allergy
------------------------------------------------
            Total Station Items: 3
------------------------------------------------
   FULL ORDER: 5 ITEMS (3 Veg, 2 Non-Veg)
       CHECK ALL ITEMS FOR THIS TABLE!
================================================
\n\n\n[GS V 66 0 CUT]
```

#### Key KOT Formatting Rules:
1. **Split Station Partitioning (`getOrderStationKots`):**
   * **VEG SUSHI KOT:** `category === 'Sushi' && isVeg === true`
   * **NON-VEG SUSHI KOT:** `category === 'Sushi' && isVeg === false`
   * **WOK & KITCHEN KOT:** `category !== 'Sushi'`
   * Stations with 0 active items are omitted. Each station slip ends with `ESCPOS_AUTO_CUT` for independent hardware blade cutting.
2. **Customer Name & Phone Formatting (`formatKotCustomerAndTimeLines`):**
   * Both name & phone: `Customer : {name} ({phone})`
   * Only name: `Customer : {name}`
   * Only phone: `Customer : ({phone})`
   * Neither: `Customer : Walk-in`
   * Placed on the same row as `Time : HH:MM PM` when both fit within `width`; otherwise wraps customer details cleanly across lines and right-aligns `Time : HH:MM PM` on the final/next line so `Time` never overflows on 32-col (58mm) or 48-col (80mm) paper.
3. **Zero-Extra-Paper 2-Line Multi-Station Footer (`formatMultiStationKotFooterLines`):**
   * Evaluates `getMultiStationOrderStats(order)` across all active (non-cancelled) items of the full order (`vegCount`, `nonVegCount`, `kitchenCount`, `activeStationCount`, `totalOrderItems`).
   * **Only when `activeStationCount >= 2`** (order spans 2 or more stations), prints a bold 2-line footer directly below `Total Station Items: X` inside each station's existing KOT (no extra 4th slip):
     * **Line 1 (Bold):** `FULL ORDER: {totalOrderItems} ITEMS ({breakdown.join(', ')})` (e.g., `1 Veg, 2 Non-Veg` or `1 Veg, 1 Non-Veg, 2 Kitchen`). On 58mm (32-col) rolls, wraps cleanly into 2 centered lines (`FULL ORDER: X ITEMS` and `(...)`) if longer than 32 characters.
     * **Line 2 (Bold):**
       * For `Parcel` or `Car` orders: `WAIT FOR ALL ITEMS BEFORE PACKING!` (wraps cleanly on 32-col into `WAIT FOR ALL ITEMS` + `BEFORE PACKING!`).
       * For `Dine-in` orders: `CHECK ALL ITEMS FOR THIS TABLE!`.
   * Single-station orders (`activeStationCount === 1`) omit this footer completely.

---

### 6.3 Customer Bill / Tax Invoice
Formatted across 48 fixed monospace columns for 80mm rolls (Posiflow KP307-UEWB) or 32 columns for 58mm rolls:

```
          Koji - Asian Crafted Fusion
      Behind Saibaba Mandir, New Magdalla
       Dumas Road, Surat, Gujarat, 395007
================================================
Bill No: #04                    Date: 02-12-2026
Customer: Aniket                  Time: 08:42 PM
Order Type: Dine-in
------------------------------------------------
ITEM                      QTY     RATE    AMOUNT
------------------------------------------------
Dynamite Roll               2   420.00    840.00
Crispy Lotus Stem           1   320.00    320.00
Diet Coke                   1    40.00     40.00
------------------------------------------------
Subtotal                                 1200.00
Discount (10%)                           -120.00
Net Taxable Amount                       1080.00
================================================
GRAND TOTAL                           Rs.1080.00
================================================
Payment Mode: UPI (Paid)
------------------------------------------------
         Thank You for Dining with Us!
             Please Visit Again!
\n\n\n[GS V 66 0 CUT]
```

---

### 6.4 Customer Notification Pipeline (WhatsApp & SMS)
* **Phone Sanitizer:** Strips all non-digits. Prepends Indian country code `91` to 10-digit mobile numbers (`91XXXXXXXXXX`).
* **Android Intent Dispatch Order:**
  1. Primary: Direct Android Intent to WhatsApp Business (`com.whatsapp.w4b`).
  2. Secondary: Fallback Android Intent to standard WhatsApp (`com.whatsapp`).
  3. Tertiary: Browser link (`https://wa.me/91XXXXXXXXXX?text=...`).
  4. Quaternary: Native device SMS (`sms:91XXXXXXXXXX?body=...`).
* **Ready Notification Templates:**
  * **Whole Order Ready:**
    > *"Hello {CustomerName}! Your order (Token #{TokenNumber}) at Kōji is freshly prepared and ready for pickup/service! Thank you for dining with us."*
  * **Single Dish Ready:**
    > *"Hi {CustomerName}, your {DishName} from Token #{TokenNumber} is ready!"*

---

## 7. Data Models & Storage Key Registry

### 7.1 AsyncStorage Key Registry

| Key Constant | Storage Key String | Type | Description |
|---|---|---|---|
| `STORAGE_KEY` | `koji_orders_cache` | `Order[]` | Complete JSON array of all orders. |
| `MENU_STORAGE_KEY` | `koji_menu_cache` | `MenuItem[]` | Active menu catalog. |
| `PAYMENT_QR_STORAGE_KEY` | `@koji_payment_qr` | `string` | Legacy custom QR image URI (if uploaded). |
| `UPI_CONFIG_STORAGE_KEY` | `@koji_upi_config` | `UpiConfig` | Merchant VPA (`upiId`) and display name. |
| `LAST_ACTIVE_DATE_KEY` | `@koji_last_active_date` | `string` (`YYYY-MM-DD`) | Midnight rollover tracker. |
| `PAPER_WIDTH_STORAGE_KEY` | `@koji_paper_width` | `'48'` \| `'32'` | Monospace printer column width. |
| `AUTOPRINT_STORAGE_KEY` | `@koji_autoprint_kot` | `'true'` \| `'false'` | Auto-print KOT on order placement toggle. |
| `NOTIFY_CHANNEL_STORAGE_KEY` | `@koji_notify_channel` | `'whatsapp_business'` \| `'whatsapp'` \| `'sms'` | Notification client preference. |
| `CONTACT_SYNC_ACCOUNT_KEY` | `@koji_contact_sync_account` | `ContactSyncAccount` | Target Google account for contact sync. |
| `HOLIDAY_SENT_STORAGE_PREFIX` | `@koji_holiday_sent_<ID>` | `string[]` | Customer phone broadcast history. |
| `SUSHI_WAIT_OFFSET_KEY` | `@koji_sushi_wait_offset` | `string` (number) | Manual sushi wait offset in minutes. |
| `KITCHEN_WAIT_OFFSET_KEY` | `@koji_kitchen_wait_offset` | `string` (number) | Manual kitchen wait offset in minutes. |

---

### 7.2 Complete TypeScript Type Definitions (`src/types/index.ts`)

```typescript
export interface MenuItem {
  id: string;
  name: string;
  price: number;
  category: string;
  isVeg: boolean;
  description?: string;
  imageUrl?: string;
  isAvailable?: boolean;
}

export type ItemStatus = 'pending' | 'completed' | 'cancelled';

export interface CartItem extends MenuItem {
  quantity: number;
  servedQuantity?: number; // Count of dishes served (0 to quantity)
  status?: ItemStatus;
  notes?: string; // Per-dish preparation notes (e.g. "Less spicy", "No onion")
  addedAt?: string; // ISO timestamp if added live to an existing ticket
  isAddon?: boolean; // True if this item was added as an independent add-on batch
  isPrinted?: boolean; // True if this item has been printed on a KOT slip
  printedAt?: string; // ISO timestamp when dispatched to printer
  notified?: boolean; // True if customer has been notified via WhatsApp for this dish
  notifiedAt?: string; // ISO timestamp when WhatsApp notification was dispatched
}

export type OrderStatus = 'preparing' | 'completed' | 'cancelled' | 'Cancelled';

export type OrderType = 'Dine-in' | 'Parcel' | 'Car' | 'Take Away';

export type PaymentMethod = 'UPI' | 'Cash' | 'Split' | 'UPI + Cash';

export type PaymentStatus = 'Unpaid' | 'Partial' | 'Paid' | 'Completed' | 'Pending' | 'Refunded';

export interface PaymentRecord {
  method: 'UPI' | 'Cash';
  amount: number;
  paidAt: string; // ISO string
}

export interface UpiConfig {
  upiId: string;
  merchantName: string;
}

export interface Order {
  id: string;
  token: string;          // Sequential format: "#01", "#02", etc.
  timestamp: string;      // ISO string
  status: OrderStatus;
  completedAt?: string;   // ISO string when marked completed
  customerName?: string;
  customerPhone?: string;
  orderType?: OrderType;  // 'Dine-in' | 'Parcel' | 'Car'
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  upiPaid?: number;       // Amount paid via UPI (INR)
  cashPaid?: number;      // Amount paid via Cash (INR)
  refundedUpi?: number;   // Amount refunded via UPI (INR)
  refundedCash?: number;  // Amount refunded via Cash (INR)
  cancelReason?: string;  // Reason for item/order cancellation or refund
  payments?: PaymentRecord[]; // Split payment tracking (e.g. initial UPI + add-on Cash)
  notes?: string;
  items: CartItem[];
  subtotal?: number;      // Bill subtotal before discount
  discount?: number;      // Live discount amount in INR
  discountPercent?: number; // Discount percentage (e.g. 10 for 10%)
  grandTotal?: number;    // True full bill total (initial items + all add-on items after discount)
  totalAmount: number;    // Cumulative sum of all items in the ticket (after discount)
  amountPaid?: number;    // Actual money collected so far
  paidAmount?: number;    // Alias for amountPaid
  balanceDue?: number;    // Outstanding dues: totalAmount - amountPaid
  isPaid?: boolean;       // True if fully paid with zero balance due
  notified?: boolean;     // True if customer has been notified via WhatsApp for the whole order
  notifiedAt?: string;    // ISO timestamp when whole order WhatsApp notification was dispatched
  isExpressDrink?: boolean; // Grab-and-go express beverage sale (Water Bottle, Diet Coke)
}

export interface ExpressDrinkCounts {
  waterCount: number;
  dietCokeCount: number;
  totalDrinkCount: number;
}

export interface ExpressDrinkItemSale {
  id: string;
  name: string;
  price: number;
  qty: number;
  category?: string;
  isVeg?: boolean;
}

export interface SaveExpressDrinkSaleOptions {
  items?: ExpressDrinkItemSale[];
  waterQty?: number;
  dietCokeQty?: number;
  waterPrice?: number;
  dietCokePrice?: number;
  paymentMethod: 'Cash' | 'UPI' | 'Split';
  upiAmount?: number;
  cashAmount?: number;
}

export interface OrderDiscountInput {
  subtotal: number;
  discount: number;
  discountPercent?: number;
}

export type OrderInput = Omit<Order, 'id' | 'token' | 'timestamp' | 'status' | 'completedAt'> & {
  status?: OrderStatus;
};

export interface DailyMetrics {
  totalOrders: number;
  totalRevenue: number;
  totalUpiRevenue?: number;
  totalCashRevenue?: number;
  totalRefundRevenue?: number;
  activeOrders: number;
  completedOrders: number;
}

export interface CustomerProfile {
  name: string;
  phone: string;
}

export interface ItemSalesSummary {
  id: string;
  name: string;
  category: string;
  isVeg: boolean;
  price: number;
  quantitySold: number;
  itemRevenue: number;
}

export type DateRangeOption = 'today' | '7days' | 'custom' | 'all' | '30days';

export interface StationWaitEstimate {
  pendingCount: number;
  rawMinutes: number;
  totalMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  formattedRange: string;
  compactRange: string;
  urgencyLevel: 'low' | 'medium' | 'high';
}

export interface AllWaitEstimates {
  vegSushi: StationWaitEstimate;
  nonVegSushi: StationWaitEstimate;
  kitchen: StationWaitEstimate;
}

export interface SushiWaitEstimate {
  pendingSushiCount: number;
  rawMinutes: number;
  manualOffsetMins?: number;
  totalMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  formattedRange: string;
  compactRange: string;
  urgencyLevel: 'low' | 'medium' | 'high';
}

export interface SushiWaitOptions {
  manualOffsetMins?: number;
  additionalSushiQty?: number;
  ordersOverride?: Order[];
  menuItemsOverride?: MenuItem[];
}

export interface KitchenWaitEstimate {
  pendingKitchenCount: number;
  rawMinutes: number;
  manualOffsetMins?: number;
  totalMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  formattedRange: string;
  compactRange: string;
  urgencyLevel: 'low' | 'medium' | 'high';
}

export interface KitchenWaitOptions {
  manualOffsetMins?: number;
  additionalKitchenQty?: number;
  ordersOverride?: Order[];
  menuItemsOverride?: MenuItem[];
}
```

---

### 7.3 Native Permissions & Configuration (`app.json`)

```json
{
  "expo": {
    "name": "Kōji",
    "slug": "koji",
    "version": "1.0.0",
    "orientation": "default",
    "icon": "./assets/images/icon.png",
    "userInterfaceStyle": "light",
    "ios": {
      "supportsTablet": true
    },
    "android": {
      "adaptiveIcon": {
        "foregroundImage": "./assets/images/adaptive-icon.png",
        "backgroundColor": "#F8F9F5"
      },
      "predictiveBackGestureEnabled": false,
      "package": "com.niishhh.kojipos",
      "versionCode": 6,
      "permissions": [
        "READ_CONTACTS",
        "WRITE_CONTACTS",
        "android.permission.READ_CONTACTS",
        "android.permission.WRITE_CONTACTS"
      ]
    },
    "web": {
      "favicon": "./assets/images/icon.png"
    },
    "plugins": [
      "expo-sharing",
      "expo-status-bar",
      [
        "expo-contacts",
        {
          "contactsPermission": "Allow Kōji to access your contacts to sync customer phone numbers."
        }
      ]
    ],
    "extra": {
      "eas": {
        "projectId": "ff6b13df-ff61-4632-b7e3-2401f741b12d"
      }
    }
  }
}
```

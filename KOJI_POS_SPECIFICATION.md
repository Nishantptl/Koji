# Kōji POS — Master System Specification & Architecture Manual

> **System:** Kōji POS  
> **Repository:** `E:\Projects\Koji`  
> **Package:** `com.niishhh.kojipos` (v1.1.0)  
> **Target Devices:** Android POS Terminals, Tablets & Mobile Handhelds  
> **Printing Harness:** Posiflow KP307-UEWB (ESC/POS 80mm/58mm via RawBT)  
> **Generated:** 2026-11-29  

---

## Table of Contents
1. [Executive Overview & Tech Stack](#1-executive-overview--tech-stack)
2. [Application Shell & Navigation](#2-application-shell--navigation)
3. [Screens & Exact UI Layouts](#3-screens--exact-ui-layouts)
   - [3.1 Take Order Screen](#31-take-order-screen)
   - [3.2 Orders Timeline Screen](#32-orders-timeline-screen)
   - [3.3 Admin & Management Screen](#33-admin--management-screen)
4. [Modals, Bottom Sheets & Dialogs Registry](#4-modals-bottom-sheets--dialogs-registry)
5. [Core Business Logic & Mathematical Formulas](#5-core-business-logic--mathematical-formulas)
   - [5.1 Live Station Queue Wait Estimator](#51-live-station-queue-wait-estimator)
   - [5.2 Multi-Tender Payment & Auto-Balancing Split Engine](#52-multi-tender-payment--auto-balancing-split-engine)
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
   - [7.2 Complete TypeScript Type Definitions](#72-complete-typescript-type-definitions)
   - [7.3 Native Permissions & Configuration (`app.json`)](#73-native-permissions--configuration-appjson)

---

## 1. Executive Overview & Tech Stack

Kōji POS is a mobile-first Point of Sale application engineered specifically for cloud-kitchen and dine-in Pan-Asian restaurants. It handles high-velocity ordering, live split-station kitchen dispatching, multi-tender payments, automated wait estimations, device contact synchronization, and hardware-level ESC/POS thermal printing.

### Tech Stack
* **Framework:** React Native 0.76.7 / Expo SDK 52 (Continuous Native Generation).
* **Language:** TypeScript 5.3 (Strict Mode).
* **State Management:** React Context API (`CartProvider`) with persistent AsyncStorage cache.
* **Vector Icons:** `lucide-react-native` (Feather/Lucide stroke icons).
* **Haptics:** `expo-haptics` on all tactile actions.
* **Display Awake:** `expo-keep-awake` (terminal never dims during active service).
* **QR Codes:** `react-native-qrcode-svg` (live NPCI UPI QR generation).
* **Contacts Sync:** `expo-contacts/legacy` (direct write to Android Google Contact accounts).
* **Printing Driver:** ESC/POS binary string streaming via Android RawBT intent dispatch.
* **Export Engines:** `expo-file-system`, `expo-sharing`, and `xlsx` (SheetJS) for `.xlsx` and `.csv`, and custom HTML-to-PDF templates.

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

### 2.2 Bottom Navigation Dock (3 Tabs)
Fixed bottom bar rendered inside an edge-safe wrapper:
1. **Take Order (`take_order`):** Uses icon `<UtensilsCrossed size={18} />`. Fast POS cart and menu catalog.
2. **Timeline (`orders_timeline`):** Uses icon `<ClipboardList size={18} />`. Live kitchen ticket lifecycle. Features an apricot notification badge with the current active order count (e.g., `4`).
3. **Admin (`admin`):** Uses icon `<Settings size={18} />`. System management hub.

---

## 3. Screens & Exact UI Layouts

### 3.1 Take Order Screen (`src/screens/TakeOrderScreen.tsx`)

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
| [Menu Item Cards List (FlatList)]                                       |
| +---------------------------------------------------------------------+ |
| | [56x56 Img] (Veg Dot) Spicy Avocado Roll                            | |
| |             ₹420                                  [- 2 +] / [+ ADD] | |
| +---------------------------------------------------------------------+ |
+-------------------------------------------------------------------------+
| [Floating Bottom Bar (Rendered when cart items > 0)]                    |
|  [Bag] 3 items   ₹840            [Reset Cart]   [ Review & Save -> ]    |
+-------------------------------------------------------------------------+
```

#### Detailed Layout Components:
1. **Brand Header:**
   - Left: Circular logo badge (`36×36`, border `COLORS.organic`), brand title `"KŌJI"`, subtitle `"Asian Crafted Fusion"`.
   - Right: Center-aligned vertical stack containing `"NEXT TOKEN"` label (`fontSize: 9`, heavy) directly above the peach apricot `#XX` `TokenBadge` pill (`alignItems: 'center'`).
2. **2×2 Station Wait & Express Grid:**
   - **Row 1 - Left (`Veg`):** Green `VegBadge`, station title `"Veg"`, wait time (`0m`, `5m`, `10m`, etc.), subtitle (`X in queue` + `• +Y cart`). Color-coded urgency (low: `#F0FDF4` / `#86EFAC`; medium: `#FFFBEB` / `#FDE68A`; high: `#FEF2F2` / `#FECACA`).
   - **Row 1 - Right (`Non-Veg`):** Red `VegBadge`, station title `"Non-Veg"`, wait time, subtitle (`X in queue` + `• +Y cart`).
   - **Row 2 - Left (`Kitchen`):** Amber `Zap` icon, station title `"Kitchen"`, wait time, subtitle (`X in queue` + `• +Y cart`).
   - **Row 2 - Right (`Quick Drinks`):** Green `CupSoda` icon, title `"Quick Drinks"`, live shift sold badge (e.g., `8`), subtitle `"Water & Diet Coke Express"`. Tapping opens `QuickDrinksModal`.
3. **Search Bar:**
   - Full 100% width container without side clutter. Instant search with clear button.
4. **Menu Item Cards (`MenuItemCard.tsx`):**
   - Padding `paddingVertical: 10`, `paddingHorizontal: 12`, `marginBottom: 8`.
   - Left: Compact square dish thumbnail (`56×56`, `borderRadius: 10`). Fallback icon `<Utensils size={18} />`. If `isAvailable === false`, renders dark `"SOLD OUT"` overlay.
   - Right (2-Line Layout):
     - Line 1: `VegBadge` (size 14) + Dish Name (`fontSize: 15`, bold, 1 line truncated).
     - Line 2: Price (`₹400`) on left, `+ ADD` or `[- 1 +]` counter stepper pill on right (`height: 34`, `fontSize: 12.5`).
5. **Floating Bottom Action Bar:**
   - Rendered when `totalQuantity > 0`. Elevated card with total count badge, large total amount (`₹XXX`), red `RotateCcw` cart clear button, and `Review & Save` button.

---

### 3.2 Orders Timeline Screen (`src/screens/OrderListScreen.tsx`)

```
+-------------------------------------------------------------------------+
| [Header] Shift: ₹18,450 (Cash: ₹7,200 | UPI: ₹11,250) • Active: 4       |
+-------------------------------------------------------------------------+
| [Search Bar]  [Filter: Active (4) | All (32) | Unpaid (1)]              |
+-------------------------------------------------------------------------+
| [Order Ticket Card]                                                     |
| +---------------------------------------------------------------------+ |
| | [#04] [Dine-in]     Print Customer Bill [Printer]      ₹820 (Paid)  | |
| |       08:42 PM                                                      | |
| | ------------------------------------------------------------------- | |
| | Customer: Aniket (+91 9876543210)                                   | |
| | (Veg) Spicy Avocado Roll      2/2 [DONE]                            | |
| | (Non-Veg) Prawn Tempura Roll  0/1 [SERVE DISH]  (Cancel) (WhatsApp) | |
| | *** ADD-ON DISHES ***                                               | |
| | (Addon) Diet Coke             1/1 [DONE]                            | |
| | ------------------------------------------------------------------- | |
| | Notes: "Extra wasabi and pickled ginger"                            | |
| | ------------------------------------------------------------------- | |
| | [Edit Order]    [Settle Payment]    [Notify Customer]   [MARK DONE] | |
| +---------------------------------------------------------------------+ |
+-------------------------------------------------------------------------+
```

#### Detailed Layout Components:
1. **Shift Metrics Accordion:**
   - Displays real-time Shift Sales total, Cash vs. UPI revenue breakdown, active order count, and completed count. Collapsible.
2. **Timeline Filters & Search:**
   - Tabs: `Active` (uncompleted orders), `All` (all shift orders), `Unpaid` (orders with balance due > 0).
   - Search: Searches token, customer name, customer phone, or dish name.
3. **Order Ticket Cards (`OrderTicketCard.tsx`):**
   - **Header Row:**
     - Left: Token Badge (`#04`), stacked with Order Type pill (`Dine-in`, `Parcel`, `Car`, `Quick Drink`) and time (`08:42 PM`).
     - Right: Direct **Print Customer Bill** button with printer icon, adjacent to the Total Amount and Payment status badge (`Paid`, `UPI`, `Cash`, `Split`, `₹X Due`, or `Refunded`).
   - **Customer Row:** Displays customer name, phone, and quick-call/message links if present.
   - **Dish Preparation Checklist:**
     - Station category badge, dish name, and served stepper (`X / Y served`).
     - Tapping `[SERVE DISH]` increments served count and triggers gentle haptics.
     - Single dish cancellation button (red `X`) opens `RefundModal` for quantity reduction or item removal.
     - WhatsApp ready notification icon for per-dish ready alerts.
   - **Add-On Separation:** Dishes added via `EditOrderModal` are tagged `isAddon: true` and rendered in a distinct **Add-On Dishes** sub-section with independent served counters.
   - **Order Prep Notes:** Prominent callout box for kitchen prep instructions.
   - **Card Action Bar:**
     - `Edit Order`: Opens `EditOrderModal`.
     - `Payment` / `₹X Due`: Opens `PaymentModal`.
     - `Notify Customer`: Dispatches whole-order WhatsApp/SMS pickup alert.
     - `MARK DONE`: Completes order. Intercepted with confirmation warning if dishes remain unserved or balance remains due.

---

### 3.3 Admin & Management Screen (`src/screens/AdminScreen.tsx`)

Structured with a central Hub Navigation Dashboard (`'hub'`) routing to 8 specialized views:

```
+-------------------------------------------------------------------------+
| KŌJI ADMIN HUB                                                          |
| [Today's Sales Banner: ₹18,450 • 32 Orders]                             |
|                                                                         |
| [Dish Tally]            [Menu Management]      [Customer Directory]     |
| Kitchen preparation      Add, edit, toggle      Sync phone contacts &   |
| unit counts              availability           view lifetime spend     |
|                                                                         |
| [Export Shift Reports]  [All Orders History]   [UPI Setup]              |
| CSV, Excel, PDF          Complete shift logs    Configure merchant VPA  |
|                                                                         |
| [Printer Settings]      [Customer Notifications]                        |
| 80mm/58mm & Auto-print   WhatsApp vs Business                           |
+-------------------------------------------------------------------------+
```

1. **Dish Tally (`dish_tally`):**
   - Live tally of every dish prepared across the shift, grouped by station (`Sushi`, `Wok & Crisp`, `Rice & Noodles`, `Mocktail`).
   - Displays unit counts, unit prices, and revenue contribution.
2. **Menu Management (`menu_manage`):**
   - Search dishes, filter by category (`All`, `Sushi`, `Wok & Crisp`, `Rice & Noodles`, `Mocktail`).
   - **Toggle Availability:** One-tap toggle marking a dish active or "Sold Out" on the POS screen.
   - **Add / Edit Modal:** Edit dish name, price in INR, category, veg/non-veg flag, and image URL.
   - **Reset Menu:** Restores catalog to factory seed (`defaultMenuSeed` in `menu.json`).
3. **Customer Directory & Phone Sync (`customer_directory`):**
   - Lists all customers by total orders and lifetime spend.
   - **Android Contact Sync Engine:** Automatically syncs customer profiles to the phone's native Google Contacts account via `expo-contacts/legacy` with contact display name format `{CustomerName} Koji`.
   - **Account Picker:** Prompts user to choose destination Google Account on device.
   - **VCF Export / Import:** Generates universal `.vcf` contact card files for offline phone book sync.
   - **Promotional Broadcast Tracker:** Tracks and tags customers who have received greeting or holiday messages.
4. **Export Shift Reports (`export`):**
   - Presets: `Today`, `Last 7 Days`, `Last 30 Days`, `Custom Range` (via `DatePickerModal`).
   - Summary cards: Total Revenue, Total Orders, UPI Revenue, Cash Revenue, Refunded Amount.
   - Export formats:
     - **CSV Export:** Standard comma-separated transaction file.
     - **Excel Export (`.xlsx`):** Multi-column spreadsheet via SheetJS.
     - **PDF Report:** High-res formatted PDF invoice summary via `expo-print` and `expo-sharing`.
5. **All Orders History (`all_orders`):**
   - Complete chronological archive of orders across all shifts.
   - History cards with full itemized breakdown, payment breakdown, customer notes, and reprint triggers.
6. **UPI QR Setup (`upi_setup`):**
   - Configures Merchant VPA (`upiId`, e.g., `koji@okaxis`) and Merchant Name (`Kōji`).
   - Generates live preview QR code to verify scannability in phone banking apps.
7. **Thermal Printer Settings (`printer_settings`):**
   - **Paper Width Selection:** Toggle between `80mm (48 Columns)` and `58mm (32 Columns)`.
   - **Auto-Print KOT:** Toggle automatic printing of split station KOT slips immediately upon order placement in `TakeOrderScreen`.
8. **Customer Notification Settings (`notification_settings`):**
   - Choose default messaging client: **WhatsApp Business** (`com.whatsapp.w4b`), **WhatsApp** (`com.whatsapp`), or **Native SMS**.

---

## 4. Modals, Bottom Sheets & Dialogs Registry

| Component | Trigger Source | Primary Inputs & Controls | Primary Action & Business Logic |
|---|---|---|---|
| **`CheckoutModal.tsx`** | "Review & Save" CTA on `TakeOrderScreen` | Customer name & phone (with directory auto-suggestions), Order Type pills (`Dine-in`, `Parcel`, `Car`), Payment method (`Cash`, `UPI`, `Split`, or unpaid), Discount input (INR or %) | Validates order, generates live NPCI UPI QR code, dispatches split station KOTs via RawBT (if auto-print active), clears cart, saves order with sequential token. |
| **`QuickDrinksModal.tsx`** | "Quick Drinks" button in Take Order 2×2 grid | Steppers for **Water Bottle** & **Diet Coke**, Payment selector (`Cash`, `UPI`, `Split`), Split UPI/Cash inputs | 2-tap express sale for grab-and-go drinks. Assigns token `QD`, updates drink inventory, generates live UPI QR, completes sale without printing KOT. Entire layout fits without scrolling. |
| **`EditOrderModal.tsx`** | "Edit Order" on Timeline card | Menu item picker to add items, item steppers, customer name/phone inputs, order notes | Appends newly added dishes as **isolated add-on items** (`isAddon: true`, `servedCount: 0`), recalculates bill, triggers optional **Add-On KOT print** (`printAddonStationKots`). |
| **`PaymentModal.tsx`** | "Payment" / "₹X Due" on Timeline card | Payment amount, tender selector (`Cash`, `UPI`, `Split`), Split distribution inputs | Appends entry into `order.payments[]`, updates `amountPaid`, `balanceDue`, and transitions `paymentStatus` to `Paid`, `Partial`, or `Completed`. |
| **`RefundModal.tsx`** | Decrementing dish served count, item cancellation, or order cancellation | Refund mode (`Cash`, `UPI`, `Split`), refund amount override, cancellation reason | Updates `refundedUpi`, `refundedCash`, recalculates bill total and balance due, records cancellation reason. |
| **`PrintOrderModal.tsx`** | Printer icon on Timeline card or History card | Paper width selector (`58mm` vs `80mm`), print target buttons | Formats plain-text ESC/POS payload and streams to RawBT for **Customer Bill Receipt** or **Station KOTs**. |
| **`DatePickerModal.tsx`** | "Custom Range" button in Export screen | Dual calendar view (Start Date, End Date) | Restricts order reporting queries to selected ISO date window. |
| **`KojiConfirmModal.tsx`** | Throughout application | Title, message, badge tag, primary & secondary action callbacks | Universal notice and confirmation modal for cart clear, shift reset, dish delete, and unserved item warnings. |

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

### 5.2 Multi-Tender Payment & Auto-Balancing Split Engine
The application supports multi-tender transactions across Cash and UPI.

* **50/50 Initial Split:**
  $$\text{UPI Share} = \left\lceil \frac{\text{Total}}{2} \right\rceil, \quad \text{Cash Share} = \text{Total} - \text{UPI Share}$$
* **Auto-Balancing Engine:**
  Editing either field dynamically balances the other:
  $$\text{Cash Share} = \text{Total} - \text{UPI Input}$$
* **Dynamic NPCI UPI QR URI Format:**
  ```
  upi://pay?pa={UPI_ID}&pn={MERCHANT_NAME}&am={AMOUNT}&cu=INR&tn={TRANSACTION_NOTE}
  ```
  * Single UPI: `AMOUNT = order.totalAmount`
  * Split UPI: `AMOUNT = splitUpiNum`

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
   - User selects refund tender (`UPI`, `Cash`, or `Split`).
   - Line total is calculated: $\text{Dish Price} \times \text{Cancelled Quantity}$.
   - Order totals are updated:
     $$\text{newTotal} = \max(0, \text{oldTotal} - \text{refundAmount})$$
     $$\text{balanceDue} = \max(0, \text{newTotal} - \text{amountPaid})$$
   - Refund amounts are added to `order.refundedUpi` or `order.refundedCash`.
   - Cancellation reason is recorded in `order.cancelReason`.
2. **KOT Printing Safeguard:**
   - Full order cancellations and dish cancellations **never** trigger print dialogs or KOT slips.

---

### 5.5 Automatic Ticket Completion Gatekeeper
An order cannot transition to `completed` unless **both** criteria are fulfilled:
$$\text{All non-cancelled dishes have } \text{status} = \text{'completed'}$$
$$\text{AND}\quad \text{balanceDue} \le 0$$

If staff taps `MARK DONE` while dishes are unserved or balance is unpaid, `KojiConfirmModal` blocks the action with a warning dialog.

---

## 6. Hardware Thermal Printing & Messaging Specifications

### 6.1 RawBT Integration & ESC/POS Command Map
Printing dispatches an Android URL scheme to the RawBT print server:
```
intent:rawbt:data:<BASE64_ENCODED_PAYLOAD>#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;
```

#### ESC/POS Control Codes:
* `ESCPOS_BOLD_ON`: `\x1B\x45\x01` (ESC E 1)
* `ESCPOS_BOLD_OFF`: `\x1B\x45\x00` (ESC E 0)
* `ESCPOS_DOUBLE_SIZE_ON`: `\x1D\x21\x11` (GS ! 0x11 — Double height + double width)
* `ESCPOS_DOUBLE_SIZE_OFF`: `\x1D\x21\x00` (GS ! 0x00 — Standard text)
* `ESCPOS_ALIGN_LEFT`: `\x1B\x61\x00` (ESC a 0)
* `ESCPOS_ALIGN_CENTER`: `\x1B\x61\x01` (ESC a 1)
* `ESCPOS_AUTO_CUT`: `\n\n\n\x1D\x56\x42\x00` (Feed 3 lines + GS V 66 0 partial cut)

---

### 6.2 Split Station Kitchen Order Ticket (KOT)
Formatted as strict monospace text with zero bracket tags:

```
                  K O J I
            Asian Crafted Fusion
================================================
             *** VEG SUSHI KOT ***
================================================
             Token : #04  Dine-in
Customer : Aniket               Time : 08:42 PM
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
================================================
\n\n\n[GS V 66 0 CUT]
```

#### Split Station Partitioning:
* **VEG SUSHI KOT:** `category === 'Sushi' && isVeg === true`
* **NON-VEG SUSHI KOT:** `category === 'Sushi' && isVeg === false`
* **WOK & KITCHEN KOT:** `category !== 'Sushi'`
* Stations with 0 items are omitted. Each station slip ends with `ESCPOS_AUTO_CUT` for hardware blade cutting.

---

### 6.3 Customer Bill / Tax Invoice
Formatted across 48 fixed monospace columns for 80mm rolls (Posiflow KP307-UEWB):

```
          Koji - Asian Crafted Fusion
      Behind Saibaba Mandir, New Magdalla
       Dumas Road, Surat, Gujarat, 395007
================================================
Bill No: #04                    Date: 29-11-2026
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
  servedQuantity?: number;
  status?: ItemStatus;
  notes?: string;
  addedAt?: string;
  isAddon?: boolean;
  isPrinted?: boolean;
  printedAt?: string;
  notified?: boolean;
  notifiedAt?: string;
}

export type OrderStatus = 'preparing' | 'completed' | 'cancelled' | 'Cancelled';
export type OrderType = 'Dine-in' | 'Parcel' | 'Car' | 'Take Away';
export type PaymentMethod = 'UPI' | 'Cash' | 'Split' | 'UPI + Cash';
export type PaymentStatus = 'Unpaid' | 'Partial' | 'Paid' | 'Completed' | 'Pending' | 'Refunded';

export interface PaymentRecord {
  method: 'UPI' | 'Cash';
  amount: number;
  paidAt: string;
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
  completedAt?: string;
  customerName?: string;
  customerPhone?: string;
  orderType?: OrderType;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  upiPaid?: number;
  cashPaid?: number;
  refundedUpi?: number;
  refundedCash?: number;
  cancelReason?: string;
  payments?: PaymentRecord[];
  notes?: string;
  items: CartItem[];
  subtotal?: number;
  discount?: number;
  discountPercent?: number;
  grandTotal?: number;
  totalAmount: number;
  amountPaid?: number;
  paidAmount?: number;
  balanceDue?: number;
  isPaid?: boolean;
  notified?: boolean;
  notifiedAt?: string;
  isExpressDrink?: boolean;
}

export interface ExpressDrinkCounts {
  waterCount: number;
  dietCokeCount: number;
  totalDrinkCount: number;
}

export interface SaveExpressDrinkSaleOptions {
  waterQty: number;
  dietCokeQty: number;
  waterPrice: number;
  dietCokePrice: number;
  paymentMethod: 'Cash' | 'UPI' | 'Split';
  upiAmount?: number;
  cashAmount?: number;
}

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
```

---

### 7.3 Native Permissions & Configuration (`app.json`)

```json
{
  "expo": {
    "name": "Kōji",
    "slug": "koji",
    "version": "1.1.0",
    "orientation": "portrait",
    "icon": "./assets/images/icon.png",
    "userInterfaceStyle": "light",
    "android": {
      "adaptiveIcon": {
        "foregroundImage": "./assets/images/adaptive-icon.png",
        "backgroundColor": "#F8F9F5"
      },
      "predictiveBackGestureEnabled": false,
      "package": "com.niishhh.kojipos",
      "permissions": [
        "READ_CONTACTS",
        "WRITE_CONTACTS",
        "android.permission.READ_CONTACTS",
        "android.permission.WRITE_CONTACTS"
      ]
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
    ]
  }
}
```

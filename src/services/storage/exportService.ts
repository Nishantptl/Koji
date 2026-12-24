import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import {
  DateRangeOption,
  ItemSalesSummary,
  Order,
} from '../../types';
import { isOrderSettledPaid } from '../orderMerge';
import {
  formatCurrency,
  formatDateClean,
  formatDateTimeDDMMYYYY,
  formatDateYYYYMMDD,
  isOrderFromToday,
} from './helpers';
import { getOrderCashPaid, getOrderUpiPaid } from './orderMath';
import { getOrders } from './orderRepo';

// ==========================================
// CSV & PDF REPORT EXPORT ENGINES (DATE RANGE FILTER & LANDSCAPE A4)
// ==========================================

const escapeCsvField = (val: string | number | undefined | null): string => {
  if (val === undefined || val === null) {
    return '';
  }
  const str = String(val);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const escapeHtml = (str: string): string => {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

/**
 * Filter orders strictly by DateRangeOption ('today', '7days', 'custom', 'all', '30days')
 */
export const filterOrdersForExport = (
  allOrders: Order[],
  rangeOption: DateRangeOption,
  customStart?: Date,
  customEnd?: Date
): {
  startDate: Date;
  endDate: Date;
  filtered: Order[];
  startFormatted: string;
  endFormatted: string;
} => {
  const now = new Date();
  let startDate = new Date();
  let endDate = new Date();

  if (rangeOption === 'today') {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  } else if (rangeOption === '7days') {
    startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    startDate.setHours(0, 0, 0, 0);
    endDate = new Date(now.getTime());
  } else if (rangeOption === '30days') {
    startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    startDate.setHours(0, 0, 0, 0);
    endDate = new Date(now.getTime());
  } else if (rangeOption === 'all') {
    startDate = new Date(0); // Epoch
    endDate = new Date(now.getTime());
  } else if (rangeOption === 'custom') {
    startDate = customStart ? new Date(customStart) : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    startDate.setHours(0, 0, 0, 0);
    endDate = customEnd ? new Date(customEnd) : new Date(now);
    endDate.setHours(23, 59, 59, 999);
  }

  const filtered = allOrders.filter((o) => {
    const t = new Date(o.timestamp).getTime();
    return t >= startDate.getTime() && t <= endDate.getTime();
  });

  const startFormatted = rangeOption === 'all'
    ? (filtered.length > 0 ? formatDateYYYYMMDD(new Date(filtered[filtered.length - 1].timestamp)) : formatDateYYYYMMDD(now))
    : formatDateYYYYMMDD(startDate);
  const endFormatted = formatDateYYYYMMDD(endDate);

  return { startDate, endDate, filtered, startFormatted, endFormatted };
};

// ==========================================
// ITEM-WISE SALES SUMMARY (ADMIN & EXPORT)
// ==========================================

/**
 * Aggregates all non-cancelled orders from a given set of orders (e.g. today's shift),
 * groups items by dish ID/name, and sums quantitySold and itemRevenue, sorted descending
 * by highest quantity sold.
 */
export const getItemsSoldSummary = (orders: Order[]): ItemSalesSummary[] => {
  const itemMap = new Map<string, ItemSalesSummary>();

  for (const order of orders) {
    if ((order as any).status === 'cancelled' || order.status === 'Cancelled') continue;
    if (!Array.isArray(order.items)) continue;

    for (const item of order.items) {
      if (item.status === 'cancelled') continue;
      const qty = typeof item.quantity === 'number' ? item.quantity : 1;
      if (qty <= 0) continue;
      const normName = item.name ? item.name.trim().toLowerCase() : '';
      if (!normName) continue;
      const key = normName;
      const existing = itemMap.get(key);
      const price = typeof item.price === 'number' ? item.price : 0;
      const rev = price * qty;

      if (existing) {
        existing.quantitySold += qty;
        existing.itemRevenue += rev;
      } else {
        const displayName = item.name ? item.name.trim() : 'Dish';
        itemMap.set(key, {
          id: key,
          name: displayName,
          category: item.category || 'Other',
          isVeg: Boolean(item.isVeg),
          price,
          quantitySold: qty,
          itemRevenue: rev,
        });
      }
    }
  }

  return Array.from(itemMap.values()).sort((a, b) => {
    if (b.quantitySold !== a.quantitySold) {
      return b.quantitySold - a.quantitySold;
    }
    return b.itemRevenue - a.itemRevenue;
  });
};

/**
 * Returns the items sold summary for today's shift.
 */
export const getItemsSoldToday = async (): Promise<ItemSalesSummary[]> => {
  const orders = await getOrders();
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp));
  return getItemsSoldSummary(todayOrders);
};

export const generateCsvFromOrders = (orders: Order[]): string => {
  // Column Header Sequence: Layout Pattern A with Split Payment Breakdown
  const headers = [
    'Token',
    'Date & Time',
    'Order Type',
    'Customer Name',
    'Contact Number',
    'Dishes Ordered',
    'Payment Mode',
    'Payment Status',
    'UPI Amount',
    'Cash Amount',
    'Total Bill (INR)',
  ];

  const rows = orders.map((order) => {
    // 1. Token: Clean value (e.g., "#01", "#02")
    let tokenStr = order.token ? order.token.trim() : '';
    if (tokenStr && !tokenStr.startsWith('#')) {
      tokenStr = `#${tokenStr}`;
    }

    // 2. Date & Time: Clean formatted timestamp DD-MM-YYYY hh:mm A
    const dateTimeStr = formatDateTimeDDMMYYYY(order.timestamp);

    // 3. Order Type: Normalized 'Parcel' | 'Dine-in' | 'Car'
    const orderTypeDisplay =
      order.orderType === 'Take Away' || order.orderType === 'Parcel'
        ? 'Parcel'
        : order.orderType || 'Dine-in';

    // 4. Customer Name: Individual separated column
    const customerName = order.customerName ? order.customerName.trim() : '';

    // 5. Contact Number: ="9876543210" formula so Excel never formats as scientific notation (e.g. 9.93E+09)
    const cleanPhone = order.customerPhone ? order.customerPhone.replace(/\D/g, '') : '';
    const phoneStr = cleanPhone ? `="${cleanPhone}"` : '';

    // 6. Dishes Ordered: Single line joined with " | " so Excel row heights stay uniform
    const dishesFormatted = order.items
      .map((item) => {
        const linePrice = item.price * item.quantity;
        let line = `${item.quantity}x ${item.name} (₹${linePrice})`;
        if (item.status === 'cancelled') {
          line += ' [Cancelled]';
        }
        return line;
      })
      .join(' | ');
    const dishesCell = escapeCsvField(dishesFormatted);

    // 7. Split Payment Breakdown (UPI vs Cash)
    let upiAmount = 0;
    let cashAmount = 0;
    if (Array.isArray(order.payments) && order.payments.length > 0) {
      upiAmount = order.payments
        .filter((p) => p.method === 'UPI')
        .reduce((s, p) => s + p.amount, 0);
      cashAmount = order.payments
        .filter((p) => p.method === 'Cash')
        .reduce((s, p) => s + p.amount, 0);
    } else if (isOrderSettledPaid(order)) {
      const total = typeof order.totalAmount === 'number' ? order.totalAmount : 0;
      if (order.paymentMethod === 'UPI') {
        upiAmount = total;
      } else if (order.paymentMethod === 'Cash') {
        cashAmount = total;
      } else if (order.paymentMethod === 'UPI + Cash' || order.paymentMethod === 'Split') {
        upiAmount = typeof order.upiPaid === 'number' ? order.upiPaid : (typeof order.amountPaid === 'number' ? order.amountPaid : total);
        cashAmount = typeof order.cashPaid === 'number' ? order.cashPaid : 0;
      }
    }

    let paymentMode = order.paymentMethod || (isOrderSettledPaid(order) ? 'Cash' : 'N/A');
    if (upiAmount > 0 && cashAmount > 0) {
      paymentMode = 'UPI + Cash';
    } else if (upiAmount > 0) {
      paymentMode = 'UPI';
    } else if (cashAmount > 0) {
      paymentMode = 'Cash';
    }

    // 8. Payment Status
    const paymentStatus = order.paymentStatus || 'Pending';

    // 9. Total Bill (INR): Raw numeric value so Excel auto-aligns right & enables SUM()
    const totalBill = typeof order.totalAmount === 'number' ? order.totalAmount : 0;

    return [
      escapeCsvField(tokenStr),
      escapeCsvField(dateTimeStr),
      escapeCsvField(orderTypeDisplay),
      escapeCsvField(customerName),
      phoneStr,
      dishesCell,
      escapeCsvField(paymentMode),
      escapeCsvField(paymentStatus),
      upiAmount,
      cashAmount,
      totalBill,
    ].join(',');
  });

  return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
};

/**
 * Generates formatted HTML for a Landscape A4 PDF Report
 */
export const generatePdfHtmlFromOrders = (orders: Order[], periodLabel: string): string => {
  let totalUpi = 0;
  let totalCash = 0;
  let totalRevenue = 0;

  const rowsHtml = orders.map((order) => {
    let tokenStr = order.token ? order.token.trim() : '';
    if (tokenStr && !tokenStr.startsWith('#')) {
      tokenStr = `#${tokenStr}`;
    }
    const dateTimeStr = formatDateTimeDDMMYYYY(order.timestamp);
    const orderTypeDisplay =
      order.orderType === 'Take Away' || order.orderType === 'Parcel'
        ? 'Parcel'
        : order.orderType || 'Dine-in';
    const customerName = order.customerName?.trim() || 'Walk-in';
    const cleanPhone = order.customerPhone ? order.customerPhone.replace(/\D/g, '') : '';
    const phoneDisplay = cleanPhone || '-';

    const dishesHtml = order.items
      .map((item) => {
        const linePrice = item.price * item.quantity;
        let line = `${item.quantity}x ${item.name} (₹${linePrice})`;
        if (item.status === 'cancelled') {
          line += ' [Cancelled]';
        }
        return escapeHtml(line);
      })
      .join('<br/>');

    let upiAmount = 0;
    let cashAmount = 0;
    if (Array.isArray(order.payments) && order.payments.length > 0) {
      upiAmount = order.payments
        .filter((p) => p.method === 'UPI')
        .reduce((s, p) => s + p.amount, 0);
      cashAmount = order.payments
        .filter((p) => p.method === 'Cash')
        .reduce((s, p) => s + p.amount, 0);
    } else if (isOrderSettledPaid(order)) {
      const total = typeof order.totalAmount === 'number' ? order.totalAmount : 0;
      if (order.paymentMethod === 'UPI') {
        upiAmount = total;
      } else if (order.paymentMethod === 'Cash') {
        cashAmount = total;
      } else if (order.paymentMethod === 'UPI + Cash' || order.paymentMethod === 'Split') {
        upiAmount = typeof order.upiPaid === 'number' ? order.upiPaid : (typeof order.amountPaid === 'number' ? order.amountPaid : total);
        cashAmount = typeof order.cashPaid === 'number' ? order.cashPaid : 0;
      }
    }

    let paymentMode = order.paymentMethod || (isOrderSettledPaid(order) ? 'Cash' : 'Pending');
    if (upiAmount > 0 && cashAmount > 0) {
      paymentMode = 'UPI + Cash';
    } else if (upiAmount > 0) {
      paymentMode = 'UPI';
    } else if (cashAmount > 0) {
      paymentMode = 'Cash';
    }

    const totalBill = typeof order.totalAmount === 'number' ? order.totalAmount : 0;

    totalUpi += upiAmount;
    totalCash += cashAmount;
    totalRevenue += totalBill;

    let badgeClass = 'payment-pending';
    if (paymentMode === 'UPI') badgeClass = 'payment-upi';
    else if (paymentMode === 'Cash') badgeClass = 'payment-cash';
    else if (paymentMode === 'UPI + Cash') badgeClass = 'payment-split';

    return `
      <tr>
        <td class="center"><span class="token-badge">${tokenStr}</span></td>
        <td class="nowrap">
          <div>${dateTimeStr}</div>
          <span style="display: inline-block; margin-top: 3px; padding: 1px 6px; font-size: 8px; font-weight: 700; border-radius: 3px; background: #EDF2EC; color: #0D381E; border: 1px solid #C8D9CB;">${escapeHtml(orderTypeDisplay)}</span>
        </td>
        <td><strong>${escapeHtml(customerName)}</strong></td>
        <td class="center nowrap">${phoneDisplay}</td>
        <td class="dish-col">${dishesHtml}</td>
        <td class="center"><span class="badge ${badgeClass}">${paymentMode}</span></td>
        <td class="right">${upiAmount > 0 ? '₹' + upiAmount.toLocaleString('en-IN') : '₹0'}</td>
        <td class="right">${cashAmount > 0 ? '₹' + cashAmount.toLocaleString('en-IN') : '₹0'}</td>
        <td class="right"><strong>₹${totalBill.toLocaleString('en-IN')}</strong></td>
      </tr>
    `;
  }).join('');

  const nowFormatted = formatDateTimeDDMMYYYY(new Date());

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Kōji Sales Report - ${escapeHtml(periodLabel)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 0;
      color: #1A201C;
      background: #FFFFFF;
      font-size: 10px;
    }
    .header-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2.5px solid #0D381E;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .brand-group h1 {
      font-size: 26px;
      font-weight: 900;
      letter-spacing: 4px;
      color: #0D381E;
      margin: 0;
      line-height: 1;
    }
    .brand-group p {
      font-size: 11px;
      color: #5C7063;
      margin: 4px 0 0 0;
      text-transform: uppercase;
      letter-spacing: 1.5px;
      font-weight: 600;
    }
    .report-meta {
      text-align: right;
    }
    .report-meta .period-tag {
      font-size: 13px;
      font-weight: 700;
      color: #0D381E;
      margin: 0 0 3px 0;
    }
    .report-meta .gen-time {
      font-size: 10px;
      color: #8C9E91;
      margin: 0;
    }
    .summary-boxes {
      display: flex;
      gap: 12px;
      margin-bottom: 14px;
    }
    .summary-card {
      flex: 1;
      background: #F8F9F5;
      border: 1.2px solid #C8D9CB;
      border-radius: 8px;
      padding: 8px 12px;
      text-align: center;
    }
    .summary-card.highlight {
      background: #EDF2EC;
      border-color: #0D381E;
    }
    .summary-title {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: #5C7063;
      margin-bottom: 2px;
    }
    .summary-value {
      font-size: 17px;
      font-weight: 800;
      color: #0D381E;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
    }
    th {
      background-color: #0D381E;
      color: #FFFFFF;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border: 1px solid #0D381E;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-size: 9px;
    }
    th.right, td.right { text-align: right; }
    th.center, td.center { text-align: center; }
    td {
      padding: 6px 8px;
      border: 1px solid #DDE6DF;
      color: #1A201C;
      vertical-align: top;
    }
    tr:nth-child(even) td {
      background-color: #F8F9F5;
    }
    tr.totals-row td {
      background-color: #EDF2EC;
      font-weight: 800;
      color: #0D381E;
      border-top: 2px solid #0D381E;
      font-size: 10.5px;
    }
    .token-badge {
      display: inline-block;
      background: #FBF4EB;
      border: 1px solid #E5C39E;
      color: #D78B30;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 9.5px;
    }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 8.5px;
      font-weight: 700;
    }
    .payment-upi { background: #E8F5E9; color: #1B5E20; }
    .payment-cash { background: #E3F2FD; color: #0D47A1; }
    .payment-split { background: #FFF3E0; color: #E65100; }
    .payment-pending { background: #FFEBEE; color: #B71C1C; }
    .dish-col {
      max-width: 320px;
      line-height: 1.5;
      padding: 8px 10px;
      vertical-align: top;
      color: #2D3748;
    }
    .nowrap {
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <div class="header-bar">
    <div class="brand-group">
      <h1>K Ō J I</h1>
      <p>Asian Crafted Fusion — Sales & Orders Report</p>
    </div>
    <div class="report-meta">
      <div class="period-tag">Period: ${escapeHtml(periodLabel)}</div>
      <div class="gen-time">Generated on: ${nowFormatted}</div>
    </div>
  </div>

  <div class="summary-boxes">
    <div class="summary-card">
      <div class="summary-title">Total Orders</div>
      <div class="summary-value">${orders.length}</div>
    </div>
    <div class="summary-card">
      <div class="summary-title">UPI Revenue</div>
      <div class="summary-value">₹${totalUpi.toLocaleString('en-IN')}</div>
    </div>
    <div class="summary-card">
      <div class="summary-title">Cash Revenue</div>
      <div class="summary-value">₹${totalCash.toLocaleString('en-IN')}</div>
    </div>
    <div class="summary-card highlight">
      <div class="summary-title">Total Revenue</div>
      <div class="summary-value">₹${totalRevenue.toLocaleString('en-IN')}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center" style="width: 55px;">Token</th>
        <th style="width: 130px;">Date & Time</th>
        <th style="width: 110px;">Customer</th>
        <th class="center" style="width: 90px;">Phone</th>
        <th>Dishes Ordered</th>
        <th class="center" style="width: 85px;">Payment Mode</th>
        <th class="right" style="width: 75px;">UPI (₹)</th>
        <th class="right" style="width: 75px;">Cash (₹)</th>
        <th class="right" style="width: 85px;">Total (₹)</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="totals-row">
        <td colspan="6" style="text-align: right; padding-right: 14px;">GRAND TOTALS (${orders.length} Orders)</td>
        <td class="right">₹${totalUpi.toLocaleString('en-IN')}</td>
        <td class="right">₹${totalCash.toLocaleString('en-IN')}</td>
        <td class="right">₹${totalRevenue.toLocaleString('en-IN')}</td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
};

/**
 * Filtered Landscape A4 PDF Report Export supporting Today, Last 7 Days, Custom Range, and All Time.
 * Uses expo-print to generate a formatted PDF and expo-sharing to share.
 */
export const exportOrdersReportPdf = async (
  rangeOption: DateRangeOption,
  customStart?: Date,
  customEnd?: Date
): Promise<void> => {
  const allOrders = await getOrders();
  if (allOrders.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const { filtered, startFormatted, endFormatted } = filterOrdersForExport(
    allOrders,
    rangeOption,
    customStart,
    customEnd
  );

  if (filtered.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const periodLabel = rangeOption === 'all'
    ? 'All Time'
    : `${startFormatted} to ${endFormatted}`;

  const html = generatePdfHtmlFromOrders(filtered, periodLabel);

  const { base64 } = await Print.printToFileAsync({
    html,
    width: 842,
    height: 595,
    base64: true,
  });

  if (!base64) {
    throw new Error('Failed to generate PDF data');
  }

  const dateLabel = rangeOption === 'all'
    ? 'all-time'
    : `${startFormatted}-to-${endFormatted}`;

  const docDir = FileSystem.documentDirectory || FileSystem.cacheDirectory || '';
  const fileUri = `${docDir}koji-sales-report-${dateLabel}.pdf`;

  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Export Kōji Sales Report',
    UTI: 'com.adobe.pdf',
  });
};

/**
 * Filtered CSV Report Export supporting Today, Last 7 Days, Custom Range, and All Time.
 * Generates an RFC 4180 compliant CSV file with UTF-8 BOM encoding and Excel formula-safe phone numbers.
 * Saves file named `koji-report-[startDate]-to-[endDate].csv`.
 */
export const exportOrdersReport = async (
  rangeOption: DateRangeOption,
  customStart?: Date,
  customEnd?: Date
): Promise<void> => {
  const allOrders = await getOrders();
  if (allOrders.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const { filtered, startFormatted, endFormatted } = filterOrdersForExport(
    allOrders,
    rangeOption,
    customStart,
    customEnd
  );

  if (filtered.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const fileName = `koji-report-${startFormatted}-to-${endFormatted}.csv`;
  const fileContent = generateCsvFromOrders(filtered);

  const cacheDir = FileSystem.cacheDirectory || '';
  const fileUri = `${cacheDir}${fileName}`;

  await FileSystem.writeAsStringAsync(fileUri, fileContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'text/csv',
    dialogTitle: `Export Kōji Report (${startFormatted} to ${endFormatted})`,
    UTI: 'public.comma-separated-values-text',
  });
};

/**
 * Backward compatibility alias for exportOrdersReport
 */
export const exportOrdersReportCsv = exportOrdersReport;


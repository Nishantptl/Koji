export const STORAGE_KEY = 'koji_orders_cache';
export const MENU_STORAGE_KEY = 'koji_menu_cache';
export const MENU_ORDER_NORMALIZED_KEY = '@koji_menu_order_normalized_v1';
export const PAYMENT_QR_STORAGE_KEY = '@koji_payment_qr';
export const UPI_CONFIG_STORAGE_KEY = '@koji_upi_config';
export const LAST_ACTIVE_DATE_KEY = '@koji_last_active_date';
export const CONTACT_SYNC_ACCOUNT_KEY = '@koji_contact_sync_account';
export const HOLIDAY_SENT_STORAGE_PREFIX = '@koji_holiday_sent_';
export const SUSHI_WAIT_OFFSET_KEY = '@koji_sushi_wait_offset';
export const KITCHEN_WAIT_OFFSET_KEY = '@koji_kitchen_wait_offset';

// ==========================================
// DATE & TIME HELPERS
// ==========================================

export const isOrderFromToday = (timestamp: string): boolean => {
  try {
    const orderDate = new Date(timestamp);
    if (isNaN(orderDate.getTime())) return false;
    const now = new Date();
    return (
      orderDate.getFullYear() === now.getFullYear() &&
      orderDate.getMonth() === now.getMonth() &&
      orderDate.getDate() === now.getDate()
    );
  } catch {
    return false;
  }
};

export const formatTime = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${minStr} ${ampm}`;
  } catch {
    return 'Just now';
  }
};

export const formatDate = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  } catch {
    return '';
  }
};

export const formatDateYYYYMMDD = (date: Date = new Date()): string => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

export const formatDateClean = (dateInput: Date | string = new Date()): string => {
  try {
    const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const dd = String(d.getDate()).padStart(2, '0');
    const mmm = months[d.getMonth()];
    const yyyy = d.getFullYear();
    return `${dd} ${mmm} ${yyyy}`;
  } catch {
    return '';
  }
};

/**
 * Formats date and time strictly as "DD-MM-YYYY hh:mm A" for clean Excel & PDF tables
 */
export const formatDateTimeDDMMYYYY = (isoString: string | Date): string => {
  try {
    const d = typeof isoString === 'string' ? new Date(isoString) : isoString;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const hh = String(hours).padStart(2, '0');
    const minStr = String(minutes).padStart(2, '0');
    return `${dd}-${mm}-${yyyy} ${hh}:${minStr} ${ampm}`;
  } catch {
    return '';
  }
};


/**
 * Formats an INR amount with commas (e.g. ₹1,299).
 */
export const formatCurrency = (amount: number): string => {
  return `₹${(amount || 0).toLocaleString('en-IN')}`;
};


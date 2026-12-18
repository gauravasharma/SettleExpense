// Display currency for the signed-in user. Amounts are stored as plain numbers;
// the currency only decides how they are shown and which payment methods are offered.
export const CURRENCIES = {
  USD: {
    code: 'USD',
    locale: 'en-US',
    symbol: '$',
    label: 'US Dollar',
    country: 'United States',
    methods: ['Cash', 'Venmo', 'PayPal', 'Zelle', 'Bank transfer', 'Other'],
    otherHint: 'e.g. Cash App, check'
  },
  INR: {
    code: 'INR',
    locale: 'en-IN',
    symbol: '₹',
    label: 'Indian Rupee',
    country: 'India',
    methods: ['UPI', 'Cash', 'Google Pay', 'PhonePe', 'Paytm', 'Bank transfer', 'Other'],
    otherHint: 'e.g. Amazon Pay, cheque'
  }
};

export const DEFAULT_CURRENCY = 'USD';

export const getCurrency = (code) => CURRENCIES[code] || CURRENCIES[DEFAULT_CURRENCY];

// India has a single time zone, so the browser's zone is a reliable, private signal
// (no IP lookup). Everything else falls back to USD.
export const detectCurrency = () => {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta') return 'INR';
  } catch (e) {
    // Older browsers without Intl time zone support
  }
  return DEFAULT_CURRENCY;
};

// A group's currency is fixed when it is created (the creator's currency).
// Groups made before currencies existed were all entered in dollars.
export const groupCurrency = (group) => (CURRENCIES[group?.currency] ? group.currency : DEFAULT_CURRENCY);

// $1,234.50 / ₹1,23,450.00
export const formatMoney = (n, code) => {
  const c = getCurrency(code);
  return (Number(n) || 0).toLocaleString(c.locale, { style: 'currency', currency: c.code });
};

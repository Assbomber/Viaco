import type { CurrencyCode } from "../types";

/** Currencies the API accepts (trip.SupportedCurrencies), in dropdown order. */
export const CURRENCIES: Array<{ code: CurrencyCode; symbol: string; name: string }> = [
  { code: "INR", symbol: "₹", name: "Indian Rupee" },
  { code: "USD", symbol: "$", name: "US Dollar" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "GBP", symbol: "£", name: "British Pound" },
  { code: "AED", symbol: "د.إ", name: "UAE Dirham" },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar" },
  { code: "THB", symbol: "฿", name: "Thai Baht" },
  { code: "JPY", symbol: "¥", name: "Japanese Yen" },
  { code: "AUD", symbol: "A$", name: "Australian Dollar" },
  { code: "CAD", symbol: "C$", name: "Canadian Dollar" },
  { code: "IDR", symbol: "Rp", name: "Indonesian Rupiah" },
  { code: "NPR", symbol: "रु", name: "Nepalese Rupee" },
];

/** Currencies with no minor unit (ISO 4217 exponent 0); same rule as the API seed. */
const ZERO_DECIMAL: ReadonlySet<CurrencyCode> = new Set(["JPY"]);

export function minorUnitDigits(currency: CurrencyCode): number {
  return ZERO_DECIMAL.has(currency) ? 0 : 2;
}

export function currencySymbol(currency: CurrencyCode): string {
  return CURRENCIES.find((c) => c.code === currency)?.symbol ?? currency;
}

/** "1800.5" in INR -> 180050 (paise). Returns null for blank or invalid input. */
export function toMinorUnits(amount: string, currency: CurrencyCode): number | null {
  const value = Number(amount);
  if (amount.trim() === "" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 10 ** minorUnitDigits(currency));
}

/** 720000 paise -> "₹7,200 INR" (decimals only when there are any). */
export function formatMinorUnits(minor: number, currency: CurrencyCode): string {
  const digits = minorUnitDigits(currency);
  const major = minor / 10 ** digits;
  const number = major.toLocaleString(undefined, {
    minimumFractionDigits: Number.isInteger(major) ? 0 : digits,
    maximumFractionDigits: digits,
  });
  return `${currencySymbol(currency)}${number} ${currency}`;
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export const formatINR = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "-" : inr.format(Number(v));

export const formatNumber = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "-" : num.format(Number(v));

export const formatPct = (v: number | null | undefined) =>
  v === null || v === undefined ? "-" : `${(v * 100).toFixed(1)}%`;

/** Dates are shown in India time, matching how Nirmaan works. */
export function formatDate(v: string | null | undefined) {
  if (!v) return "-";
  const d = v.length === 10 ? new Date(`${v}T00:00:00+05:30`) : new Date(v);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function formatDateTime(v: string | null | undefined) {
  if (!v) return "-";
  return new Date(v).toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
  });
}

export function daysUntil(date: string | null | undefined) {
  if (!date) return null;
  const today = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  return Math.round((new Date(date).getTime() - today.getTime()) / 86_400_000);
}

/** Plain punctuation for stored or generated text: long dashes read as hyphens, arrows as "to".
 *  Used for Log rows written before migration 011 (the Log can't be edited) and for AI replies. */
export const plainText = (t: string) =>
  t.replace(/\s*\u2192\s*/g, " to ").replace(/\s+[\u2014\u2013]\s+/g, " - ").replace(/[\u2014\u2013]/g, "-");

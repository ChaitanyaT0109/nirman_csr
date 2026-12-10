/**
 * Spots personal contact and ID numbers in free text, so they never reach a donor, the AI or the
 * database: Indian mobile numbers however they are written ("98765 43210", "+91-98765-43210",
 * "(+91) 98765 43210", "09876543210"), Aadhaar-style 12-digit IDs and email addresses.
 * Pure functions: the browser uses them on forms and the server uses them again.
 */

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const AADHAAR = /\b\d{4}[ \t-]?\d{4}[ \t-]?\d{4}\b/g;
// A run of digits split only by spaces, hyphens, dots or brackets (a phone number is one of these).
const DIGIT_RUN = /[+(]*\d[\d \t().-]*\d/g;
const PREFIX = /^(?:0|91|091|0091)$/;

/** Does this run of digit groups contain a 10-digit Indian mobile number, with or without +91 or 0? */
function hasMobile(run: string): boolean {
  const groups = run.split(/\D+/).filter(Boolean);
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j <= groups.length; j++) {
      let g = groups.slice(i, j);
      if (g.length > 1 && PREFIX.test(g[0])) g = g.slice(1);
      // Phone groups are 3+ digits; this keeps lists like "65 70 75 80 85" from looking like a number
      if (g.length > 1 && g.some((x) => x.length < 3)) continue;
      let d = g.join("");
      if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
      else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
      if (/^[6-9]\d{9}$/.test(d)) return true;
    }
  }
  return false;
}

/** True when the text contains a phone number, an Aadhaar-style ID or an email address. */
export function hasPersonalData(text: string): boolean {
  if (!text) return false;
  if (new RegExp(EMAIL.source).test(text) || new RegExp(AADHAAR.source).test(text)) return true;
  for (const m of text.matchAll(DIGIT_RUN)) if (hasMobile(m[0])) return true;
  return false;
}

/** The same text with every phone number, Aadhaar-style ID and email address replaced by "[removed]". */
export function redactPersonalData(text: string): string {
  return text
    .replace(EMAIL, "[removed]")
    .replace(AADHAAR, "[removed]")
    .replace(DIGIT_RUN, (run) => (hasMobile(run) ? "[removed]" : run));
}

export const PERSONAL_DATA_MESSAGE = "Remove phone numbers, ID numbers and email addresses first.";

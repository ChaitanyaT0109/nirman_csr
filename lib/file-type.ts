/** File types accepted for evidence and log attachments (also the file picker's accept list). */
export const ALLOWED_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type AllowedFileType = (typeof ALLOWED_FILE_TYPES)[number];

/** Identifies a file from its first bytes, not its name. Returns null for anything not allowed. */
export async function sniffFileType(file: Blob): Promise<AllowedFileType | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG" && b[4] === 0x0d && b[5] === 0x0a) return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/** A mailto: link that opens a draft in the person's own mail app (nothing is sent by Nirmaan CSR). */
export function mailtoLink({ to, subject, body }: { to?: string | null; subject: string; body: string }) {
  const q = new URLSearchParams({ subject, body }).toString().replace(/\+/g, "%20");
  return `mailto:${to ? encodeURIComponent(to) : ""}?${q}`;
}

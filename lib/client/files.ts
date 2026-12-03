// What may go in the client vault. The file's own bytes decide its type; the name and the
// browser's claim are never trusted. Pure, so it can be tested.

export const MAX_FILE = 25 * 1024 * 1024;
export const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.xlsx,.pptx";
export const FILE_HELP = "PDF, photo, or a Word, Excel or PowerPoint file. Up to 25 MB.";

export const CATEGORIES = [
  { value: "statements", label: "Statements" },
  { value: "taxes", label: "Taxes" },
  { value: "insurance", label: "Insurance" },
  { value: "estate", label: "Estate" },
  { value: "plan", label: "Plan" },
  { value: "other", label: "Other" },
] as const;
export const isCategory = (v: unknown): v is string => CATEGORIES.some((c) => c.value === v);
export const categoryLabel = (v: string) => CATEGORIES.find((c) => c.value === v)?.label ?? "Other";

const OOXML = "application/vnd.openxmlformats-officedocument.";
export type Checked = { ok: true; ext: string; mime: string } | { ok: false; error: string };

export function checkFile(bytes: Uint8Array): Checked {
  if (!bytes.length) return { ok: false, error: "That file is empty." };
  if (bytes.length > MAX_FILE) return { ok: false, error: "That file is over 25 MB." };
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 5) === "%PDF-") return { ok: true, ext: "pdf", mime: "application/pdf" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ok: true, ext: "jpg", mime: "image/jpeg" };
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return { ok: true, ext: "png", mime: "image/png" };
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return { ok: true, ext: "webp", mime: "image/webp" };
  if (text(4, 8) === "ftyp" && ["heic", "heix", "mif1", "msf1"].includes(text(8, 12))) return { ok: true, ext: "heic", mime: "image/heic" };
  if (text(0, 4) === "PK\x03\x04") return office(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11) return { ok: false, error: "Please save this as a PDF or a newer Office file, then try again." };
  return { ok: false, error: `We can't take that kind of file. Use one of these: ${FILE_HELP}` };
}

/** Modern Office files are zips. Read the list of names inside, and refuse any with macros. */
function office(bytes: Uint8Array): Checked {
  const bad: Checked = { ok: false, error: "We can't take that kind of file. Try a PDF." };
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) return bad;
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) return bad;
    const len = v.getUint16(at + 28, true);
    names.push(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + len)).toLowerCase());
    at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  if (!names.includes("[content_types].xml")) return bad;
  if (names.some((x) => /vbaproject|\/activex\/|\/embeddings\/.*\.(bin|exe)$/.test(x))) return { ok: false, error: "That file has macros or hidden parts. Please save it as a PDF and try again." };
  if (names.includes("word/document.xml")) return { ok: true, ext: "docx", mime: `${OOXML}wordprocessingml.document` };
  if (names.includes("xl/workbook.xml")) return { ok: true, ext: "xlsx", mime: `${OOXML}spreadsheetml.sheet` };
  if (names.includes("ppt/presentation.xml")) return { ok: true, ext: "pptx", mime: `${OOXML}presentationml.presentation` };
  return bad;
}

/** A safe display name that always ends in the real type. */
export function cleanName(name: string, ext: string) {
  const base = name.replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩"*:<>?/\\|]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 120);
  return `${base || "File"}.${ext}`;
}
export const titleOf = (fileName: string) => fileName.replace(/\.[a-z0-9]{1,8}$/i, "");
export const fileSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

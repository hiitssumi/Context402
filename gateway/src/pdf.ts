import { extractText, getDocumentProxy } from "unpdf";

/** A PDF upload the Owner must fix; its message is safe to show the caller. */
export class PdfError extends Error {}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** pdfjs errors that mean the file itself is bad; anything else is our bug (500). */
const UNREADABLE = new Set(["InvalidPDFException", "PasswordException", "FormatError"]);

/** Decodes a base64 PDF (line wraps allowed) and returns its text, pages joined by blank lines. */
export async function extractPdfText(base64: string): Promise<string> {
  const clean = base64.replace(/\s+/g, "");
  if (clean.length % 4 !== 0 || !BASE64.test(clean)) throw new PdfError("pdf must be base64");
  const bytes = new Uint8Array(Buffer.from(clean, "base64"));
  // The PDF spec allows the header anywhere in the first 1024 bytes.
  if (!Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-")) throw new PdfError("file is not a PDF");

  let pages: string[];
  try {
    const doc = await getDocumentProxy(bytes, { verbosity: 0 });
    ({ text: pages } = await extractText(doc, { mergePages: false }));
  } catch (err) {
    if (err instanceof Error && UNREADABLE.has(err.name)) throw new PdfError("could not read PDF (corrupt or encrypted)");
    throw err;
  }
  const text = pages.map((p) => p.trim()).filter(Boolean).join("\n\n");
  if (!text) throw new PdfError("PDF has no extractable text (scanned images are not supported)");
  return text;
}

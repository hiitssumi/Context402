import { extractText, getDocumentProxy } from "unpdf";

/** A PDF upload the Owner must fix; its message is safe to show the caller. */
export class PdfError extends Error {}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decodes a base64 PDF and returns its text, pages joined by blank lines. */
export async function extractPdfText(base64: string): Promise<string> {
  if (base64.length % 4 !== 0 || !BASE64.test(base64)) throw new PdfError("pdf must be base64");
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new PdfError("file is not a PDF");

  let pages: string[];
  try {
    ({ text: pages } = await extractText(await getDocumentProxy(bytes), { mergePages: false }));
  } catch {
    throw new PdfError("could not read PDF (corrupt or encrypted)");
  }
  const text = pages.map((p) => p.trim()).filter(Boolean).join("\n\n");
  if (!text) throw new PdfError("PDF has no extractable text (scanned images are not supported)");
  return text;
}

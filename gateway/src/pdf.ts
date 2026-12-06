import { extractText, getDocumentProxy } from "unpdf";
import { ImportError } from "./import-error.js";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** pdfjs errors that mean the file itself is bad; anything else is our bug (500). */
const UNREADABLE = new Set(["InvalidPDFException", "PasswordException", "FormatError"]);

/** Decodes a base64 PDF (line wraps allowed) and returns its text, pages joined by blank lines. */
export async function extractPdfText(base64: string): Promise<string> {
  const clean = base64.replace(/\s+/g, "");
  if (clean.length % 4 !== 0 || !BASE64.test(clean)) throw new ImportError("pdf must be base64");
  return extractPdfTextFromBytes(Buffer.from(clean, "base64"));
}

/** Text of a PDF's bytes, pages joined by blank lines. */
export async function extractPdfTextFromBytes(buf: Buffer): Promise<string> {
  // The PDF spec allows the header anywhere in the first 1024 bytes.
  if (!buf.subarray(0, 1024).includes("%PDF-")) throw new ImportError("file is not a PDF");

  let pages: string[];
  // pdfjs refuses Buffer and detaches the bytes it gets, so give it its own copy
  // (a view could detach Node's shared Buffer pool).
  const doc = await getDocumentProxy(new Uint8Array(buf), { verbosity: 0 }).catch(unreadable);
  try {
    ({ text: pages } = await extractText(doc, { mergePages: false }).catch(unreadable));
  } finally {
    await doc.loadingTask.destroy();
  }
  const text = pages.map((p) => p.trim()).filter(Boolean).join("\n\n");
  if (!text) throw new ImportError("PDF has no extractable text (scanned images are not supported)");
  return text;
}

function unreadable(err: unknown): never {
  if (err instanceof Error && UNREADABLE.has(err.name)) throw new ImportError("could not read PDF (corrupt or encrypted)");
  throw err;
}

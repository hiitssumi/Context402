import { Router, type Request, type Response } from "express";
import { isAddressEqual } from "viem";
import type { Deps, DriveFile, NewSlice, SliceSource, SliceUpdate, Visibility } from "./adapters/types.js";
import { parseEnsName } from "./ens-name.js";
import { ImportError } from "./import-error.js";
import { extractPdfText, extractPdfTextFromBytes } from "./pdf.js";
import { requireEvmSignature } from "./signing.js";

/** Owner routes: signed by the Owner wallet that holds the ENS name (ADR-0004). */
export function ownerRoutes(deps: Deps, now: () => number) {
  const router = Router();
  const signed = requireEvmSignature(now);

  /** True if the request signer holds `ens`; otherwise sends 403. */
  async function signerOwns(ens: string, res: Response): Promise<boolean> {
    const owner = await deps.ens.getOwnerAddress(ens);
    if (owner && isAddressEqual(owner, res.locals.signer)) return true;
    res.status(403).json({ error: `signer does not hold ${ens}` });
    return false;
  }

  /** The normalized `:ens` param if the signer holds it; otherwise sends 400/403 and returns null. */
  async function ownedEns(req: Request, res: Response): Promise<string | null> {
    const ens = parseEnsName(req.params.ens as string);
    if (!ens) {
      res.status(400).json({ error: "invalid ENS name" });
      return null;
    }
    return (await signerOwns(ens, res)) ? ens : null;
  }

  /** The Owner's Notion token, opened from its sealed form (ADR-0008). */
  async function notionToken(ens: string): Promise<string> {
    const sealed = await deps.chunkService.getNotionToken(ens);
    if (!sealed) throw new ImportError("connect Notion first (PUT /v1/owners/:ens/notion)");
    try {
      return deps.secrets.open(sealed);
    } catch {
      // SECRETS_KEY changed or lost (ADR-0008): the Owner must reconnect.
      throw new ImportError("stored Notion token is unreadable; reconnect Notion (PUT /v1/owners/:ens/notion)");
    }
  }

  // Owner dashboard: every Slice of the Owner, Private and Published (the Owner's own view).
  router.get("/v1/owners/:ens/slices", signed, async (req, res) => {
    const ens = await ownedEns(req, res);
    if (!ens) return;
    const slices = (await deps.chunkService.listSlices(ens)).map(
      ({ id, title, tags, visibility, source, sourceUrl, sourceUpdatedAt, demo }) => ({
        id,
        title,
        tags,
        visibility,
        source,
        sourceUrl,
        sourceUpdatedAt,
        demo,
      }),
    );
    res.json({ slices });
  });

  // Paste or PDF import: `text` (text/markdown) or `pdf` (base64) becomes a Slice.
  router.post("/v1/owners/:ens/slices", signed, async (req, res) => {
    const ens = await ownedEns(req, res);
    if (!ens) return;

    const body = req.body ?? {};
    const errors = [
      ...validateUpdate(body),
      ...(nonEmptyString(body.title) ? [] : ["title required"]),
      ...((body.text === undefined) !== (body.pdf === undefined) ? [] : ["send exactly one of text or pdf"]),
      ...(body.text === undefined || nonEmptyString(body.text) ? [] : ["text must be a non-empty string"]),
      ...(body.pdf === undefined || nonEmptyString(body.pdf) ? [] : ["pdf must be a non-empty string"]),
      ...(body.demo === undefined || typeof body.demo === "boolean" ? [] : ["demo must be boolean"]),
    ];
    if (errors.length) return void res.status(400).json({ error: errors.join("; ") });

    const source: SliceSource = body.pdf === undefined ? "paste" : "pdf";
    const text: string = source === "pdf" ? await extractPdfText(body.pdf) : body.text;

    const slice: NewSlice = {
      owner: ens,
      title: body.title.trim(),
      text,
      ...ownerSliceFields(body),
      source,
      sourceUrl: null,
      sourceUpdatedAt: body.sourceUpdatedAt ?? null,
      demo: body.demo ?? false,
    };
    res.status(201).json(await deps.chunkService.createSlice(slice));
  });

  // Connect Notion: the integration token is checked, sealed, and stored; never returned.
  router.put("/v1/owners/:ens/notion", signed, async (req, res) => {
    const ens = await ownedEns(req, res);
    if (!ens) return;
    if (!nonEmptyString(req.body?.token)) return void res.status(400).json({ error: "token required" });
    const token = req.body.token.trim();
    await deps.notion.checkToken(token);
    await deps.chunkService.setNotionToken(ens, deps.secrets.seal(token));
    res.status(204).end();
  });

  router.get("/v1/owners/:ens/notion/pages", signed, async (req, res) => {
    const ens = await ownedEns(req, res);
    if (!ens) return;
    res.json({ pages: await deps.notion.listPages(await notionToken(ens)) });
  });

  // Notion import: each selected page becomes a Slice whose source is the page.
  router.post("/v1/owners/:ens/import/notion", signed, async (req, res) => {
    const ens = await ownedEns(req, res);
    if (!ens) return;

    const body = req.body ?? {};
    const { pageIds } = body;
    const errors = [
      ...validateUpdate(body),
      ...(validPageIds(pageIds) ? [] : [`pageIds must be 1..${MAX_NOTION_PAGES} page ids`]),
    ];
    if (errors.length) return void res.status(400).json({ error: errors.join("; ") });

    // Fetch every page (one at a time: Notion allows ~3 requests/s) before storing any,
    // so a bad selection imports nothing. A storage failure part-way (e.g. embeddings 502)
    // keeps the Slices already stored (there is no rollback).
    const token = await notionToken(ens);
    const pages = [];
    for (const id of pageIds) {
      const page = await deps.notion.getPage(token, id);
      if (!page) throw new ImportError(`page ${id} is not shared with the Notion integration`);
      if (!page.markdown.trim()) throw new ImportError(`page "${page.title}" has no text`);
      pages.push(page);
    }

    const slices = [];
    for (const page of pages) {
      slices.push(
        await deps.chunkService.createSlice({
          owner: ens,
          title: page.title,
          text: page.markdown,
          ...ownerSliceFields(body),
          source: "notion",
          sourceUrl: page.url,
          sourceUpdatedAt: body.sourceUpdatedAt ?? page.lastEditedTime,
          demo: false,
        }),
      );
    }
    res.status(201).json({ slices });
  });

  router.patch("/v1/slices/:id", signed, async (req, res) => {
    const slice = await deps.chunkService.getSlice(req.params.id as string);
    if (!slice) return void res.status(404).json({ error: "slice not found" });
    if (!(await signerOwns(slice.owner, res))) return;

    const body = req.body ?? {};
    const errors = validateUpdate(body);
    if (errors.length) return void res.status(400).json({ error: errors.join("; ") });

    const update: SliceUpdate = {};
    if (body.tags !== undefined) update.tags = body.tags;
    if (body.visibility !== undefined) update.visibility = body.visibility;
    if (body.sourceUpdatedAt !== undefined) update.sourceUpdatedAt = body.sourceUpdatedAt;
    const updated = await deps.chunkService.updateSlice(slice.id, update);
    if (!updated) return void res.status(404).json({ error: "slice not found" });
    res.json(updated);
  });

  // Drive import: a file shared with anyone with the link becomes a Slice (no OAuth).
  router.post("/v1/owners/:ens/import/drive", signed, async (req, res) => {
    const ens = await ownedEns(req, res);
    if (!ens) return;

    const body = req.body ?? {};
    const errors = [
      ...validateUpdate(body),
      ...(nonEmptyString(body.link) ? [] : ["link required"]),
      ...(body.title === undefined || nonEmptyString(body.title) ? [] : ["title must be a non-empty string"]),
    ];
    if (errors.length) return void res.status(400).json({ error: errors.join("; ") });

    const file = await deps.drive.fetchFile(body.link.trim());
    const text = await driveFileText(file);
    res.status(201).json(
      await deps.chunkService.createSlice({
        owner: ens,
        title: body.title?.trim() ?? file.name,
        text,
        ...ownerSliceFields(body),
        source: "drive",
        sourceUrl: file.url,
        sourceUpdatedAt: body.sourceUpdatedAt ?? null,
        demo: false,
      }),
    );
  });

  return router;
}

/** Text of a Drive file: a Google Doc (exported as text), a text file, or a PDF. */
async function driveFileText(file: DriveFile): Promise<string> {
  let text: string;
  if (file.mimeType === "application/pdf") text = await extractPdfTextFromBytes(file.bytes);
  else if (file.mimeType.startsWith("text/")) text = file.bytes.toString("utf8").replace(/^\uFEFF/, ""); // Docs exports start with a BOM
  else throw new ImportError(`file type ${file.mimeType} is not supported (Google Docs, text, or PDF only)`);
  if (!text.trim()) throw new ImportError(`"${file.name}" is empty`);
  return text;
}

/** Most Notion pages one import may take (each is embedded on the request path). */
const MAX_NOTION_PAGES = 20;

function validPageIds(v: unknown): v is string[] {
  return Array.isArray(v) && v.length > 0 && v.length <= MAX_NOTION_PAGES && v.every(nonEmptyString);
}

/** The Owner-set Slice fields every import takes, with their defaults (validated by validateUpdate). */
function ownerSliceFields(body: Record<string, unknown>): Pick<NewSlice, "tags" | "visibility"> {
  return { tags: (body.tags as string[]) ?? [], visibility: (body.visibility as Visibility) ?? "private" };
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** Validates the editable Slice fields (tags, visibility, sourceUpdatedAt) when present. */
function validateUpdate(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (body.tags !== undefined && !(Array.isArray(body.tags) && body.tags.every((t) => typeof t === "string"))) {
    errors.push("tags must be an array of strings");
  }
  if (body.visibility !== undefined && body.visibility !== "private" && body.visibility !== "published") {
    errors.push("visibility must be private or published");
  }
  const date = body.sourceUpdatedAt;
  if (date !== undefined && !(typeof date === "string" && RFC3339.test(date) && !Number.isNaN(Date.parse(date)))) {
    errors.push("sourceUpdatedAt must be an RFC 3339 timestamp");
  }
  return errors;
}

import { Router, type Response } from "express";
import { isAddressEqual } from "viem";
import { normalize } from "viem/ens";
import type { Deps, NewSlice, SliceSource, SliceUpdate } from "./adapters/types.js";
import { extractPdfText, PdfError } from "./pdf.js";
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

  // Paste or PDF import: `text` (text/markdown) or `pdf` (base64) becomes a Slice.
  router.post("/v1/owners/:ens/slices", signed, async (req, res) => {
    let ens: string;
    try {
      ens = normalize(req.params.ens as string);
    } catch {
      return void res.status(400).json({ error: "invalid ENS name" });
    }
    if (!(await signerOwns(ens, res))) return;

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
    let text: string = body.text;
    if (source === "pdf") {
      try {
        text = await extractPdfText(body.pdf);
      } catch (err) {
        if (err instanceof PdfError) return void res.status(400).json({ error: err.message });
        throw err;
      }
    }

    const slice: NewSlice = {
      owner: ens,
      title: body.title.trim(),
      text,
      tags: body.tags ?? [],
      visibility: body.visibility ?? "private",
      source,
      sourceUpdatedAt: body.sourceUpdatedAt ?? null,
      demo: body.demo ?? false,
    };
    res.status(201).json(await deps.chunkService.createSlice(slice));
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

  return router;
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

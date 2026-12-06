import { APIErrorCode, APIResponseError } from "@notionhq/client";
import { describe, expect, it } from "vitest";
import { NotionApi } from "../src/adapters/notion.js";
import { ImportError } from "../src/import-error.js";

// The real adapter's mapping from Notion API shapes, with the HTTP client stubbed.

function apiError(code: APIErrorCode, status: number) {
  // Constructor args mirror @notionhq/client's buildRequestError.
  return new (APIResponseError as unknown as new (args: object) => Error)({
    code,
    status,
    message: code,
    headers: new Headers(),
    rawBodyText: "{}",
  });
}

function page(id: string, title: string) {
  return {
    object: "page",
    id,
    url: `https://www.notion.so/${id}`,
    last_edited_time: "2026-12-02T08:30:00.000Z",
    properties: { Name: { type: "title", title: [{ plain_text: title }] }, Tags: { type: "multi_select" } },
  };
}

function stub(overrides: Record<string, unknown> = {}) {
  const client = {
    users: { me: async () => ({}) },
    search: async ({ start_cursor }: { start_cursor?: string }) =>
      start_cursor
        ? { results: [page("p2", "Second")], next_cursor: null }
        : { results: [page("p1", "First"), { object: "page", id: "partial" }], next_cursor: "c2" },
    pages: {
      retrieve: async ({ page_id }: { page_id: string }) => page(page_id, "Travel policy"),
      retrieveMarkdown: async () => ({ markdown: "# Flights\nBook ahead.", truncated: false }),
    },
    ...overrides,
  };
  return new NotionApi(() => client as never);
}

describe("NotionApi", () => {
  it("lists full pages across every search page, with titles from the title property", async () => {
    const pages = await stub().listPages("t");
    expect(pages).toEqual([
      { id: "p1", title: "First", url: "https://www.notion.so/p1", lastEditedTime: "2026-12-02T08:30:00.000Z" },
      { id: "p2", title: "Second", url: "https://www.notion.so/p2", lastEditedTime: "2026-12-02T08:30:00.000Z" },
    ]);
  });

  it("returns a page with its markdown", async () => {
    expect(await stub().getPage("t", "p9")).toMatchObject({ id: "p9", title: "Travel policy", markdown: "# Flights\nBook ahead." });
  });

  it("maps a rejected token to ImportError", async () => {
    const api = stub({ users: { me: async () => Promise.reject(apiError(APIErrorCode.Unauthorized, 401)) } });
    await expect(api.checkToken("bad")).rejects.toBeInstanceOf(ImportError);
  });

  it("returns null for a page the integration cannot see", async () => {
    const missing = async () => Promise.reject(apiError(APIErrorCode.ObjectNotFound, 404));
    const api = stub({ pages: { retrieve: missing, retrieveMarkdown: missing } });
    expect(await api.getPage("t", "nope")).toBeNull();
  });

  it("returns null for a malformed page id", async () => {
    const invalid = async () => Promise.reject(apiError(APIErrorCode.ValidationError, 400));
    expect(await stub({ pages: { retrieve: invalid, retrieveMarkdown: invalid } }).getPage("t", "x")).toBeNull();
  });

  it("refuses a page whose markdown Notion truncated", async () => {
    const api = stub({
      pages: { retrieve: async () => page("big", "Huge"), retrieveMarkdown: async () => ({ markdown: "x", truncated: true }) },
    });
    await expect(api.getPage("t", "big")).rejects.toThrow(/Huge.*too large/);
  });

  it("lets other Notion failures through (500, not a 400)", async () => {
    const api = stub({ users: { me: async () => Promise.reject(apiError(APIErrorCode.InternalServerError, 500)) } });
    await expect(api.checkToken("t")).rejects.not.toBeInstanceOf(ImportError);
  });
});

// Real Notion adapter (@notionhq/client), called with each Owner's integration token.
import { APIErrorCode, Client, isFullPage, isNotionClientError } from "@notionhq/client";
import type { PageObjectResponse } from "@notionhq/client";
import { ImportError } from "../import-error.js";
import type { Notion, NotionPage } from "./types.js";

type NotionClient = Pick<Client, "users" | "search" | "pages">;

const UNSEEN = [APIErrorCode.ObjectNotFound, APIErrorCode.RestrictedResource, APIErrorCode.ValidationError];

export class NotionApi implements Notion {
  constructor(private client: (token: string) => NotionClient = (auth) => new Client({ auth })) {}

  async checkToken(token: string) {
    await this.call(() => this.client(token).users.me({}));
  }

  async listPages(token: string) {
    const api = this.client(token);
    const pages: NotionPage[] = [];
    let cursor: string | undefined;
    do {
      const res = await this.call(() =>
        api.search({ filter: { property: "object", value: "page" }, start_cursor: cursor, page_size: 100 }),
      );
      pages.push(...res.results.filter(isFullPage).map(toNotionPage));
      cursor = res.next_cursor ?? undefined;
    } while (cursor);
    return pages;
  }

  async getPage(token: string, pageId: string) {
    const api = this.client(token);
    const fetched = await this.call(() =>
      Promise.all([api.pages.retrieve({ page_id: pageId }), api.pages.retrieveMarkdown({ page_id: pageId })]),
    ).catch((err) => {
      // Unknown, unshared, or malformed page id: the integration cannot see that page.
      if (isNotionClientError(err) && UNSEEN.includes(err.code as APIErrorCode)) return null;
      throw err;
    });
    if (!fetched || !isFullPage(fetched[0])) return null;
    const [page, md] = fetched;
    if (md.truncated) throw new ImportError(`page "${titleOf(page)}" is too large to import in full`);
    return { ...toNotionPage(page), markdown: md.markdown };
  }

  /** Maps a rejected token to ImportError (400); other Notion failures propagate. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isNotionClientError(err) && err.code === APIErrorCode.Unauthorized) throw new ImportError("Notion rejected the token");
      throw err;
    }
  }
}

function toNotionPage(page: PageObjectResponse): NotionPage {
  return { id: page.id, title: titleOf(page), url: page.url, lastEditedTime: page.last_edited_time };
}

function titleOf(page: PageObjectResponse): string {
  const prop = Object.values(page.properties).find((p) => p.type === "title");
  const title = prop?.type === "title" ? prop.title.map((t) => t.plain_text).join("").trim() : "";
  return title || "Untitled";
}

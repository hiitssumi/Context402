import { describe, expect, it } from "vitest";
import { httpUrl } from "../src/url.js";

describe("httpUrl", () => {
  it.each(["https://www.notion.so/handbook", "http://example.com/a?b=1"])("accepts %s", (raw) => {
    expect(httpUrl(raw)).toBe(new URL(raw).href);
  });

  it.each([
    ["javascript:alert(1)", "javascript:"],
    ["data:text/html,<script>alert(1)</script>", "data:"],
    ["/relative/path", "relative"],
    ["not a url", "invalid"],
    ["", "empty"],
    [null, "null"],
  ])("renders %s as plain text, not a link (%s)", (raw, _label) => {
    expect(httpUrl(raw)).toBeNull();
  });
});

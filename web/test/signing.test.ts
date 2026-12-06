import { createHash } from "node:crypto";
import { verifyMessage, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { canonicalRequest, signRequest } from "../src/signing.js";

const account = privateKeyToAccount(generatePrivateKey());
const NOW_MS = 1_765_000_000_123; // fixed clock
const TS = Math.floor(NOW_MS / 1000);
const PATH = "/v1/owners/demo.context402.eth/slices";

const sha256hex = (text: string) => createHash("sha256").update(text).digest("hex");

const headers = (init: RequestInit) => new Headers(init.headers);

describe("canonicalRequest (ADR-0004)", () => {
  it.each([
    ["GET", PATH, ""],
    ["POST", PATH, JSON.stringify({ title: "Meals", text: "Up to 40 USD" })],
    ["PATCH", "/v1/slices/00000000-0000-0000-0000-000000000000", JSON.stringify({ tags: [] })],
    ["POST", `${PATH}?x=1`, "héllo ✓ 世界"],
  ])("signs `METHOD|path|sha256hex(body)|ts` for %s %s", (method, path, body) => {
    expect(canonicalRequest(method, path, body, TS)).toBe(`${method}|${path}|${sha256hex(body)}|${TS}`);
  });

  it("upper-cases the method", () => {
    expect(canonicalRequest("post", PATH, "", TS)).toBe(`POST|${PATH}|${sha256hex("")}|${TS}`);
  });
});

describe("signRequest", () => {
  it("signs the exact body it sends, and viem verifies the signature", async () => {
    const body = { title: "Meals", text: "up to 40", tags: ["ops"], visibility: "published" };
    const req = await signRequest("https://gateway.example/", "POST", PATH, body, account, NOW_MS);

    expect(req.url).toBe(`https://gateway.example${PATH}`);
    expect(req.init.method).toBe("POST");
    expect(req.init.body).toBe(JSON.stringify(body));
    expect(headers(req.init).get("content-type")).toBe("application/json");
    expect(headers(req.init).get("x-c402-address")).toBe(account.address);
    expect(headers(req.init).get("x-c402-ts")).toBe(String(TS));

    const signature = headers(req.init).get("x-c402-sig") as Hex;
    const message = canonicalRequest("POST", PATH, req.init.body as string, TS);
    expect(req.message).toBe(message);
    expect(await verifyMessage({ address: account.address, message, signature })).toBe(true);
  });

  it("fails verification when the body is changed after signing", async () => {
    const req = await signRequest("http://localhost:8080", "POST", PATH, { title: "a" }, account, NOW_MS);
    const signature = headers(req.init).get("x-c402-sig") as Hex;
    const tampered = canonicalRequest("POST", PATH, JSON.stringify({ title: "b" }), TS);
    expect(await verifyMessage({ address: account.address, message: tampered, signature })).toBe(false);
  });

  it("signs an empty body and sends no body or content-type on a GET", async () => {
    const req = await signRequest("http://localhost:8080", "GET", PATH, undefined, account, NOW_MS);
    expect(req.init.body).toBeUndefined();
    expect(headers(req.init).get("content-type")).toBeNull();

    const signature = headers(req.init).get("x-c402-sig") as Hex;
    expect(await verifyMessage({ address: account.address, message: canonicalRequest("GET", PATH, "", TS), signature })).toBe(
      true,
    );
  });

  it("uses the signer's own address, not one supplied by the caller", async () => {
    const req = await signRequest("http://localhost:8080", "GET", PATH, undefined, account, NOW_MS);
    expect(headers(req.init).get("x-c402-address")).toBe(account.address);
  });
});

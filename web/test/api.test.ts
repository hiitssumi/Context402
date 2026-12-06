import { verifyMessage, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GatewayError, createPasteSlice, listSlices, updateSlice, type Slice } from "../src/api.js";
import { canonicalRequest } from "../src/signing.js";

const GATEWAY = "http://localhost:8080";
const ENS = "demo.context402.eth";
const account = privateKeyToAccount(generatePrivateKey());

const slice: Slice = {
  id: "00000000-0000-4000-8000-000000000000",
  title: "Expense policy",
  tags: ["ops"],
  visibility: "published",
  source: "paste",
  sourceUrl: null,
  sourceUpdatedAt: "2026-12-01T10:00:00.000Z",
  demo: false,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function stubFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The headers of the one call made, as a Headers object. */
const callHeaders = (fetchMock: ReturnType<typeof vi.fn>) => new Headers(fetchMock.mock.calls[0][1].headers);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listSlices", () => {
  it("GETs the Owner's Slices with a signed, bodyless request", async () => {
    const fetchMock = stubFetch(json({ slices: [slice] }));

    const slices = await listSlices(GATEWAY, ENS, account);

    expect(slices).toEqual([slice]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${GATEWAY}/v1/owners/${ENS}/slices`);
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();

    const headers = callHeaders(fetchMock);
    const signature = headers.get("x-c402-sig") as Hex;
    const message = canonicalRequest("GET", `/v1/owners/${ENS}/slices`, "", Number(headers.get("x-c402-ts")));
    expect(await verifyMessage({ address: account.address, message, signature })).toBe(true);
  });
});

describe("createPasteSlice", () => {
  it("POSTs the paste body signed byte-for-byte", async () => {
    const fetchMock = stubFetch(json({ slice, chunks: 2 }, 201));
    const paste = {
      title: "Expense policy",
      text: "# Meals\nUp to 40 USD per day.",
      tags: ["ops", "finance"],
      visibility: "published" as const,
      sourceUpdatedAt: "2026-12-01T10:00:00Z",
    };

    const created = await createPasteSlice(GATEWAY, ENS, account, paste);

    expect(created).toEqual({ slice, chunks: 2 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${GATEWAY}/v1/owners/${ENS}/slices`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify(paste));

    const headers = callHeaders(fetchMock);
    const message = canonicalRequest("POST", `/v1/owners/${ENS}/slices`, init.body, Number(headers.get("x-c402-ts")));
    expect(await verifyMessage({ address: account.address, message, signature: headers.get("x-c402-sig") as Hex })).toBe(true);
  });

  it("omits an empty source date instead of sending null", async () => {
    const fetchMock = stubFetch(json({ slice: { ...slice, sourceUpdatedAt: null }, chunks: 1 }, 201));
    await createPasteSlice(GATEWAY, ENS, account, { title: "Notes", text: "hello", tags: [], visibility: "private" });
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ title: "Notes", text: "hello", tags: [], visibility: "private" }));
  });
});

describe("updateSlice", () => {
  it("PATCHes tags, visibility, and source date", async () => {
    const fetchMock = stubFetch(json(slice));
    const patch = { tags: ["board"], visibility: "private" as const, sourceUpdatedAt: "2026-12-05T08:30:00.000Z" };

    const updated = await updateSlice(GATEWAY, slice.id, account, patch);

    expect(updated).toEqual(slice);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${GATEWAY}/v1/slices/${slice.id}`);
    expect(init.method).toBe("PATCH");
    expect(init.body).toBe(JSON.stringify(patch));
  });
});

describe("error mapping", () => {
  it.each([
    [401, "invalid signature", /rejected the signature/],
    [403, "signer does not hold demo.context402.eth", /does not hold this ENS name/],
    [400, "tags must be an array of strings", /Check the fields/],
    [502, "chunk service down", /check the Gateway logs/],
  ])("maps a %i to a GatewayError with the Gateway's message", async (status, message, hint) => {
    stubFetch(json({ error: message }, status));

    const error = await listSlices(GATEWAY, ENS, account).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(GatewayError);
    expect((error as GatewayError).status).toBe(status);
    expect((error as GatewayError).message).toBe(message);
    expect((error as GatewayError).hint).toMatch(hint);
  });

  it("maps an unreachable Gateway to status 0 and names the base URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    const error = (await listSlices(GATEWAY, ENS, account).catch((err: unknown) => err)) as GatewayError;

    expect(error).toBeInstanceOf(GatewayError);
    expect(error.status).toBe(0);
    expect(error.message).toContain(GATEWAY);
  });

  it("falls back to the status text when the error body is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("upstream broke", { status: 503, statusText: "Service Unavailable" })));

    const error = (await listSlices(GATEWAY, ENS, account).catch((err: unknown) => err)) as GatewayError;

    expect(error.status).toBe(503);
    expect(error.message).toBe("Service Unavailable");
  });
});

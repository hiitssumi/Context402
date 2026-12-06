import { PrivateKey } from "@hashgraph/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { verifyAccountKey } from "../src/account.js";
import { json, startFakeGateway, type FakeGateway } from "./helpers.js";

const open: FakeGateway[] = [];
async function fakeMirror(handler: Parameters<typeof startFakeGateway>[0]): Promise<FakeGateway> {
  const fake = await startFakeGateway(handler);
  open.push(fake);
  return fake;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((fake) => fake.close()));
});

const key = PrivateKey.generateED25519();
const publicKeyRaw = key.publicKey.toStringRaw();
const account = "0.0.5005";

describe("verifyAccountKey", () => {
  it("accepts the key the mirror node lists for the account", async () => {
    const mirror = await fakeMirror((_req, res) => json(res, 200, { account, key: { _type: "ED25519", key: publicKeyRaw } }));

    await expect(verifyAccountKey({ account, publicKeyRaw, mirrorUrl: mirror.url, fetch })).resolves.toBeUndefined();
    expect(mirror.requests[0].path).toBe(`/accounts/${account}`);
  });

  it("fails when the configured key does not belong to the account", async () => {
    const other = PrivateKey.generateED25519().publicKey.toStringRaw();
    const mirror = await fakeMirror((_req, res) => json(res, 200, { account, key: { _type: "ED25519", key: other } }));

    await expect(verifyAccountKey({ account, publicKeyRaw, mirrorUrl: mirror.url, fetch })).rejects.toThrow(/does not belong to account 0\.0\.5005/);
  });

  it("fails clearly when the mirror node does not know the account", async () => {
    const mirror = await fakeMirror((_req, res) => json(res, 404, { _status: { messages: ["Not found"] } }));

    await expect(verifyAccountKey({ account, publicKeyRaw, mirrorUrl: mirror.url, fetch })).rejects.toThrow(/unknown to the mirror node/);
  });
});

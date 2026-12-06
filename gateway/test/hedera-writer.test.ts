import { AccountId, Timestamp, TransactionId } from "@hashgraph/sdk";
import { describe, expect, it } from "vitest";
import { mirrorTxId } from "../src/adapters/hedera-writer.js";

describe("mirrorTxId", () => {
  it("formats a transaction id the way the mirror node and HashScan address it", () => {
    const id = TransactionId.withValidStart(AccountId.fromString("0.0.8260226"), new Timestamp(1796557525, 50857832));
    expect(mirrorTxId(id)).toBe("0.0.8260226-1796557525-050857832");
  });
});

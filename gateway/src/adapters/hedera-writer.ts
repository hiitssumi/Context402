// Real HederaWriter: the Gateway account submits HCS messages (Hedera SDK).
import { AccountId, Client, PrivateKey, TopicMessageSubmitTransaction, type TransactionId } from "@hashgraph/sdk";
import type { HederaAccountId, HederaWriter } from "./types.js";

/** DER keys carry their type; a bare hex key is taken as ECDSA (the portal's default). */
export function parsePrivateKey(raw: string): PrivateKey {
  return raw.startsWith("302") ? PrivateKey.fromStringDer(raw) : PrivateKey.fromStringECDSA(raw);
}

/** Transaction id as the mirror node and HashScan address it: `0.0.x-<seconds>-<nanos, 9 digits>`. */
export function mirrorTxId(id: TransactionId): string {
  const start = id.validStart!;
  return `${id.accountId}-${start.seconds}-${String(start.nanos).padStart(9, "0")}`;
}

export class SdkHederaWriter implements HederaWriter {
  private client: Client;

  constructor(
    operatorId: HederaAccountId,
    operatorKey: string,
    private topicId: string,
  ) {
    this.client = Client.forTestnet().setOperator(AccountId.fromString(operatorId), parsePrivateKey(operatorKey));
  }

  async submitMessage(message: string) {
    const tx = await new TopicMessageSubmitTransaction({ topicId: this.topicId, message }).execute(this.client);
    const receipt = await tx.getReceipt(this.client);
    return { topicId: this.topicId, sequence: Number(receipt.topicSequenceNumber), txId: mirrorTxId(tx.transactionId) };
  }

  async transfer(): Promise<{ txId: string }> {
    throw new Error("HederaWriter.transfer: lands with Refunds/payouts (#6, #8)");
  }
}

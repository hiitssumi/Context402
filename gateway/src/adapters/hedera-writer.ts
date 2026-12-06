// Real HederaWriter: the Gateway account submits HCS messages (Hedera SDK).
import { AccountId, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction, TransferTransaction, type TransactionId } from "@hashgraph/sdk";
import type { HederaAccountId, HederaWriter, Tinybars } from "./types.js";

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
  private operator: AccountId;

  constructor(
    operatorId: HederaAccountId,
    operatorKey: string,
    private topicId: string,
  ) {
    this.operator = AccountId.fromString(operatorId);
    this.client = Client.forTestnet().setOperator(this.operator, parsePrivateKey(operatorKey));
  }

  async submitMessage(message: string) {
    const tx = await new TopicMessageSubmitTransaction({ topicId: this.topicId, message }).execute(this.client);
    const receipt = await tx.getReceipt(this.client);
    return { topicId: this.topicId, sequence: Number(receipt.topicSequenceNumber), txId: mirrorTxId(tx.transactionId) };
  }

  /** HBAR from the Gateway account (Refunds, Owner payouts); resolves once the transfer reached consensus. */
  async transfer(to: HederaAccountId, amount: Tinybars, memo: string) {
    const tx = await new TransferTransaction()
      .addHbarTransfer(this.operator, Hbar.fromTinybars(String(-amount)))
      .addHbarTransfer(AccountId.fromString(to), Hbar.fromTinybars(String(amount)))
      .setTransactionMemo(memo)
      .execute(this.client);
    await tx.getReceipt(this.client);
    return { txId: mirrorTxId(tx.transactionId) };
  }
}

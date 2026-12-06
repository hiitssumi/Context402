// In-memory fakes for every adapter. Tests mutate their public fields to set up scenarios.
import { randomBytes, randomUUID } from "node:crypto";
import { ImportError } from "../import-error.js";
import { NOT_SHARED } from "./drive.js";
import { AesGcmSecretBox } from "../secret-box.js";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import type {
  ChatMessage,
  ChunkHit,
  ChunkService,
  Deps,
  Drive,
  DriveFile,
  EnsResolver,
  Facilitator,
  HederaAccountId,
  HederaWriter,
  InferenceService,
  MirrorNode,
  MirrorTx,
  NewSlice,
  Notion,
  NotionPage,
  Slice,
  SliceUpdate,
  StepResult,
  Tinybars,
  ToolSpec,
} from "./types.js";

export class FakeFacilitator implements Facilitator {
  payTo: HederaAccountId = "0.0.5000";
  /** The account debited by the payment's transfer (the facilitator reports it as payer). */
  payer: HederaAccountId = "0.0.1001";
  settleFails = false;
  verified: PaymentPayload[] = [];
  settled: PaymentPayload[] = [];
  /** Who paid each settled payment. */
  payers: HederaAccountId[] = [];

  async requirements(amount: Tinybars, extra: Record<string, string>): Promise<PaymentRequirements> {
    return { scheme: "exact", network: "hedera:testnet", asset: "0.0.0", amount: String(amount), payTo: this.payTo, maxTimeoutSeconds: 120, extra: { ...extra, feePayer: "0.0.7162784" } };
  }

  async verify(payment: PaymentPayload) {
    this.verified.push(payment);
    return { valid: true, payer: this.payer };
  }

  async settle(payment: PaymentPayload) {
    if (this.settleFails) return { success: false, reason: "transaction_failed" };
    this.settled.push(payment);
    this.payers.push(this.payer);
    return { success: true, payer: this.payer, txId: `0.0.7162784-1700000000-${String(this.settled.length).padStart(9, "0")}` };
  }
}

export class FakeHederaWriter implements HederaWriter {
  topicId = "0.0.9000";
  messages: string[] = [];
  transfers: { to: HederaAccountId; amount: Tinybars; memo: string; txId: string }[] = [];

  /** When set, submitMessage throws it. */
  failWith: Error | null = null;

  async submitMessage(message: string) {
    if (this.failWith) throw this.failWith;
    this.messages.push(message);
    const sequence = this.messages.length;
    return { topicId: this.topicId, sequence, txId: `0.0.5000-1700000002-${String(sequence).padStart(9, "0")}` };
  }

  async transfer(to: HederaAccountId, amount: Tinybars, memo: string) {
    const txId = `0.0.5000-1700000001-${String(this.transfers.length + 1).padStart(9, "0")}`;
    this.transfers.push({ to, amount, memo, txId });
    return { txId };
  }
}

/** Network fees the fake ledger charges: what the Gateway pays per transfer and per HCS message. */
export const FAKE_FEES = { transfer: 200_000n, message: 10_000n, settlement: 400_000n };

export class FakeMirrorNode implements MirrorNode {
  /** What the ledger fakes write; the mirror reads them back as a real mirror node would. */
  constructor(private hedera: FakeHederaWriter, private facilitator: FakeFacilitator) {}
  /** Transactions the mirror doesn't have (e.g. a settlement claimed but never reached consensus). */
  missing = new Set<string>();

  async topicMessages(topicId: string, limit: number) {
    if (topicId !== this.hedera.topicId) return [];
    const all = this.hedera.messages.map((message, i) => ({ sequence: i + 1, consensusAt: `1700000002.${String(i + 1).padStart(9, "0")}`, txId: `0.0.5000-1700000002-${String(i + 1).padStart(9, "0")}`, message }));
    return all.reverse().slice(0, limit);
  }

  async accountTransactions(account: HederaAccountId): Promise<MirrorTx[]> {
    const settlements = this.facilitator.settled.map((p, i) => ({
      txId: `0.0.7162784-1700000000-${String(i + 1).padStart(9, "0")}`, name: "CRYPTOTRANSFER", result: "SUCCESS", consensusAt: `1700000000.${i + 1}`,
      payer: "0.0.7162784", fee: FAKE_FEES.settlement, credit: p.accepted.payTo === account ? BigInt(p.accepted.amount) : 0n,
      debited: [this.facilitator.payers[i], "0.0.7162784"],
    }));
    const transfers = this.hedera.transfers.map((t) => ({ txId: t.txId, name: "CRYPTOTRANSFER", result: "SUCCESS", consensusAt: "1700000001", payer: account, fee: FAKE_FEES.transfer, credit: -t.amount - FAKE_FEES.transfer, debited: [account] }));
    const messages = this.hedera.messages.map((_, i) => ({
      txId: `0.0.5000-1700000002-${String(i + 1).padStart(9, "0")}`, name: "CONSENSUSSUBMITMESSAGE", result: "SUCCESS", consensusAt: "1700000002", payer: account, fee: FAKE_FEES.message, credit: -FAKE_FEES.message, debited: [account],
    }));
    return [...settlements, ...transfers, ...messages].filter((t) => !this.missing.has(t.txId));
  }

  keys = new Map<HederaAccountId, { type: "ED25519" | "ECDSA_SECP256K1"; key: string }>();

  /** Account → accounts that ever sent it HBAR. */
  fundedBy = new Map<HederaAccountId, HederaAccountId[]>();

  async getAccountKey(account: HederaAccountId) {
    return this.keys.get(account) ?? null;
  }

  async receivedHbarFrom(account: HederaAccountId, senders: ReadonlySet<HederaAccountId>) {
    return (this.fundedBy.get(account) ?? []).some((s) => senders.has(s));
  }
}

export class FakeEnsResolver implements EnsResolver {
  /** key: `${name}|${recordKey}` */
  records = new Map<string, string>();
  owners = new Map<string, `0x${string}`>();

  setOwner(name: string, address: `0x${string}`) {
    this.owners.set(name, address);
  }

  /** When set, every read throws it (simulates an RPC outage). */
  failWith: Error | null = null;

  async getOwnerAddress(name: string) {
    if (this.failWith) throw this.failWith;
    return this.owners.get(name) ?? null;
  }

  set(name: string, key: string, value: string) {
    this.records.set(`${name}|${key}`, value);
  }

  async getText(name: string, key: string) {
    if (this.failWith) throw this.failWith;
    return this.records.get(`${name}|${key}`) ?? null;
  }
}

export class FakeChunkService implements ChunkService {
  healthy = true;
  slices = new Map<string, Slice>();
  chunks: ChunkHit[] = [];

  async health() {
    return this.healthy;
  }

  /** When set, createSlice throws it (simulates a Go-service error). */
  failWith: Error | null = null;

  async createSlice({ text, ...meta }: NewSlice) {
    if (this.failWith) throw this.failWith;
    const slice: Slice = { ...meta, id: randomUUID() };
    this.slices.set(slice.id, slice);
    const parts = text.split(/\n(?=#)/).map((p) => p.trim()).filter(Boolean);
    parts.forEach((p, i) => this.chunks.push({ chunkId: `${slice.id}-${i}`, sliceId: slice.id, text: p, score: 1 }));
    return { slice: structuredClone(slice), chunks: parts.length };
  }

  async getSlice(id: string) {
    const slice = this.slices.get(id);
    return slice ? structuredClone(slice) : null;
  }

  async listSlices(owner: string) {
    return [...this.slices.values()].filter((s) => s.owner === owner).map((s) => structuredClone(s));
  }

  async updateSlice(id: string, update: SliceUpdate) {
    const slice = this.slices.get(id);
    if (!slice) return null;
    Object.assign(slice, update);
    return structuredClone(slice);
  }

  async search(sliceIds: string[], query: string, k: number) {
    const words = query.toLowerCase().split(/\W+/).filter(Boolean);
    return this.chunks
      .filter((c) => sliceIds.includes(c.sliceId) && words.some((w) => c.text.toLowerCase().includes(w)))
      .slice(0, k);
  }

  /** Sealed Notion tokens by Owner ENS name. */
  notionTokens = new Map<string, string>();

  async setNotionToken(owner: string, ciphertext: string) {
    this.notionTokens.set(owner, ciphertext);
  }

  async getNotionToken(owner: string) {
    return this.notionTokens.get(owner) ?? null;
  }
}

export class FakeNotion implements Notion {
  /** Tokens Notion accepts. */
  validTokens = new Set<string>();
  /** Pages shared with the integration, with their markdown. */
  pages = new Map<string, NotionPage & { markdown: string }>();

  private check(token: string) {
    if (!this.validTokens.has(token)) throw new ImportError("Notion rejected the token");
  }

  async checkToken(token: string) {
    this.check(token);
  }

  async listPages(token: string) {
    this.check(token);
    return [...this.pages.values()].map(({ markdown: _, ...page }) => page);
  }

  async getPage(token: string, pageId: string) {
    this.check(token);
    const page = this.pages.get(pageId);
    return page ? structuredClone(page) : null;
  }
}

export class FakeInferenceService implements InferenceService {
  healthy = true;
  /** Scripted results returned in order; falls back to a fixed message. */
  script: StepResult[] = [];
  calls: { sessionId: string; messages: ChatMessage[]; tools: ToolSpec[] }[] = [];

  async health() {
    return this.healthy;
  }

  async step(sessionId: string, messages: ChatMessage[], tools: ToolSpec[]) {
    this.calls.push({ sessionId, messages: structuredClone(messages), tools }); // as sent, not as the caller later grows it
    return this.script.shift() ?? { message: "fake answer" };
  }
}

export class FakeDrive implements Drive {
  /** Files shared with anyone with the link, by link. */
  files = new Map<string, DriveFile>();

  async fetchFile(link: string) {
    const file = this.files.get(link);
    if (!file) throw new ImportError(NOT_SHARED);
    return { ...file, bytes: Buffer.from(file.bytes) };
  }
}

export function fakeDeps() {
  const facilitator = new FakeFacilitator();
  const hedera = new FakeHederaWriter();
  return {
    facilitator,
    hedera,
    mirrorNode: new FakeMirrorNode(hedera, facilitator),
    ens: new FakeEnsResolver(),
    chunkService: new FakeChunkService(),
    inferenceService: new FakeInferenceService(),
    notion: new FakeNotion(),
    drive: new FakeDrive(),
    secrets: new AesGcmSecretBox(randomBytes(32)),
  } satisfies Deps;
}

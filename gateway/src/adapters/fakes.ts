// In-memory fakes for every adapter. Tests mutate their public fields to set up scenarios.
import type {
  ChatMessage,
  ChunkHit,
  ChunkService,
  Deps,
  EnsResolver,
  Facilitator,
  HederaAccountId,
  HederaWriter,
  InferenceService,
  MirrorNode,
  StepResult,
  Tinybars,
  ToolSpec,
} from "./types.js";

export class FakeFacilitator implements Facilitator {
  payer: HederaAccountId = "0.0.1001";
  settled: unknown[] = [];
  private txSeq = 0;

  async verify() {
    return { valid: true, payer: this.payer };
  }

  async settle(payment: unknown) {
    this.settled.push(payment);
    return { success: true, payer: this.payer, txId: `0.0.1001@1700000000.${++this.txSeq}` };
  }
}

export class FakeHederaWriter implements HederaWriter {
  topicId = "0.0.9000";
  messages: string[] = [];
  transfers: { to: HederaAccountId; amount: Tinybars; memo: string; txId: string }[] = [];

  async submitMessage(message: string) {
    this.messages.push(message);
    return { topicId: this.topicId, sequence: this.messages.length };
  }

  async transfer(to: HederaAccountId, amount: Tinybars, memo: string) {
    const txId = `0.0.2000@1700000000.${this.transfers.length + 1}`;
    this.transfers.push({ to, amount, memo, txId });
    return { txId };
  }
}

export class FakeMirrorNode implements MirrorNode {
  keys = new Map<HederaAccountId, { type: "ED25519" | "ECDSA_SECP256K1"; key: string }>();

  async getAccountKey(account: HederaAccountId) {
    return this.keys.get(account) ?? null;
  }
}

export class FakeEnsResolver implements EnsResolver {
  /** key: `${name}|${recordKey}` */
  records = new Map<string, string>();

  set(name: string, key: string, value: string) {
    this.records.set(`${name}|${key}`, value);
  }

  async getText(name: string, key: string) {
    return this.records.get(`${name}|${key}`) ?? null;
  }
}

export class FakeChunkService implements ChunkService {
  healthy = true;
  chunks: ChunkHit[] = [];

  async health() {
    return this.healthy;
  }

  async index(sliceId: string, text: string) {
    const parts = text.split(/\n(?=#)/).filter((p) => p.trim());
    parts.forEach((p, i) => this.chunks.push({ chunkId: `${sliceId}-${i}`, sliceId, text: p, score: 1 }));
    return { chunks: parts.length };
  }

  async search(sliceIds: string[], query: string, k: number) {
    const q = query.toLowerCase();
    return this.chunks
      .filter((c) => sliceIds.includes(c.sliceId) && c.text.toLowerCase().includes(q))
      .slice(0, k);
  }
}

export class FakeInferenceService implements InferenceService {
  healthy = true;
  /** Scripted results returned in order; falls back to a fixed message. */
  script: StepResult[] = [];
  calls: { messages: ChatMessage[]; tools: ToolSpec[] }[] = [];

  async health() {
    return this.healthy;
  }

  async step(messages: ChatMessage[], tools: ToolSpec[]) {
    this.calls.push({ messages, tools });
    return this.script.shift() ?? { message: "fake answer" };
  }
}

export function fakeDeps() {
  return {
    facilitator: new FakeFacilitator(),
    hedera: new FakeHederaWriter(),
    mirrorNode: new FakeMirrorNode(),
    ens: new FakeEnsResolver(),
    chunkService: new FakeChunkService(),
    inferenceService: new FakeInferenceService(),
  } satisfies Deps;
}

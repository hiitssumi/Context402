// Adapter interfaces: every outside system the Gateway talks to.
// Each has an in-memory fake (./fakes.ts) used by Gateway-seam tests.

export type HederaAccountId = string; // "0.0.1234"
export type Tinybars = bigint;

/** x402 facilitator (Blocky402): verifies and settles payments. */
export interface Facilitator {
  verify(payment: unknown, requirements: unknown): Promise<{ valid: boolean; payer?: HederaAccountId; reason?: string }>;
  settle(payment: unknown, requirements: unknown): Promise<{ success: boolean; txId?: string; payer?: HederaAccountId; reason?: string }>;
}

/** Writes to Hedera as the Gateway account: HCS messages and HBAR transfers. */
export interface HederaWriter {
  submitMessage(message: string): Promise<{ topicId: string; sequence: number }>;
  transfer(to: HederaAccountId, amount: Tinybars, memo: string): Promise<{ txId: string }>;
}

/** Hedera mirror node reads. */
export interface MirrorNode {
  /** Public key of an account, or null if the account does not exist. */
  getAccountKey(account: HederaAccountId): Promise<{ type: "ED25519" | "ECDSA_SECP256K1"; key: string } | null>;
}

/** ENS text-record reads (Sepolia). */
export interface EnsResolver {
  getText(name: string, key: string): Promise<string | null>;
}

export interface ChunkHit {
  chunkId: string;
  sliceId: string;
  text: string;
  score: number;
}

/** Go Chunk service (internal HTTP). */
export interface ChunkService {
  health(): Promise<boolean>;
  index(sliceId: string, text: string): Promise<{ chunks: number }>;
  search(sliceIds: string[], query: string, k: number): Promise<ChunkHit[]>;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type StepResult =
  | { message: string }
  | { toolCall: { name: string; arguments: Record<string, unknown> } };

/** Go Inference service (internal HTTP). */
export interface InferenceService {
  health(): Promise<boolean>;
  step(messages: ChatMessage[], tools: ToolSpec[]): Promise<StepResult>;
}

export interface Deps {
  facilitator: Facilitator;
  hedera: HederaWriter;
  mirrorNode: MirrorNode;
  ens: EnsResolver;
  chunkService: ChunkService;
  inferenceService: InferenceService;
}

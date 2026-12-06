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

/** ENS reads (Sepolia). */
export interface EnsResolver {
  getText(name: string, key: string): Promise<string | null>;
  /** Current owner (Owner wallet) of the name, or null if unregistered. */
  getOwnerAddress(name: string): Promise<`0x${string}` | null>;
}

export interface ChunkHit {
  chunkId: string;
  sliceId: string;
  text: string;
  score: number;
}

export type Visibility = "private" | "published";
/** How a Slice was imported. */
export type SliceSource = "paste" | "pdf";

/** One unit of an Owner's context. */
export interface Slice {
  id: string;
  owner: string; // Owner's ENS name
  title: string;
  tags: string[];
  visibility: Visibility;
  source: SliceSource;
  sourceUpdatedAt: string | null; // RFC 3339, as asserted by the Owner
  demo: boolean;
}

export type NewSlice = Omit<Slice, "id"> & { text: string };
export type SliceUpdate = Partial<Pick<Slice, "tags" | "visibility">> & { sourceUpdatedAt?: string };

/** Go Chunk service (internal HTTP): owns Slice + Chunk storage (ADR-0005). */
export interface ChunkService {
  health(): Promise<boolean>;
  createSlice(slice: NewSlice): Promise<{ slice: Slice; chunks: number }>;
  getSlice(id: string): Promise<Slice | null>;
  updateSlice(id: string, update: SliceUpdate): Promise<Slice | null>;
  search(sliceIds: string[], query: string, k: number): Promise<ChunkHit[]>;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/** Assistant turns may carry toolCalls; tool turns answer one by toolCallId. */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type StepResult =
  | { message: string }
  | { toolCall: ToolCall };

/** Go Inference service (internal HTTP). */
export interface InferenceService {
  health(): Promise<boolean>;
  /** One model Step; sessionId identifies the Query (OpenCode Go session, ADR-0007). */
  step(sessionId: string, messages: ChatMessage[], tools: ToolSpec[]): Promise<StepResult>;
}

export interface Deps {
  facilitator: Facilitator;
  hedera: HederaWriter;
  mirrorNode: MirrorNode;
  ens: EnsResolver;
  chunkService: ChunkService;
  inferenceService: InferenceService;
}

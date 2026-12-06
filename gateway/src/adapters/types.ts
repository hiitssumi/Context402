// Adapter interfaces: every outside system the Gateway talks to.
// Each has an in-memory fake (./fakes.ts) used by Gateway-seam tests.
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";

export type HederaAccountId = string; // "0.0.1234"
export const isHederaAccount = (s: string): s is HederaAccountId => /^\d+\.\d+\.\d+$/.test(s);
/** An account's single public key, as the mirror node reports it (raw hex). */
export type AccountKey = { type: "ED25519" | "ECDSA_SECP256K1"; key: string };
export type Tinybars = bigint;

/** x402 facilitator (Blocky402): payment requirements, verification and settlement of HBAR payments. */
export interface Facilitator {
  /** `exact` requirements for `amount` tinybars of HBAR to the Gateway account; `extra` is echoed back by the payer. */
  requirements(amount: Tinybars, extra: Record<string, string>): Promise<PaymentRequirements>;
  verify(payment: PaymentPayload, requirements: PaymentRequirements): Promise<{ valid: boolean; payer?: HederaAccountId; reason?: string }>;
  /** On success `txId` is mirror-node form (`0.0.x-<sec>-<nanos>`). */
  settle(payment: PaymentPayload, requirements: PaymentRequirements): Promise<{ success: boolean; txId?: string; payer?: HederaAccountId; reason?: string }>;
}

/** Writes to Hedera as the Gateway account: HCS messages and HBAR transfers. */
export interface HederaWriter {
  submitMessage(message: string): Promise<{ topicId: string; sequence: number; txId: string }>;
  transfer(to: HederaAccountId, amount: Tinybars, memo: string): Promise<{ txId: string }>;
}

/** Hedera mirror node reads. */
export interface MirrorNode {
  /** Public key of an account, or null if the account does not exist. */
  getAccountKey(account: HederaAccountId): Promise<AccountKey | null>;
  /** Whether `account` ever received HBAR from any of `senders` (e.g. was funded by a builder). */
  receivedHbarFrom(account: HederaAccountId, senders: ReadonlySet<HederaAccountId>): Promise<boolean>;
  /** The topic's latest messages, newest first, reassembled if chunked. */
  topicMessages(topicId: string, limit: number): Promise<TopicMessage[]>;
  /** Transactions touching `account` (paid by it or moving its HBAR) at or after `since` (consensus seconds). */
  accountTransactions(account: HederaAccountId, since: string): Promise<MirrorTx[]>;
}

export interface TopicMessage {
  sequence: number;
  consensusAt: string; // "seconds.nanos"
  /** The submitting transaction, mirror form `0.0.x-sec-nanos`. */
  txId: string;
  message: string;
}

export interface MirrorTx {
  txId: string; // mirror form
  name: string; // e.g. CRYPTOTRANSFER, CONSENSUSSUBMITMESSAGE
  result: string; // SUCCESS, …
  consensusAt: string;
  /** The account that paid the network fee (the transaction id's account). */
  payer: HederaAccountId;
  fee: Tinybars;
  /** Net HBAR the queried account gained (negative: it paid out, fee included). */
  credit: Tinybars;
  /** Accounts whose HBAR went down in it (senders and the fee payer). */
  debited: HederaAccountId[];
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
export type SliceSource = "paste" | "pdf" | "notion" | "drive";

/** One unit of an Owner's context. */
export interface Slice {
  id: string;
  owner: string; // Owner's ENS name
  title: string;
  tags: string[];
  visibility: Visibility;
  source: SliceSource;
  sourceUrl: string | null; // where the source lives (e.g. the Notion page), if anywhere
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
  /** Every Slice of one Owner, oldest first. Access is decided by the Gateway. */
  listSlices(owner: string): Promise<Slice[]>;
  updateSlice(id: string, update: SliceUpdate): Promise<Slice | null>;
  search(sliceIds: string[], query: string, k: number): Promise<ChunkHit[]>;
  /** Stores the Owner's sealed Notion token (ADR-0008); the Chunk service never sees plaintext. */
  setNotionToken(owner: string, ciphertext: string): Promise<void>;
  getNotionToken(owner: string): Promise<string | null>;
}

export interface NotionPage {
  id: string;
  title: string;
  url: string;
  lastEditedTime: string; // RFC 3339
}

/** Notion API, called with an Owner's integration token. A rejected token throws ImportError. */
export interface Notion {
  checkToken(token: string): Promise<void>;
  /** Pages shared with the integration. */
  listPages(token: string): Promise<NotionPage[]>;
  /** A page and its content as markdown, or null if the integration cannot see it. */
  getPage(token: string, pageId: string): Promise<(NotionPage & { markdown: string }) | null>;
}

export interface DriveFile {
  name: string;
  /** Lowercase, no parameters: e.g. text/plain (a Google Doc is exported as text), application/pdf. */
  mimeType: string;
  bytes: Buffer;
  /** Canonical link to the file, stored as the Slice's sourceUrl. */
  url: string;
}

/** Google Drive by shared link, no OAuth. A private, missing, or malformed link throws ImportError. */
export interface Drive {
  fetchFile(link: string): Promise<DriveFile>;
}

/** Symmetric encryption for secrets at rest (ADR-0008). */
export interface SecretBox {
  seal(plaintext: string): string;
  open(ciphertext: string): string;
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
  notion: Notion;
  drive: Drive;
  secrets: SecretBox;
}

import { createApp } from "./app.js";
import { SdkHederaWriter } from "./adapters/hedera-writer.js";
import { HttpChunkService, HttpInferenceService } from "./adapters/internal-http.js";
import { GoogleDrive } from "./adapters/drive.js";
import { HttpMirrorNode } from "./adapters/mirror-node.js";
import { NotionApi } from "./adapters/notion.js";
import { SepoliaEnsResolver } from "./adapters/sepolia-ens.js";
import type { Deps } from "./adapters/types.js";
import { AesGcmSecretBox } from "./secret-box.js";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

/** Adapter whose real implementation hasn't landed yet: any call fails loudly, never fakes success. */
function notWired<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: (_t, method) => () => Promise.reject(new Error(`${name}.${String(method)}: real adapter not wired yet`)),
  });
}

const secret = env("INTERNAL_SECRET");
const deps: Deps = {
  facilitator: notWired("facilitator"), // #6
  hedera: new SdkHederaWriter(env("GATEWAY_ACCOUNT_ID"), env("GATEWAY_PRIVATE_KEY"), env("HCS_TOPIC_ID")),
  mirrorNode: new HttpMirrorNode(process.env.MIRROR_NODE_URL ?? "https://testnet.mirrornode.hedera.com/api/v1"),
  ens: new SepoliaEnsResolver(env("SEPOLIA_RPC_URL")),
  chunkService: new HttpChunkService(env("CHUNK_SVC_URL"), secret),
  inferenceService: new HttpInferenceService(env("INFERENCE_SVC_URL"), secret),
  notion: new NotionApi(),
  drive: new GoogleDrive(),
  secrets: new AesGcmSecretBox(Buffer.from(env("SECRETS_KEY"), "base64")),
};

const port = Number(process.env.PORT ?? 8080);
createApp(deps).listen(port, () => console.log(`gateway listening on :${port}`));

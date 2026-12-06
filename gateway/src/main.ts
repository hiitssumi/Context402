import { createApp } from "./app.js";
import { fakeDeps } from "./adapters/fakes.js";
import { HttpChunkService, HttpInferenceService } from "./adapters/internal-http.js";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

const secret = env("INTERNAL_SECRET");
// Hedera, ENS, and facilitator adapters are fakes until their tickets land (#5, #6).
const deps = {
  ...fakeDeps(),
  chunkService: new HttpChunkService(env("CHUNK_SVC_URL"), secret),
  inferenceService: new HttpInferenceService(env("INFERENCE_SVC_URL"), secret),
};

const port = Number(process.env.PORT ?? 8080);
createApp(deps).listen(port, () => console.log(`gateway listening on :${port}`));

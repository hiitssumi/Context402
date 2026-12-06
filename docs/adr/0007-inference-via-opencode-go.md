# 0007 — Inference via OpenCode Go (DeepSeek, GLM fallback)

Status: accepted (2026-12-06)

## Context

The Inference service runs one model Step per call: a message or a `fetch_chunks` tool call. Q33 picked OpenCode Go (ADR-0006 covers embeddings). Go chat models reject requests without `x-opencode-session` (HTTP 400 `MissingSessionID`); OpenCode confirmed to the user by email (2026-12-06) that the Go subscription may serve this backend.

## Decision

- OpenAI-compatible `POST {base}/chat/completions`, base `https://opencode.ai/inference/go/openai/v1`, Bearer `INFERENCE_API_KEY`.
- Primary `deepseek-v4.1-flash`; on provider failure retry once with `glm-5.3-flash` (`INFERENCE_MODEL`, `INFERENCE_FALLBACK_MODEL`). Both verified live with tool calls.
- **One Query = one session:** the Gateway passes the Query id as `sessionId`; the service sends it as `x-opencode-session`. Never a made-up or shared id.
- `parallel_tool_calls: false`; only the first tool call is returned, with its `id`, so the Gateway can replay it (`toolCalls` / `toolCallId`).
- Provider failure (non-200, bad JSON, empty reply, bad tool args) → 502; caller cancellation is not retried.

## Consequences

- Inference cost is the flat Go subscription, not per token, so Step prices (ADR-0002) are not tied to token spend.
- Changing provider = env change if it is OpenAI-compatible; the session header is harmless elsewhere.
- Depends on OpenCode's approval holding; the fallback guards one model being down, not the whole provider.

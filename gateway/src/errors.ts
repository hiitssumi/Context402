/** An outside system the Gateway depends on (ENS, mirror node) failed: surfaces as 502. */
export class UpstreamError extends Error {
  constructor(what: string, cause: unknown) {
    super(`${what} unavailable`, { cause });
  }
}

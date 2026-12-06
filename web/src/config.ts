/** The Gateway base URL the SPA calls directly (ADR-0017). */
export const GATEWAY_URL = (import.meta.env.VITE_GATEWAY_URL ?? "http://localhost:8080").replace(/\/+$/, "");

/** The root ENS name Owners are onboarded under (ADR-0009, ADR-0018). */
export const ENS_ROOT = (import.meta.env.VITE_ENS_ROOT ?? "context402.eth").trim().toLowerCase();

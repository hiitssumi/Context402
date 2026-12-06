/** The Gateway base URL the SPA calls directly (ADR-0017). */
export const GATEWAY_URL = (import.meta.env.VITE_GATEWAY_URL ?? "http://localhost:8080").replace(/\/+$/, "");

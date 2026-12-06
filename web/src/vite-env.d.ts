/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Gateway base URL, e.g. https://gateway.example.com (ADR-0017). */
  readonly VITE_GATEWAY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

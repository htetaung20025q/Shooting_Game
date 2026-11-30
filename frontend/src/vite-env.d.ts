/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_WS_BASE_URL?: string;
  readonly VITE_MP_API_BASE_URL?: string;
  readonly VITE_MP_WS_URL?: string;
}

declare const __ASSET_VERSION__: string | undefined;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

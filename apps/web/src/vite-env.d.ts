/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base de la api. Sin definir: /api (proxy de Vite en desarrollo). */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

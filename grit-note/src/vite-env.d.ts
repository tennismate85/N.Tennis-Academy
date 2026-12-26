/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  /** "business" でビジネス版。未設定はアスリート版 */
  readonly VITE_EDITION?: string;
  readonly VITE_MOCK?: string;
  readonly VITE_PREVIEW?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

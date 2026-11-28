/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'off' builds the static (GitHub Pages) variant without the booking server. */
  readonly VITE_BOOKING?: string;
  readonly VITE_SITE_URL?: string;
  readonly VITE_BASE?: string;
}

// §12.2 / §12.3: the slip QR must point at an address phones can reach, never localhost.
// vite.config.ts injects PUBLIC_BASE_URL (default: the Mac's LAN address) as
// import.meta.env.VITE_PUBLIC_BASE_URL.

/** The configured base URL without a trailing slash, else the page's own origin. Pure. */
export function resolvePublicBase(configured: string | undefined | null, origin: string): string {
  const v = (configured ?? '').trim().replace(/\/+$/, '');
  return v || origin.replace(/\/+$/, '');
}

export function publicBaseUrl(): string {
  return resolvePublicBase(
    import.meta.env.VITE_PUBLIC_BASE_URL as string | undefined,
    window.location.origin,
  );
}

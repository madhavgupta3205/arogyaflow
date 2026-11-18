// LAN address of this machine, for the demo on phones over the same Wi-Fi (Prompt 7).
// Used by vite.config.ts; pure so it can be tested with a fake interface table.

export interface NetIf {
  address: string;
  family: string | number;
  internal: boolean;
}

/**
 * First non-internal IPv4 address, preferring en0 (the Mac's Wi-Fi), then other en*
 * interfaces, then anything else (skipping link-local 169.254.*). Null when offline.
 */
export function pickLanAddress(
  interfaces: Record<string, readonly NetIf[] | undefined>,
): string | null {
  const rank = (name: string) => (name === 'en0' ? 0 : name.startsWith('en') ? 1 : 2);
  const names = Object.keys(interfaces).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  for (const name of names) {
    for (const i of interfaces[name] ?? []) {
      const v4 = i.family === 'IPv4' || i.family === 4;
      if (v4 && !i.internal && !i.address.startsWith('169.254.')) return i.address;
    }
  }
  return null;
}

/** PUBLIC_BASE_URL if set, else http://{lan}:{port}, else http://localhost:{port}. */
export function defaultPublicBaseUrl(
  configured: string | undefined,
  lan: string | null,
  port: number,
): string {
  const v = configured?.trim().replace(/\/+$/, '');
  if (v) return v;
  return `http://${lan ?? 'localhost'}:${port}`;
}

import { describe, expect, it } from 'vitest';
import { defaultPublicBaseUrl, pickLanAddress } from '../../scripts/lan';
import { resolvePublicBase } from './public-url';
import { patientUrl } from './slip';

describe('slip QR base URL (§12.2, LAN demo)', () => {
  it('uses the configured base, else the page origin', () => {
    expect(resolvePublicBase('http://192.168.1.20:5173/', 'http://localhost:5173')).toBe(
      'http://192.168.1.20:5173',
    );
    expect(resolvePublicBase('', 'http://localhost:5173')).toBe('http://localhost:5173');
    expect(resolvePublicBase(undefined, 'http://x:1')).toBe('http://x:1');
    expect(patientUrl(resolvePublicBase('http://10.0.0.5:5173', ''), '/p/AbCdEfGhIj')).toBe(
      'http://10.0.0.5:5173/p/AbCdEfGhIj',
    );
  });

  it('PUBLIC_BASE_URL wins; default is the LAN address; localhost only offline', () => {
    expect(defaultPublicBaseUrl('https://demo.example/', '192.168.1.20', 5173)).toBe(
      'https://demo.example',
    );
    expect(defaultPublicBaseUrl(undefined, '192.168.1.20', 5173)).toBe('http://192.168.1.20:5173');
    expect(defaultPublicBaseUrl('  ', null, 5173)).toBe('http://localhost:5173');
  });

  it('pickLanAddress: en0 first, skips internal, IPv6 and link-local', () => {
    const ifs = {
      lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      bridge100: [{ address: '192.168.64.1', family: 'IPv4', internal: false }],
      en5: [{ address: '169.254.10.2', family: 'IPv4', internal: false }],
      en0: [
        { address: 'fe80::1', family: 'IPv6', internal: false },
        { address: '192.168.1.20', family: 'IPv4', internal: false },
      ],
    };
    expect(pickLanAddress(ifs)).toBe('192.168.1.20');
    expect(pickLanAddress({ ...ifs, en0: [] })).toBe('192.168.64.1');
    expect(pickLanAddress({ en1: [{ address: '10.0.0.7', family: 4, internal: false }] })).toBe(
      '10.0.0.7',
    );
    expect(pickLanAddress({ lo0: ifs.lo0 })).toBeNull();
  });
});

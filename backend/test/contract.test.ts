import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SERVICE_IDS } from '../src/lib/services.ts';
import { SLOT_TIMES } from '../src/lib/slots.ts';

const html = readFileSync(
  fileURLToPath(new URL('../../frontend/index.html', import.meta.url)),
  'utf8',
);

describe('frontend ↔ backend contract', () => {
  it('the booking form offers exactly the services the API accepts', () => {
    const select = html.match(/<select[^>]*id="bf-service"[\s\S]*?<\/select>/)?.[0] ?? '';
    // the empty placeholder option forces an explicit choice and is not a service
    const values = [...select.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
    expect(select).toMatch(/<option value="" disabled selected>/);
    expect(values).toEqual(SERVICE_IDS);
  });

  it('the price list shows the same prices as the API (placeholders)', () => {
    for (const price of [190, 200, 230, 220, 160]) expect(html).toContain(`${price} €`);
  });

  it('slot times are in ascending order', () => {
    expect([...SLOT_TIMES].sort()).toEqual([...SLOT_TIMES]);
  });
});

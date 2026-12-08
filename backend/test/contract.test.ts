import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SERVICE_IDS, SERVICES } from '../src/lib/services.ts';
import { SLOT_TIMES } from '../src/lib/slots.ts';

const html = readFileSync(
  fileURLToPath(new URL('../../frontend/index.html', import.meta.url)),
  'utf8',
);
// Since 08.12.2026 the price list is on its own page (prices.html, by category).
const servicesHtml = readFileSync(
  fileURLToPath(new URL('../../frontend/prices.html', import.meta.url)),
  'utf8',
);
// Since 05.12.2026 the price list is edited by the admin; these are its built-in defaults.
const defaultContent = readFileSync(
  fileURLToPath(new URL('../../frontend/src/lib/site-content.ts', import.meta.url)),
  'utf8',
);

describe('frontend ↔ backend contract', () => {
  it('the site has no online booking form (booking is by phone only since 05.12.2026)', () => {
    // The Express booking API is from the first version and is no longer used by the site.
    expect(html).not.toMatch(/id="bf-service"|data-booking-form/);
    expect(html).toMatch(/data-work-calendar/);
    expect(SERVICE_IDS.length).toBeGreaterThan(0);
  });

  it('the default price list shows the same prices as the API', () => {
    expect(servicesHtml).toContain('<!-- content:prices -->');
    for (const s of SERVICES.filter((x) => x.priceFromEur > 0))
      expect(defaultContent).toContain(`'${s.priceFromEur} €'`);
  });

  it('slot times are in ascending order', () => {
    expect([...SLOT_TIMES].sort()).toEqual([...SLOT_TIMES]);
  });
});

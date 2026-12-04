/**
 * Services offered by the studio. Prices (EUR, VAT included) come from the studio's own price
 * list (2026-12-04): PhiBrows микроблейдинг 249 €, ламиниране + боядисване на мигли 59 €,
 * годишна поддръжка 169 €.
 * The ids must match the <option value> list in frontend/index.html (checked by a contract test).
 */
export interface Service {
  id: string;
  name: string;
  category: 'brows' | 'lips' | 'eyes' | 'other';
  durationMinutes: number;
  priceFromEur: number;
}

export const SERVICES: readonly Service[] = [
  {
    id: 'microblading',
    name: 'Микроблейдинг на вежди',
    category: 'brows',
    durationMinutes: 150,
    priceFromEur: 249,
  },
  {
    id: 'lash-lamination',
    name: 'Ламиниране на мигли',
    category: 'eyes',
    durationMinutes: 60,
    priceFromEur: 59,
  },
  // Included in the price of a procedure (4–6 weeks after it).
  { id: 'correction', name: 'Корекция', category: 'other', durationMinutes: 90, priceFromEur: 0 },
  {
    id: 'refresh',
    name: 'Годишно освежаване',
    category: 'other',
    durationMinutes: 90,
    priceFromEur: 169,
  },
] as const;

export const SERVICE_IDS = SERVICES.map((s) => s.id);

export function findService(id: string): Service | undefined {
  return SERVICES.find((s) => s.id === id);
}

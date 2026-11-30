/**
 * Services offered by the studio. Prices are PLACEHOLDERS (in EUR) taken from the
 * Figma design and must be confirmed by the studio before going live.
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
    name: 'Микроблейдинг',
    category: 'brows',
    durationMinutes: 150,
    priceFromEur: 190,
  },
  {
    id: 'powder-brows',
    name: 'Пудрови вежди',
    category: 'brows',
    durationMinutes: 120,
    priceFromEur: 200,
  },
  {
    id: 'combo-brows',
    name: 'Комбинирана техника',
    category: 'brows',
    durationMinutes: 150,
    priceFromEur: 230,
  },
  {
    id: 'aquarelle-lips',
    name: 'Акварелни устни',
    category: 'lips',
    durationMinutes: 150,
    priceFromEur: 220,
  },
  { id: 'eyeliner', name: 'Очна линия', category: 'eyes', durationMinutes: 90, priceFromEur: 160 },
  // Included in the price of a procedure (4–6 weeks after it).
  { id: 'correction', name: 'Корекция', category: 'other', durationMinutes: 90, priceFromEur: 0 },
  {
    id: 'refresh',
    name: 'Годишно освежаване',
    category: 'other',
    durationMinutes: 90,
    priceFromEur: 90,
  },
  {
    id: 'consultation',
    name: 'Безплатна консултация',
    category: 'other',
    durationMinutes: 30,
    priceFromEur: 0,
  },
] as const;

export const SERVICE_IDS = SERVICES.map((s) => s.id);

export function findService(id: string): Service | undefined {
  return SERVICES.find((s) => s.id === id);
}

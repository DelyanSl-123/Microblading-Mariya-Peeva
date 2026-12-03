/**
 * Service ids and names – must match the CHECK constraint in the bookings migration.
 * Retired services stay here so that older bookings still show a readable name.
 */
export const SERVICE_NAMES: Record<string, string> = {
  microblading: 'Микроблейдинг на вежди',
  'lash-lamination': 'Ламиниране на мигли',
  'powder-brows': 'Пудрови вежди',
  'combo-brows': 'Комбинирана техника',
  'aquarelle-lips': 'Акварелни устни',
  eyeliner: 'Очна линия',
  correction: 'Корекция',
  refresh: 'Годишно освежаване',
  consultation: 'Безплатна консултация',
};

export const serviceName = (id: string): string => SERVICE_NAMES[id] ?? id;

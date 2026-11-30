/** Service ids and names – must match the CHECK constraint in the bookings migration. */
export const SERVICE_NAMES: Record<string, string> = {
  microblading: 'Микроблейдинг',
  'powder-brows': 'Пудрови вежди',
  'combo-brows': 'Комбинирана техника',
  'aquarelle-lips': 'Акварелни устни',
  eyeliner: 'Очна линия',
  correction: 'Корекция',
  refresh: 'Годишно освежаване',
  consultation: 'Безплатна консултация',
};

export const serviceName = (id: string): string => SERVICE_NAMES[id] ?? id;

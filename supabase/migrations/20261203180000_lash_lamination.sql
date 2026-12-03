-- Lash lamination becomes a bookable service (2026-12-03). The site now offers only brows
-- (microblading + correction/refresh) and lash lamination; older service ids stay allowed so
-- that existing bookings remain valid.
alter table public.bookings drop constraint bookings_service_check;
alter table public.bookings add constraint bookings_service_check check (service in (
  'microblading', 'lash-lamination', 'powder-brows', 'combo-brows', 'aquarelle-lips', 'eyeliner',
  'correction', 'refresh', 'consultation'));

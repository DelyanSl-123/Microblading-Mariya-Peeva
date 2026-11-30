-- Stage 3a – a booking can be marked as carried out ("completed").
--
-- Kept in its own migration: a new enum value cannot be used in the same transaction that adds
-- it, and the next migration (client care) uses it in functions and constraints.
alter type public.booking_status add value if not exists 'completed';

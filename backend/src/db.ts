import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { BookingInput } from './lib/validation.ts';

export interface BookingRow {
  id: string;
  name: string;
  phone: string;
  service: string;
  date: string;
  time: string;
  message: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  created_at: string;
}

export class SlotTakenError extends Error {}

export function openDatabase(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS bookings (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      phone      TEXT NOT NULL,
      service    TEXT NOT NULL,
      date       TEXT NOT NULL,
      time       TEXT NOT NULL,
      message    TEXT NOT NULL DEFAULT '',
      status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
      created_at TEXT NOT NULL
    );
    -- One active booking per slot; enforced by the database to avoid race conditions.
    CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_slot
      ON bookings(date, time) WHERE status <> 'cancelled';
  `);

  // All queries are parameterised prepared statements.
  const insert = db.prepare(
    `INSERT INTO bookings (id, name, phone, service, date, time, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  );
  const takenOn = db.prepare(`SELECT time FROM bookings WHERE date = ? AND status <> 'cancelled'`);
  const takenBetween = db.prepare(
    `SELECT date, time FROM bookings WHERE date >= ? AND date <= ? AND status <> 'cancelled'`,
  );
  const list = db.prepare(`SELECT * FROM bookings ORDER BY date, time LIMIT ? OFFSET ?`);

  return {
    createBooking(input: Omit<BookingInput, 'consent' | 'website'>, now = new Date()): BookingRow {
      const row: BookingRow = {
        id: randomUUID(),
        name: input.name,
        phone: input.phone,
        service: input.service,
        date: input.date,
        time: input.time,
        message: input.message,
        status: 'pending',
        created_at: now.toISOString(),
      };
      try {
        insert.run(
          row.id,
          row.name,
          row.phone,
          row.service,
          row.date,
          row.time,
          row.message,
          row.created_at,
        );
      } catch (err) {
        if (err instanceof Error && /UNIQUE constraint failed/.test(err.message)) {
          throw new SlotTakenError('Slot already taken');
        }
        throw err;
      }
      return row;
    },
    takenTimes(date: string): string[] {
      return (takenOn.all(date) as { time: string }[]).map((r) => r.time);
    },
    takenBetween(from: string, to: string): { date: string; time: string }[] {
      return takenBetween.all(from, to) as { date: string; time: string }[];
    },
    listBookings(limit = 100, offset = 0): BookingRow[] {
      return list.all(limit, offset) as unknown as BookingRow[];
    },
    ping(): boolean {
      return (db.prepare('SELECT 1 AS ok').get() as { ok: number }).ok === 1;
    },
    close() {
      db.close();
    },
  };
}

export type Database = ReturnType<typeof openDatabase>;

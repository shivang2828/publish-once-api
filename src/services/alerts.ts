import { randomUUID } from 'node:crypto';
import { db } from '../config/db';
import { HttpError } from '../middleware/errors';
import { text } from '../middleware/input';

const regionFields = ['city', 'state', 'country'] as const;

export function readRegion(fields: Record<string, unknown>) {
  const values = regionFields.map(field => {
    if (fields[field] === undefined) return null;
    const label = text(fields[field], field, 80).replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{M} .'\u2019-]+$/u.test(label) || !/\p{L}/u.test(label)) {
      throw new HttpError(400, 'Invalid region label');
    }
    return label.toLowerCase();
  });
  if (values.every(value => value === null)) throw new HttpError(400, 'At least one region is required');
  return values;
}

const columns = 'id, title, message, city, state, country, created_at AS "createdAt"';

export async function createAlert(title: string, message: string, region: (string | null)[]) {
  const { rows: [alert] } = await db.query(
    'INSERT INTO alerts (id, title, message, city, state, country) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ' + columns,
    [randomUUID(), title, message, ...region],
  );
  return alert;
}

export async function listAlerts(region: (string | null)[]) {
  const { rows } = await db.query(
    'SELECT ' + columns + ' FROM alerts WHERE ($1::text IS NULL OR city = $1) '
    + 'AND ($2::text IS NULL OR state = $2) AND ($3::text IS NULL OR country = $3) '
    + 'ORDER BY created_at DESC, id DESC LIMIT 100',
    region,
  );
  return rows;
}

import { HttpError } from './errors';

export function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new HttpError(400, 'Unexpected request fields');
  }
  return value as Record<string, unknown>;
}

export function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || value.includes('\0')) {
    throw new HttpError(400, 'Invalid ' + field);
  }
  return value.trim();
}

export function isId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function timestamp(value: unknown): string {
  const match = typeof value === 'string'
    && /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || typeof value !== 'string') throw new HttpError(400, 'writtenAt must include an ISO time zone');
  const calendarDay = new Date(match[1] + 'T00:00:00Z');
  // Date can roll February 31 into March, which would change the request identity.
  if (match[1].startsWith('0000-') || !Number.isFinite(calendarDay.getTime())
      || calendarDay.toISOString().slice(0, 10) !== match[1]) {
    throw new HttpError(400, 'writtenAt is not a real date');
  }
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime()) || !/^(?!0000)\d{4}-/.test(instant.toISOString())) {
    throw new HttpError(400, 'writtenAt is out of range');
  }
  return instant.toISOString();
}

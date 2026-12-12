import { describe, expect, it } from 'vitest';
import { buildCalendarAgenda } from '../../src/features/bots/calendarAgenda';
import type { BotAppointment } from '../../src/features/bots/types';

const row = (id: string, requested_at: string | null, status: BotAppointment['status'] = 'requested'): BotAppointment => ({
  id, tenant_id: 'test-tenant', bot_id: 'test-bot', conversation_id: null,
  customer_name: 'Testkontakt', contact: null, service: null, requested_at,
  status, notes: null, created_at: '2026-12-11T00:00:00Z',
});
describe('Dashboard-Terminagenda', () => {
  it('gruppiert ab jetzt in sieben lokale Kalendertage und sortiert', () => {
    const now = Date.parse('2026-12-11T12:00:00Z');
    const days = buildCalendarAgenda([
      row('later', '2026-12-11T17:00:00Z'),
      row('first', '2026-12-11T13:00:00Z'),
      row('midnight', '2026-12-11T23:00:00Z', 'confirmed'),
      row('past', '2026-12-11T11:00:00Z'),
      row('invalid', 'invalid'), row('no-time', null),
      row('outside', '2026-12-17T23:00:00Z'),
    ], now);
    expect(days).toHaveLength(7);
    expect(days[0]!.date).toBe('2026-12-11');
    expect(days[0]!.appointments.map(item => item.id)).toEqual(['first', 'later']);
    expect(days[1]!.appointments.map(item => item.id)).toEqual(['midnight']);
    expect(days.flatMap(day => day.appointments)).toHaveLength(3);
  });
  it('grenzt Heute, 7 und 30 Tage nach lokalen Datumsgrenzen ab', () => {
    const now = Date.parse('2026-12-11T12:00:00Z');
    const rows = [row('today', '2026-12-11T22:59:00Z'), row('tomorrow', '2026-12-11T23:00:00Z'), row('later', '2026-12-28T10:00:00Z')];
    expect(buildCalendarAgenda(rows, now, 'Europe/Berlin', 1).flatMap(day => day.appointments.map(item => item.id))).toEqual(['today']);
    expect(buildCalendarAgenda(rows, now, 'Europe/Berlin', 7).flatMap(day => day.appointments.map(item => item.id))).toEqual(['today', 'tomorrow']);
    expect(buildCalendarAgenda(rows, now, 'Europe/Berlin', 30).flatMap(day => day.appointments.map(item => item.id))).toEqual(['today', 'tomorrow', 'later']);
  });
  it('behält lokale Kalendertage bei Sommerzeitwechsel', () => {
    const days = buildCalendarAgenda([row('dst', '2026-03-29T22:15:00Z')], Date.parse('2026-03-28T12:00:00Z'));
    expect(days[1]!.date).toBe('2026-03-29');
    expect(days[2]!.date).toBe('2026-03-30');
    expect(days[2]!.appointments[0]?.id).toBe('dst');
  });
  it('sortiert beide Instanzen der wiederholten Herbststunde korrekt', () => {
    const days = buildCalendarAgenda([
      row('second', '2026-10-25T01:30:00Z'), row('first', '2026-10-25T00:30:00Z'),
    ], Date.parse('2026-10-24T12:00:00Z'));
    expect(days[1]!.date).toBe('2026-10-25');
    expect(days.flatMap(day => day.appointments.map(item => item.id))).toEqual(['first', 'second']);
  });
  it('erzeugt bei leeren Daten keine Terminobjekte', () => {
    const days = buildCalendarAgenda([], Date.parse('2026-12-11T12:00:00Z'), 'Europe/Berlin', 30);
    expect(days).toHaveLength(30);
    expect(days.flatMap(day => day.appointments)).toEqual([]);
  });
});

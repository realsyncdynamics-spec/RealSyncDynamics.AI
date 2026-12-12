import { describe, expect, it } from 'vitest';
import { appointmentTime, upcomingAppointments, cancellationCandidates, facebookDraft, botWork } from '../../src/features/bots/operationsModel';
import type { Bot, BotAppointment } from '../../src/features/bots/types';
import type { OperationsSnapshot } from '../../src/features/bots/operationsModel';

const now = Date.parse('2026-12-09T12:00:00Z');
const appointment = (id: string, patch: Partial<BotAppointment> = {}): BotAppointment => ({
  id, tenant_id: 'tenant', bot_id: 'bot', conversation_id: null,
  customer_name: 'Privater Kundenname', contact: 'privat@example.com', service: 'Vertrauliche Leistung',
  requested_at: '2026-12-10T09:00:00Z', status: 'cancelled', notes: 'Private Notiz', created_at: '2026-12-09T08:00:00Z', ...patch,
});

describe('Bot-Betriebsübersicht', () => {
  it('sortiert gültige zukünftige Zeiten und grenzt das 7-Tage-Fenster ab', () => {
    const items = [appointment('later', { requested_at: '2026-12-11T09:00:00Z' }), appointment('first'),
      appointment('past', { requested_at: '2026-12-08T09:00:00Z' }), appointment('missing', { requested_at: null }),
      appointment('invalid', { requested_at: 'kaputt' }), appointment('boundary', { requested_at: '2026-12-16T12:00:00Z' })];
    expect(upcomingAppointments(items, now).map((item) => item.id)).toEqual(['first', 'later']);
    expect(appointmentTime(null)).toBeNull();
    expect(appointmentTime('kaputt')).toBeNull();
  });
  it('schlägt nur zukünftige Absagen zur Prüfung vor', () => {
    expect(cancellationCandidates([appointment('cancelled'), appointment('requested', { status: 'requested' }), appointment('confirmed', { status: 'confirmed', bot_id: 'other' })], now).map((item) => item.id)).toEqual(['cancelled']);
  });
  it('schlägt eine exakt bereits nachbesetzte Zeit desselben Bots nicht erneut vor', () => {
    expect(cancellationCandidates([appointment('cancelled'), appointment('replacement', { status: 'confirmed' })], now)).toEqual([]);
  });
  it('enthält im Facebook-Entwurf keine Kundendaten, Notizen oder vertrauliche Leistung', () => {
    const draft = facebookDraft(appointment('cancelled'));
    expect(draft).toContain('10.12.');
    expect(draft).toContain('10:00');
    for (const secret of ['Privater Kundenname', 'privat@example.com', 'Vertrauliche Leistung', 'Private Notiz']) expect(draft).not.toContain(secret);
    expect(facebookDraft(appointment('missing', { requested_at: null }))).toBe('');
  });
  it('verwechselt fehlende Quellen nicht mit null offenen Vorgängen', () => {
    const bot = { id: 'bot', enabled: true } as Bot;
    const missing: OperationsSnapshot = { tenantId: 'tenant', loadedAt: '', bots: [bot], conversations: null, appointments: null, orders: null, errors: ['conversations'], truncated: [] };
    expect(botWork(bot, missing)).toEqual({ conversations: null, requests: null, orders: null, lastActivity: null });
    expect(botWork(bot, { ...missing, conversations: [], appointments: [], orders: [] })).toEqual({ conversations: 0, requests: 0, orders: 0, lastActivity: null });
  });
  it('zählt nur Vorgänge des gewählten Bots', () => {
    const bot = { id: 'bot' } as Bot;
    const snapshot: OperationsSnapshot = { tenantId: 'tenant', loadedAt: '', bots: [bot], conversations: [], orders: [], appointments: [appointment('own', { status: 'requested' }), appointment('other', { bot_id: 'other', status: 'requested' })], errors: [], truncated: [] };
    expect(botWork(bot, snapshot).requests).toBe(1);
  });
});

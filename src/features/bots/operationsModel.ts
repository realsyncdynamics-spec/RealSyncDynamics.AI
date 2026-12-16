import type { Bot, BotAppointment, BotConversation, BotOrder } from './types';

export const OPERATIONS_LIMIT = 200;
export const OPERATIONS_WINDOW_DAYS = 7;
export type OperationsSource = 'bots' | 'conversations' | 'appointments' | 'orders';
export interface OperationsSnapshot {
  tenantId: string;
  loadedAt: string;
  bots: Bot[] | null;
  conversations: BotConversation[] | null;
  appointments: BotAppointment[] | null;
  orders: BotOrder[] | null;
  errors: OperationsSource[];
  truncated: OperationsSource[];
}

export function appointmentTime(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Absagen are review candidates, never proof that a calendar slot is free. */
export function upcomingAppointments(appointments: BotAppointment[], now: number): BotAppointment[] {
  const end = now + OPERATIONS_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return appointments.filter((item) => {
    const time = appointmentTime(item.requested_at);
    return time !== null && time >= now && time < end;
  }).sort((a, b) => appointmentTime(a.requested_at)! - appointmentTime(b.requested_at)!);
}

export function cancellationCandidates(appointments: BotAppointment[], now: number): BotAppointment[] {
  const upcoming = upcomingAppointments(appointments, now);
  return upcoming.filter((item) => item.status === 'cancelled' && !upcoming.some((other) =>
    other.status === 'confirmed' && other.bot_id === item.bot_id &&
    appointmentTime(other.requested_at) === appointmentTime(item.requested_at),
  ));
}

export function botWork(bot: Bot, snapshot: OperationsSnapshot) {
  const conversations = snapshot.conversations?.filter((item) => item.bot_id === bot.id && item.status === 'open');
  const requests = snapshot.appointments?.filter((item) => item.bot_id === bot.id && item.status === 'requested');
  const orders = snapshot.orders?.filter((item) => item.bot_id === bot.id && (item.status === 'new' || item.status === 'confirmed'));
  const activity = snapshot.conversations?.filter((item) => item.bot_id === bot.id)
    .map((item) => appointmentTime(item.last_message_at)).filter((time): time is number => time !== null);
  return {
    conversations: conversations?.length ?? null,
    requests: requests?.length ?? null,
    orders: orders?.length ?? null,
    lastActivity: activity?.length ? new Date(Math.max(...activity)).toISOString() : null,
  };
}

/** Deliberately excludes customer, contact, notes and conversation content. */
export function facebookDraft(appointment: BotAppointment): string {
  const time = appointmentTime(appointment.requested_at);
  if (time === null) return '';
  const formatted = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(time);
  return `Kurzfristig ist am ${formatted} Uhr ein Termin verfügbar. Interesse? Melden Sie sich direkt bei uns, um den Termin zu vereinbaren.`;
}

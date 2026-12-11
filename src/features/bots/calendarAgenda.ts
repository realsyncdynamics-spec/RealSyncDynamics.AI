import type { BotAppointment } from './types';

/** A read-only calendar grouping; does not determine capacity or availability. */
export function calendarDayKey(value: number, timeZone = 'Europe/Berlin'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return [part('year'), part('month'), part('day')].join('-');
}

export function buildCalendarAgenda(
  appointments: readonly BotAppointment[], now: number, timeZone = 'Europe/Berlin', dayCount: 1 | 7 | 30 = 7,
): { date: string; appointments: BotAppointment[] }[] {
  const start = calendarDayKey(now, timeZone);
  const utc = Date.parse(start + 'T00:00:00Z');
  const days = Array.from({ length: dayCount }, (_, index) => ({
    date: new Date(utc + index * 86_400_000).toISOString().slice(0, 10),
    appointments: [] as BotAppointment[],
  }));
  for (const appointment of appointments) {
    if (!appointment.requested_at) continue;
    const time = Date.parse(appointment.requested_at);
    if (!Number.isFinite(time) || time < now) continue;
    days.find(day => day.date === calendarDayKey(time, timeZone))?.appointments.push(appointment);
  }
  for (const day of days) day.appointments.sort((a, b) => Date.parse(a.requested_at!) - Date.parse(b.requested_at!));
  return days;
}

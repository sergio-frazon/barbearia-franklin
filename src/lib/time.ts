import { addMinutes, setHours, setMinutes, startOfDay } from 'date-fns';
import type { Appointment, Settings } from './types';

export const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const atMinutes = (day: Date, minutes: number) =>
  setMinutes(setHours(startOfDay(day), Math.floor(minutes / 60)), minutes % 60);

export interface Slot {
  start: Date;
  end: Date;
  free: boolean;
  past: boolean;
}

/**
 * Horários possíveis para um serviço num dia, com a marcação de livre/ocupado.
 * `ignoreId` permite reagendar um atendimento sem colidir com ele mesmo.
 */
export function buildSlots(
  day: Date,
  settings: Settings,
  durationMin: number,
  taken: Pick<Appointment, 'id' | 'starts_at' | 'ends_at' | 'status'>[],
  ignoreId?: string,
): Slot[] {
  const open = toMinutes(settings.open_time);
  const close = toMinutes(settings.close_time);
  const now = new Date();
  const busy = taken
    .filter((a) => a.status !== 'cancelado' && a.id !== ignoreId)
    .map((a) => [new Date(a.starts_at).getTime(), new Date(a.ends_at).getTime()] as const);

  const slots: Slot[] = [];
  for (let m = open; m + durationMin <= close; m += settings.slot_minutes) {
    const start = atMinutes(day, m);
    const end = addMinutes(start, durationMin);
    const s = start.getTime();
    const e = end.getTime();
    const free = !busy.some(([bs, be]) => s < be && e > bs);
    slots.push({ start, end, free, past: start < now });
  }
  return slots;
}

export const isWorkDay = (day: Date, settings: Settings) => settings.work_days.includes(day.getDay());

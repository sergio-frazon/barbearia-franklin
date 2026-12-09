import { supabase } from './supabase';

/**
 * API do agendamento público. O visitante não tem login e não lê tabelas:
 * só chama três funções do banco que devolvem o mínimo necessário.
 */

export const TZ = 'America/Sao_Paulo';
/** O Brasil não tem horário de verão desde 2019: São Paulo é sempre UTC-3. */
const SP_OFFSET = '-03:00';

export interface PublicService {
  id: string;
  name: string;
  price: number;
  duration_min: number;
  /** adicional (sobrancelha, depilação): soma ao principal ou vai sozinho */
  is_addon?: boolean;
}

export interface BookingInfo {
  enabled: boolean;
  open_time?: string;
  close_time?: string;
  slot_minutes?: number;
  work_days?: number[];
  services?: PublicService[];
}

export interface Busy {
  starts_at: string;
  ends_at: string;
}

export interface Booked {
  id: string;
  starts_at: string;
  ends_at: string;
  service_name: string;
  price: number;
}

const MESSAGES: Record<string, string> = {
  BOOKING_CLOSED: 'O agendamento online está pausado no momento. Fale direto com o Franklin.',
  INVALID_NAME: 'Informe seu nome.',
  INVALID_PHONE: 'Informe um WhatsApp com DDD, como (11) 98765-4321.',
  INVALID_SERVICE: 'Esse serviço não está mais disponível. Escolha outro.',
  INVALID_TIME: 'Esse horário não está mais disponível. Escolha outro.',
  TOO_MANY: 'Esse WhatsApp já tem 2 horários marcados. Para marcar mais, fale com o Franklin.',
  SLOT_TAKEN: 'Alguém acabou de marcar esse horário. Escolha outro.',
  ONE_MAIN: 'Escolha só um serviço principal. Sobrancelha e depilação podem ser somadas.',
  RATE_LIMIT: 'Muitos agendamentos em pouco tempo. Tente de novo em alguns minutos.',
};

function explain(err: { message?: string } | null): string {
  const m = err?.message ?? '';
  if (MESSAGES[m]) return MESSAGES[m];
  if (m.includes('Failed to fetch')) return 'Sem conexão. Verifique a internet e tente de novo.';
  return 'Não foi possível concluir agora. Tente de novo.';
}

export class BookingError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function getBookingInfo(): Promise<BookingInfo> {
  const { data, error } = await supabase.rpc('booking_info');
  if (error) throw new BookingError(error.message, explain(error));
  const info = data as BookingInfo;
  info.services = (info.services ?? []).map((s) => ({ ...s, price: Number(s.price) }));
  return info;
}

export async function getBusy(day: string): Promise<Busy[]> {
  const { data, error } = await supabase.rpc('booking_busy', { p_day: day });
  if (error) throw new BookingError(error.message, explain(error));
  return (data ?? []) as Busy[];
}

export async function book(input: { name: string; phone: string; serviceIds: string[]; day: string; time: string }): Promise<Booked> {
  const { data, error } = await supabase.rpc('book_appointment', {
    p_name: input.name,
    p_phone: input.phone,
    p_service_ids: input.serviceIds,
    p_starts_at: `${input.day}T${input.time}:00${SP_OFFSET}`,
  });
  if (error) throw new BookingError(error.message, explain(error));
  const b = data as Booked;
  return { ...b, price: Number(b.price) };
}

// --------------------------------------------------------- tempo em SP
const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** { day: 'yyyy-mm-dd', minutes } de um instante, no horário de São Paulo */
export function spParts(d: Date | string) {
  const p = Object.fromEntries(partsFmt.formatToParts(typeof d === 'string' ? new Date(d) : d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Próximos dias de trabalho (datas de SP), a partir de hoje */
export function nextWorkDays(workDays: number[], count: number, maxAhead = 45): string[] {
  const out: string[] = [];
  const today = spParts(new Date()).day;
  const [y, mo, d] = today.split('-').map(Number);
  for (let i = 0; i <= maxAhead && out.length < count; i++) {
    const dt = new Date(Date.UTC(y, mo - 1, d + i, 12));
    if (workDays.includes(dt.getUTCDay())) out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

export interface PublicSlot {
  time: string;
  free: boolean;
}

export function publicSlots(day: string, info: BookingInfo, duration: number, busy: Busy[]): PublicSlot[] {
  if (!info.open_time || !info.close_time || !info.slot_minutes) return [];
  const open = toMin(info.open_time);
  const close = toMin(info.close_time);
  const now = spParts(new Date());
  const ranges = busy.map((b) => {
    const s = spParts(b.starts_at);
    const e = spParts(b.ends_at);
    return [s.day < day ? 0 : s.minutes, e.day > day ? 24 * 60 : e.minutes] as const;
  });
  const slots: PublicSlot[] = [];
  for (let m = open; m + duration <= close; m += info.slot_minutes) {
    if (day === now.day && m < now.minutes + 10) continue; // antecedência mínima
    const free = !ranges.some(([bs, be]) => m < be && m + duration > bs);
    slots.push({ time: fmtMin(m), free });
  }
  return slots;
}

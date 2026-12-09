export type AppointmentStatus = 'agendado' | 'concluido' | 'cancelado';

export interface Service {
  id: string;
  name: string;
  price: number;
  duration_min: number;
  active: boolean;
  sort_order: number;
  /** adicional: soma a um serviço principal ou vai sozinho; principal é no máximo 1 por horário */
  is_addon: boolean;
}

/**
 * Escolher/desmarcar um serviço respeitando a regra: no máximo um principal
 * (tocar em outro troca), adicionais se somam livremente.
 */
export function toggleServiceId<T extends { id: string; is_addon?: boolean }>(
  ids: string[],
  id: string,
  all: T[],
): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  const svc = all.find((s) => s.id === id);
  if (svc?.is_addon) return [...ids, id];
  // principal: tira o principal anterior e coloca este na frente
  const addons = ids.filter((x) => all.find((s) => s.id === x)?.is_addon);
  return [id, ...addons];
}

export interface Client {
  id: string;
  full_name: string;
  phone: string;
  notes: string | null;
  created_at: string;
}

/** um serviço dentro de um agendamento, com o preço cobrado na época */
export interface AppointmentItem {
  service_id: string | null;
  name: string;
  price: number;
  duration_min: number;
}

export interface Appointment {
  id: string;
  client_id: string;
  service_id: string | null;
  /** nomes unidos por " + " quando há mais de um serviço */
  service_name: string;
  /** soma dos serviços */
  price: number;
  /** serviços do horário (vazio só em registros antigos ainda não migrados) */
  items?: AppointmentItem[];
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  paid: boolean;
  notes: string | null;
  created_at: string;
  /** 'site' quando o próprio cliente marcou pela página pública */
  source?: 'painel' | 'site';
  client?: Pick<Client, 'id' | 'full_name' | 'phone'> | null;
}

export interface Settings {
  open_time: string; // "09:00:00"
  close_time: string;
  slot_minutes: number;
  work_days: number[]; // 0 = domingo
  /** página pública /agendar aberta para clientes */
  public_booking: boolean;
}

export type AppointmentStatus = 'agendado' | 'concluido' | 'cancelado';

export interface Service {
  id: string;
  name: string;
  price: number;
  duration_min: number;
  active: boolean;
  sort_order: number;
}

export interface Client {
  id: string;
  full_name: string;
  phone: string;
  notes: string | null;
  created_at: string;
}

export interface Appointment {
  id: string;
  client_id: string;
  service_id: string | null;
  service_name: string;
  price: number;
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

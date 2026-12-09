import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Appointment, AppointmentItem, AppointmentStatus, Client, Service, Settings } from './types';

/** Converte erros do banco em mensagens claras para a interface. */
export function explain(err: PostgrestError | Error | null | undefined): string {
  if (!err) return 'Algo deu errado. Tente de novo.';
  const code = (err as PostgrestError).code;
  const msg = err.message ?? '';
  if (code === '23P01') return 'Esse horário já está ocupado. Escolha outro.';
  if (code === '23505' && msg.includes('clients_owner_phone')) return 'Já existe um cliente com esse telefone.';
  if (code === '23503' && msg.includes('appointments_client_id'))
    return 'Esse cliente tem atendimentos no histórico e não pode ser excluído.';
  if (code === '23514') return 'Algum campo está fora do formato esperado. Revise e salve de novo.';
  if (code === '42501' || code === 'PGRST301') return 'Sua sessão expirou. Entre de novo.';
  if (msg.includes('Failed to fetch')) return 'Sem conexão com o servidor. Verifique a internet.';
  return msg || 'Algo deu errado. Tente de novo.';
}

function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error(explain(res.error));
  return res.data as T;
}

const num = <T extends { price: number | string }>(r: T) => ({ ...r, price: Number(r.price) });

// ---------------------------------------------------------------- serviços
export const DEFAULT_SERVICES: Omit<Service, 'id' | 'active'>[] = [
  { name: 'Corte de cabelo', price: 45, duration_min: 30, sort_order: 1, is_addon: false },
  { name: 'Cabelo e barba', price: 80, duration_min: 60, sort_order: 2, is_addon: false },
  { name: 'Somente barba', price: 45, duration_min: 30, sort_order: 3, is_addon: false },
  { name: 'Sobrancelha', price: 20, duration_min: 15, sort_order: 4, is_addon: true },
  { name: 'Depilação nasal e de orelha', price: 20, duration_min: 15, sort_order: 5, is_addon: true },
];

export async function listServices(): Promise<Service[]> {
  const rows = unwrap(await supabase.from('services').select('*').order('sort_order').order('name'));
  return (rows as Service[]).map(num);
}

export async function saveService(s: Partial<Service> & Pick<Service, 'name' | 'price' | 'duration_min'>) {
  const payload = {
    name: s.name.trim(),
    price: s.price,
    duration_min: s.duration_min,
    active: s.active ?? true,
    sort_order: s.sort_order ?? 99,
    is_addon: s.is_addon ?? false,
  };
  if (s.id) return unwrap(await supabase.from('services').update(payload).eq('id', s.id).select().single());
  return unwrap(await supabase.from('services').insert(payload).select().single());
}

// ---------------------------------------------------------- configurações
export async function getSettings(): Promise<Settings | null> {
  const row = unwrap(await supabase.from('settings').select('*').maybeSingle());
  return row as Settings | null;
}

export async function saveSettings(s: Partial<Settings>) {
  const { data: u } = await supabase.auth.getUser();
  return unwrap(
    await supabase
      .from('settings')
      .upsert({ owner_id: u.user?.id, ...s })
      .select()
      .single(),
  );
}

/** Primeiro acesso: cria a tabela de preços do briefing e o horário padrão. */
let setupRun: Promise<Settings> | null = null;
export function ensureSetup(): Promise<Settings> {
  // evita duas criações simultâneas (ex.: efeitos rodando duas vezes)
  setupRun ??= runSetup().finally(() => (setupRun = null));
  return setupRun;
}

async function runSetup(): Promise<Settings> {
  const existing = await getSettings();
  if (existing) return existing;
  const services = await listServices();
  if (services.length === 0) {
    unwrap(await supabase.from('services').insert(DEFAULT_SERVICES.map((s) => ({ ...s, active: true }))));
  }
  const created = unwrap(await supabase.from('settings').insert({}).select().single());
  return created as unknown as Settings;
}

// ---------------------------------------------------------------- clientes
export async function listClients(search = ''): Promise<Client[]> {
  let q = supabase.from('clients').select('*').order('full_name');
  const term = search.trim();
  if (term) {
    const digits = term.replace(/\D/g, '');
    const safe = term.replace(/[%,()]/g, ' ');
    q = digits.length >= 2 && digits.length === term.replace(/[\s()-]/g, '').length
      ? q.ilike('phone', `%${digits}%`)
      : q.ilike('full_name', `%${safe}%`);
  }
  return unwrap(await q.limit(500)) as Client[];
}

export async function countClients(): Promise<number> {
  const res = await supabase.from('clients').select('id', { count: 'exact', head: true });
  if (res.error) throw new Error(explain(res.error));
  return res.count ?? 0;
}

export async function getClient(id: string): Promise<Client | null> {
  return unwrap(await supabase.from('clients').select('*').eq('id', id).maybeSingle()) as Client | null;
}

export async function saveClient(c: { id?: string; full_name: string; phone: string; notes?: string | null }) {
  const payload = { full_name: c.full_name.trim(), phone: c.phone, notes: c.notes?.trim() || null };
  const res = c.id
    ? await supabase.from('clients').update(payload).eq('id', c.id).select().single()
    : await supabase.from('clients').insert(payload).select().single();
  return unwrap(res) as Client;
}

export async function deleteClient(id: string) {
  unwrap(await supabase.from('clients').delete().eq('id', id));
}

// ----------------------------------------------------------- agendamentos
const APPT_SELECT = '*, client:clients(id, full_name, phone)';

export async function listAppointments(from: Date, to: Date, opts: { status?: AppointmentStatus; paid?: boolean } = {}) {
  let q = supabase
    .from('appointments')
    .select(APPT_SELECT)
    .gte('starts_at', from.toISOString())
    .lt('starts_at', to.toISOString())
    .order('starts_at');
  if (opts.status) q = q.eq('status', opts.status);
  if (opts.paid !== undefined) q = q.eq('paid', opts.paid);
  return (unwrap(await q) as Appointment[]).map(num);
}

export async function listClientAppointments(clientId: string) {
  const rows = unwrap(
    await supabase.from('appointments').select(APPT_SELECT).eq('client_id', clientId).order('starts_at', { ascending: false }),
  );
  return (rows as Appointment[]).map(num);
}

export async function nextAppointments(limit = 6) {
  const rows = unwrap(
    await supabase
      .from('appointments')
      .select(APPT_SELECT)
      .eq('status', 'agendado')
      .gte('ends_at', new Date().toISOString())
      .order('starts_at')
      .limit(limit),
  );
  return (rows as Appointment[]).map(num);
}

export interface AppointmentInput {
  id?: string;
  client_id: string;
  /** um ou mais serviços, na ordem escolhida */
  services: Service[];
  starts_at: Date;
  notes?: string | null;
}

/** serviços de um agendamento; registros antigos viram um item só */
export function appointmentItems(a: Pick<Appointment, 'items' | 'service_id' | 'service_name' | 'price'>): AppointmentItem[] {
  if (a.items?.length) return a.items.map((i) => ({ ...i, price: Number(i.price) }));
  return [{ service_id: a.service_id, name: a.service_name, price: Number(a.price), duration_min: 0 }];
}

export async function saveAppointment(a: AppointmentInput) {
  const duration = a.services.reduce((t, s) => t + s.duration_min, 0);
  const ends = new Date(a.starts_at.getTime() + duration * 60_000);
  const items: AppointmentItem[] = a.services.map((s) => ({
    service_id: s.id,
    name: s.name,
    price: s.price,
    duration_min: s.duration_min,
  }));
  const payload = {
    client_id: a.client_id,
    service_id: a.services[0].id,
    service_name: a.services.map((s) => s.name).join(' + '),
    price: Math.round(a.services.reduce((t, s) => t + s.price, 0) * 100) / 100,
    items,
    starts_at: a.starts_at.toISOString(),
    ends_at: ends.toISOString(),
    notes: a.notes?.trim() || null,
  };
  const res = a.id
    ? await supabase.from('appointments').update(payload).eq('id', a.id).select(APPT_SELECT).single()
    : await supabase.from('appointments').insert({ ...payload, status: 'agendado' }).select(APPT_SELECT).single();
  return num(unwrap(res) as Appointment);
}

export async function setAppointmentStatus(id: string, status: AppointmentStatus, paid = false) {
  const res = await supabase
    .from('appointments')
    .update({ status, paid: status === 'concluido' ? paid : false })
    .eq('id', id)
    .select(APPT_SELECT)
    .single();
  return num(unwrap(res) as Appointment);
}

export async function setPaid(id: string, paid: boolean) {
  return num(unwrap(await supabase.from('appointments').update({ paid }).eq('id', id).select(APPT_SELECT).single()) as Appointment);
}

/** Receita = somente concluídos e pagos. */
export const revenueOf = (list: Appointment[]) =>
  list.filter((a) => a.status === 'concluido' && a.paid).reduce((sum, a) => sum + a.price, 0);

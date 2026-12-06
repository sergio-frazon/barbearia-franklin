import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const money = (v: number) => brl.format(Number(v) || 0);

export const onlyDigits = (s: string) => s.replace(/\D/g, '');

/** (11) 98765-4321 / (11) 3456-7890 */
export function formatPhone(raw: string): string {
  const d = onlyDigits(raw).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export const whatsappLink = (phone: string) => {
  const d = onlyDigits(phone);
  return `https://wa.me/${d.length <= 11 ? '55' + d : d}`;
};

export const fmt = (d: Date | string, pattern: string) =>
  format(typeof d === 'string' ? new Date(d) : d, pattern, { locale: ptBR });

export const hhmm = (d: Date | string) => fmt(d, 'HH:mm');

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export const statusLabel = { agendado: 'Agendado', concluido: 'Concluído', cancelado: 'Cancelado' } as const;

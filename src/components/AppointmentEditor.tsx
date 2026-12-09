import { addDays, format, startOfDay } from 'date-fns';
import { Ban, CalendarClock, Check, MessageCircle, Pencil, RotateCcw, UserPlus, Wallet } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  appointmentItems,
  listAppointments,
  listClients,
  saveAppointment,
  saveClient,
  setAppointmentStatus,
  setPaid,
} from '../lib/api';
import { capitalize, fmt, formatPhone, hhmm, money, onlyDigits, whatsappLink } from '../lib/format';
import { buildSlots, isWorkDay } from '../lib/time';
import { toggleServiceId, type Appointment, type Client, type Service } from '../lib/types';
import { useApp } from '../state/AppState';
import { Button, Field, Input, Modal, StatusBadge, Textarea, useToast } from './ui';

type OpenNew = { start?: Date; client?: Pick<Client, 'id' | 'full_name' | 'phone'> };
interface EditorApi {
  openNew: (o?: OpenNew) => void;
  openAppointment: (a: Appointment) => void;
}
const EditorCtx = createContext<EditorApi>({ openNew: () => {}, openAppointment: () => {} });
export const useEditor = () => useContext(EditorCtx);

type View = { kind: 'none' } | { kind: 'form'; appt?: Appointment; init?: OpenNew } | { kind: 'sheet'; appt: Appointment };

export function EditorProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>({ kind: 'none' });
  const close = useCallback(() => setView({ kind: 'none' }), []);
  const api = useMemo<EditorApi>(
    () => ({
      openNew: (init) => setView({ kind: 'form', init }),
      openAppointment: (appt) => setView({ kind: 'sheet', appt }),
    }),
    [],
  );
  return (
    <EditorCtx.Provider value={api}>
      {children}
      {view.kind === 'form' && <AppointmentForm appt={view.appt} init={view.init} onClose={close} />}
      {view.kind === 'sheet' && (
        <AppointmentSheet
          appt={view.appt}
          onClose={close}
          onEdit={() => setView({ kind: 'form', appt: view.appt })}
          onChange={(a) => setView({ kind: 'sheet', appt: a })}
        />
      )}
    </EditorCtx.Provider>
  );
}

// ======================================================================
// Detalhe do atendimento com as ações de status
// ======================================================================
function AppointmentSheet({
  appt,
  onClose,
  onEdit,
  onChange,
}: {
  appt: Appointment;
  onClose: () => void;
  onEdit: () => void;
  onChange: (a: Appointment) => void;
}) {
  const { refresh } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  async function run(key: string, fn: () => Promise<Appointment>, ok: string) {
    setBusy(key);
    try {
      const a = await fn();
      onChange(a);
      refresh();
      toast(ok);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
      setConfirmCancel(false);
    }
  }

  const client = appt.client;
  const start = new Date(appt.starts_at);

  return (
    <Modal title="Atendimento" onClose={onClose}>
      <div className="sheet">
        <div className="sheet-when">
          <span className="sheet-time">{hhmm(appt.starts_at)}</span>
          <span className="sheet-date">
            {capitalize(fmt(start, "EEEE, d 'de' MMMM"))}
            <br />
            até {hhmm(appt.ends_at)}
          </span>
        </div>

        <dl className="sheet-list">
          <div>
            <dt>Cliente</dt>
            <dd>
              {client ? <Link to={`/clientes/${client.id}`} onClick={onClose}>{client.full_name}</Link> : 'Cliente removido'}
            </dd>
          </div>
          {client && (
            <div>
              <dt>Telefone</dt>
              <dd>
                <a href={whatsappLink(client.phone)} target="_blank" rel="noreferrer" className="link-inline">
                  <MessageCircle size={15} /> {formatPhone(client.phone)}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt>Serviço</dt>
            <dd>{appt.service_name}</dd>
          </div>
          <div>
            <dt>Valor</dt>
            <dd className="num">{money(appt.price)}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={appt.status} paid={appt.paid} />
            </dd>
          </div>
          {appt.source === 'site' && (
            <div>
              <dt>Origem</dt>
              <dd>
                <span className="site-tag">Marcado pelo site</span> em {fmt(appt.created_at, "d/MM 'às' HH:mm")}
              </dd>
            </div>
          )}
          {appt.notes && (
            <div>
              <dt>Observações</dt>
              <dd className="pre">{appt.notes}</dd>
            </div>
          )}
        </dl>

        <div className="sheet-actions">
          {appt.status === 'agendado' && !confirmCancel && (
            <>
              <Button
                variant="success"
                icon={<Check size={18} />}
                busy={busy === 'done'}
                onClick={() => run('done', () => setAppointmentStatus(appt.id, 'concluido', true), 'Atendimento concluído e pago')}
              >
                Concluir e receber
              </Button>
              <Button
                icon={<Check size={18} />}
                busy={busy === 'done-unpaid'}
                onClick={() => run('done-unpaid', () => setAppointmentStatus(appt.id, 'concluido', false), 'Atendimento concluído, pagamento pendente')}
              >
                Concluir sem pagamento
              </Button>
              <Button icon={<CalendarClock size={18} />} onClick={onEdit}>
                Reagendar ou editar
              </Button>
              <Button variant="quiet" icon={<Ban size={18} />} onClick={() => setConfirmCancel(true)}>
                Cancelar atendimento
              </Button>
            </>
          )}

          {confirmCancel && (
            <div className="confirm">
              <p>O horário das {hhmm(appt.starts_at)} fica livre de novo. Cancelar este atendimento?</p>
              <div className="row">
                <Button variant="danger" busy={busy === 'cancel'} onClick={() => run('cancel', () => setAppointmentStatus(appt.id, 'cancelado'), 'Atendimento cancelado')}>
                  Sim, cancelar
                </Button>
                <Button variant="quiet" onClick={() => setConfirmCancel(false)}>
                  Manter
                </Button>
              </div>
            </div>
          )}

          {appt.status === 'concluido' && (
            <>
              {appt.paid ? (
                <Button variant="quiet" icon={<Wallet size={18} />} busy={busy === 'unpay'} onClick={() => run('unpay', () => setPaid(appt.id, false), 'Marcado como a receber')}>
                  Marcar como não pago
                </Button>
              ) : (
                <Button variant="success" icon={<Wallet size={18} />} busy={busy === 'pay'} onClick={() => run('pay', () => setPaid(appt.id, true), 'Pagamento registrado')}>
                  Registrar pagamento
                </Button>
              )}
              <Button variant="quiet" icon={<RotateCcw size={18} />} busy={busy === 'reopen'} onClick={() => run('reopen', () => setAppointmentStatus(appt.id, 'agendado'), 'Atendimento voltou para agendado')}>
                Desfazer conclusão
              </Button>
            </>
          )}

          {appt.status === 'cancelado' && (
            <>
              <Button icon={<RotateCcw size={18} />} busy={busy === 'restore'} onClick={() => run('restore', () => setAppointmentStatus(appt.id, 'agendado'), 'Atendimento reativado')}>
                Reativar no mesmo horário
              </Button>
              <Button variant="quiet" icon={<Pencil size={18} />} onClick={onEdit}>
                Reagendar
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ======================================================================
// Formulário de novo agendamento / reagendamento
// ======================================================================
function AppointmentForm({ appt, init, onClose }: { appt?: Appointment; init?: OpenNew; onClose: () => void }) {
  const { services, settings, refresh } = useApp();
  const toast = useToast();
  const apptServiceIds = appt
    ? appointmentItems(appt)
        .map((i) => i.service_id)
        .filter((id): id is string => !!id && services.some((s) => s.id === id))
    : [];
  const active = services.filter((s) => s.active || apptServiceIds.includes(s.id));

  const initialStart = appt ? new Date(appt.starts_at) : init?.start;
  const [client, setClient] = useState<Pick<Client, 'id' | 'full_name' | 'phone'> | null>(appt?.client ?? init?.client ?? null);
  const [newClient, setNewClient] = useState<{ name: string; phone: string } | null>(null);
  const [serviceIds, setServiceIds] = useState<string[]>(
    apptServiceIds.length ? apptServiceIds : active[0] ? [active[0].id] : [],
  );
  const [day, setDay] = useState(format(initialStart ?? new Date(), 'yyyy-MM-dd'));
  const [time, setTime] = useState<string | null>(initialStart ? format(initialStart, 'HH:mm') : null);
  const [notes, setNotes] = useState(appt?.notes ?? '');
  const [taken, setTaken] = useState<Appointment[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const chosen: Service[] = serviceIds.map((id) => active.find((s) => s.id === id)).filter((s): s is Service => !!s);
  const duration = chosen.reduce((t, s) => t + s.duration_min, 0);
  const total = chosen.reduce((t, s) => t + s.price, 0);
  const toggle = (id: string) => setServiceIds((ids) => toggleServiceId(ids, id, active));
  const dayDate = useMemo(() => {
    const [y, m, d] = day.split('-').map(Number);
    return y ? new Date(y, m - 1, d) : null;
  }, [day]);

  useEffect(() => {
    if (!dayDate) return;
    let alive = true;
    listAppointments(startOfDay(dayDate), addDays(startOfDay(dayDate), 1))
      .then((l) => alive && setTaken(l))
      .catch(() => alive && setTaken([]));
    return () => {
      alive = false;
    };
  }, [dayDate]);

  const slots = useMemo(
    () => (dayDate && settings && duration ? buildSlots(dayDate, settings, duration, taken, appt?.id) : []),
    [dayDate, settings, duration, taken, appt?.id],
  );
  const selected = slots.find((s) => format(s.start, 'HH:mm') === time);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!client && !newClient) errs.client = 'Escolha um cliente ou cadastre um novo.';
    if (newClient) {
      if (newClient.name.trim().length < 2) errs.newName = 'Informe o nome completo.';
      const d = onlyDigits(newClient.phone);
      if (d.length < 10 || d.length > 11) errs.newPhone = 'Informe DDD e número, como (11) 98765-4321.';
    }
    if (!chosen.length) errs.service = 'Escolha pelo menos um serviço.';
    if (!dayDate) errs.day = 'Escolha a data.';
    if (!time) errs.time = 'Escolha um horário livre.';
    else if (!selected) errs.time = 'Esse horário não cabe neste serviço. Escolha outro.';
    else if (!selected.free) errs.time = 'Esse horário já está ocupado. Escolha outro.';
    setErrors(errs);
    if (Object.keys(errs).length || !chosen.length || !selected) return;

    setSaving(true);
    try {
      let clientId = client?.id;
      if (newClient) {
        const c = await saveClient({ full_name: newClient.name, phone: onlyDigits(newClient.phone) });
        clientId = c.id;
        setClient(c);
        setNewClient(null);
      }
      await saveAppointment({ id: appt?.id, client_id: clientId!, services: chosen, starts_at: selected.start, notes });
      toast(appt ? 'Agendamento atualizado' : 'Agendamento criado');
      refresh();
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
      if (dayDate) listAppointments(startOfDay(dayDate), addDays(startOfDay(dayDate), 1)).then(setTaken).catch(() => {});
    } finally {
      setSaving(false);
    }
  }

  const offDay = dayDate && settings && !isWorkDay(dayDate, settings);
  const freeCount = slots.filter((s) => s.free).length;

  return (
    <Modal
      title={appt ? 'Reagendar atendimento' : 'Novo agendamento'}
      onClose={onClose}
      wide
      footer={
        <>
          <div className="total">
            <span>Total</span>
            <strong className="num">{money(total)}</strong>
          </div>
          <Button variant="quiet" type="button" onClick={onClose}>
            Voltar
          </Button>
          <Button variant="primary" type="submit" form="appt-form" busy={saving}>
            {appt ? 'Salvar alterações' : 'Agendar'}
          </Button>
        </>
      }
    >
      <form id="appt-form" className="form" onSubmit={submit} noValidate>
        <ClientPicker
          value={client}
          onChange={(c) => {
            setClient(c);
            setNewClient(null);
          }}
          newClient={newClient}
          onNewClient={(n) => {
            setNewClient(n);
            if (n) setClient(null);
          }}
          errors={errors}
          locked={Boolean(appt)}
        />

        <fieldset className="field">
          <legend className="field-label">
            Serviços{' '}
            <span className="field-hint-inline">
              {chosen.length > 1 ? `${chosen.length} escolhidos · ${duration} min` : '1 principal + adicionais (sobrancelha, depilação)'}
            </span>
          </legend>
          <div className="service-grid" role="group">
            {active.map((s) => (
              <button
                type="button"
                key={s.id}
                role="checkbox"
                aria-checked={serviceIds.includes(s.id)}
                className={`service-opt ${serviceIds.includes(s.id) ? 'is-on' : ''}`}
                onClick={() => toggle(s.id)}
              >
                <span className="service-name">{s.is_addon ? `+ ${s.name}` : s.name}</span>
                <span className="service-meta">
                  <span className="num">{money(s.price)}</span>
                  <span>{s.duration_min} min</span>
                </span>
              </button>
            ))}
          </div>
          {errors.service && <span className="field-error">{errors.service}</span>}
        </fieldset>

        <div className="form-row">
          <Field label="Data" error={errors.day}>
            <Input type="date" value={day} onChange={(e) => (setDay(e.target.value), setTime(null))} required />
          </Field>
        </div>

        <fieldset className="field">
          <legend className="field-label">
            Horário{' '}
            {slots.length > 0 && (
              <span className="field-hint-inline">
                {freeCount} {freeCount === 1 ? 'livre' : 'livres'}
              </span>
            )}
          </legend>
          {offDay && <p className="field-hint">Este dia está fora do seu horário de trabalho, mas você pode agendar mesmo assim.</p>}
          {slots.length === 0 ? (
            <p className="field-hint">Escolha a data e o serviço para ver os horários.</p>
          ) : (
            <div className="slot-grid">
              {slots.map((s) => {
                const t = format(s.start, 'HH:mm');
                return (
                  <button
                    type="button"
                    key={t}
                    disabled={!s.free}
                    className={`slot ${t === time ? 'is-on' : ''} ${s.past ? 'is-past' : ''}`}
                    onClick={() => setTime(t)}
                    aria-pressed={t === time}
                    title={s.free ? `Livre, termina às ${format(s.end, 'HH:mm')}` : 'Ocupado'}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          )}
          {errors.time && <span className="field-error">{errors.time}</span>}
        </fieldset>

        <Field label="Observações" hint="Opcional. Ex.: degradê baixo, cliente prefere tesoura.">
          <Textarea value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

// ======================================================================
// Busca de cliente com cadastro rápido
// ======================================================================
function ClientPicker({
  value,
  onChange,
  newClient,
  onNewClient,
  errors,
  locked,
}: {
  value: Pick<Client, 'id' | 'full_name' | 'phone'> | null;
  onChange: (c: Pick<Client, 'id' | 'full_name' | 'phone'> | null) => void;
  newClient: { name: string; phone: string } | null;
  onNewClient: (n: { name: string; phone: string } | null) => void;
  errors: Record<string, string>;
  locked: boolean;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Client[]>([]);

  useEffect(() => {
    if (value || newClient || q.trim().length < 2) {
      setResults([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      listClients(q).then((r) => alive && setResults(r.slice(0, 6))).catch(() => {});
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, value, newClient]);

  if (value) {
    return (
      <div className="field">
        <span className="field-label">Cliente</span>
        <div className="picked">
          <div>
            <strong>{value.full_name}</strong>
            <span className="muted">{formatPhone(value.phone)}</span>
          </div>
          {!locked && (
            <Button type="button" variant="quiet" onClick={() => onChange(null)}>
              Trocar
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (newClient) {
    return (
      <div className="new-client">
        <div className="form-row">
          <Field label="Nome completo" error={errors.newName}>
            <Input value={newClient.name} autoComplete="off" onChange={(e) => onNewClient({ ...newClient, name: e.target.value })} />
          </Field>
          <Field label="Telefone ou WhatsApp" error={errors.newPhone}>
            <Input
              inputMode="tel"
              value={newClient.phone}
              placeholder="(11) 98765-4321"
              onChange={(e) => onNewClient({ ...newClient, phone: formatPhone(e.target.value) })}
            />
          </Field>
        </div>
        <Button type="button" variant="quiet" onClick={() => onNewClient(null)}>
          Buscar cliente já cadastrado
        </Button>
      </div>
    );
  }

  const looksLikePhone = /^[\d\s()-]+$/.test(q.trim());
  return (
    <div className="field">
      <label className="field-label" htmlFor="client-search">
        Cliente
      </label>
      <Input
        id="client-search"
        value={q}
        autoComplete="off"
        placeholder="Buscar por nome ou telefone"
        onChange={(e) => setQ(e.target.value)}
      />
      {results.length > 0 && (
        <ul className="picker-list">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onChange(c)}>
                <strong>{c.full_name}</strong>
                <span className="muted">{formatPhone(c.phone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && results.length === 0 && <span className="field-hint">Nenhum cliente encontrado com “{q.trim()}”.</span>}
      <Button
        type="button"
        variant="quiet"
        icon={<UserPlus size={18} />}
        onClick={() => onNewClient(looksLikePhone ? { name: '', phone: formatPhone(q) } : { name: q.trim(), phone: '' })}
      >
        Cadastrar novo cliente
      </Button>
      {errors.client && <span className="field-error">{errors.client}</span>}
    </div>
  );
}

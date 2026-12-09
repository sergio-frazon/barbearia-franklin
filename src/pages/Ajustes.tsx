import { Copy, Pause, Play, Plus, Send } from 'lucide-react';
import { useState } from 'react';
import { BRAND } from '../brand';
import { Button, Field, Input, Modal, Select, useToast } from '../components/ui';
import { saveService, saveSettings } from '../lib/api';
import { money } from '../lib/format';
import type { Service, Settings } from '../lib/types';
import { useApp } from '../state/AppState';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function Ajustes() {
  const { services, settings } = useApp();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-date">Serviços, preços e horário</p>
          <h1 className="page-title">Ajustes</h1>
        </div>
      </header>

      <section className="block">
        <div className="block-head">
          <h2 className="block-title">Serviços e preços</h2>
          <Button icon={<Plus size={18} />} onClick={() => setEditing('new')}>
            Novo serviço
          </Button>
        </div>
        <p className="muted">Mudar um preço vale para os próximos agendamentos. O histórico mantém o valor cobrado na época.</p>
        <ul className="service-list">
          {services.map((s) => (
            <li key={s.id} className={s.active ? '' : 'is-inactive'}>
              <button className="service-row" onClick={() => setEditing(s)}>
                <span className="service-row-name">
                  {s.name}
                  {s.is_addon && <small>adicional</small>}
                  {!s.active && <small>fora da tabela</small>}
                </span>
                <span className="muted">{s.duration_min} min</span>
                <span className="num service-row-price">{money(s.price)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {settings && <OnlineBooking settings={settings} />}

      {settings && <HoursForm settings={settings} />}

      {editing && <ServiceForm service={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function OnlineBooking({ settings }: { settings: Settings }) {
  const { reloadCatalog } = useApp();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const on = settings.public_booking !== false;
  const link = `${window.location.origin}/agendar`;
  const share = `Agende seu horário com o ${BRAND.barber}: ${link}`;

  async function toggle() {
    setSaving(true);
    try {
      await saveSettings({ public_booking: !on });
      await reloadCatalog();
      toast(on ? 'Agendamento pelo site pausado' : 'Agendamento pelo site aberto');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copiado');
    } catch {
      toast('Não deu para copiar. Segure o link para copiar.', 'error');
    }
  }

  return (
    <section className="block">
      <div className="block-head">
        <h2 className="block-title">Agendamento pelo site</h2>
        <span className={`online-state ${on ? 'is-on' : ''}`}>{on ? 'Aberto' : 'Pausado'}</span>
      </div>
      <p className="muted">
        Clientes escolhem serviço e horário livre sem precisar de conta. Cada WhatsApp pode ter até 2 horários futuros. Os
        agendamentos entram direto na sua agenda, marcados como “pelo site”.
      </p>
      <div className="online-link">
        <a href={link} target="_blank" rel="noreferrer" className="num">
          {link.replace(/^https?:\/\//, '')}
        </a>
        <div className="online-actions">
          <Button icon={<Copy size={16} />} onClick={copy}>
            Copiar link
          </Button>
          <a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">
            <Send size={16} aria-hidden />
            <span>Enviar no WhatsApp</span>
          </a>
          <Button variant={on ? 'quiet' : 'primary'} busy={saving} icon={on ? <Pause size={16} /> : <Play size={16} />} onClick={toggle}>
            {on ? 'Pausar' : 'Abrir agendamento'}
          </Button>
        </div>
      </div>
    </section>
  );
}

function HoursForm({ settings }: { settings: Settings }) {
  const { reloadCatalog, refresh } = useApp();
  const toast = useToast();
  const [open, setOpen] = useState(settings.open_time.slice(0, 5));
  const [close, setClose] = useState(settings.close_time.slice(0, 5));
  const [slot, setSlot] = useState(settings.slot_minutes);
  const [days, setDays] = useState<number[]>(settings.work_days);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!open || !close || close <= open) return setError('O fechamento precisa ser depois da abertura.');
    if (days.length === 0) return setError('Marque pelo menos um dia de trabalho.');
    setError(null);
    setSaving(true);
    try {
      await saveSettings({ open_time: open, close_time: close, slot_minutes: slot, work_days: [...days].sort() });
      await reloadCatalog();
      refresh();
      toast('Horário salvo');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="block">
      <h2 className="block-title">Horário de trabalho</h2>
      <form className="form hours-form" onSubmit={submit} noValidate>
        <div className="form-row three">
          <Field label="Abre às">
            <Input type="time" value={open} onChange={(e) => setOpen(e.target.value)} />
          </Field>
          <Field label="Fecha às">
            <Input type="time" value={close} onChange={(e) => setClose(e.target.value)} />
          </Field>
          <Field label="Intervalo da agenda">
            <Select value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
              {[15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  A cada {m} min
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset className="field">
          <legend className="field-label">Dias de atendimento</legend>
          <div className="day-toggles">
            {WEEKDAYS.map((w, i) => (
              <button
                type="button"
                key={w}
                aria-pressed={days.includes(i)}
                className={`day-toggle ${days.includes(i) ? 'is-on' : ''}`}
                onClick={() => setDays((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]))}
              >
                {w}
              </button>
            ))}
          </div>
        </fieldset>
        {error && <p className="field-error">{error}</p>}
        <div>
          <Button variant="primary" type="submit" busy={saving}>
            Salvar horário
          </Button>
        </div>
      </form>
    </section>
  );
}

function ServiceForm({ service, onClose }: { service?: Service; onClose: () => void }) {
  const { reloadCatalog, services } = useApp();
  const toast = useToast();
  const [name, setName] = useState(service?.name ?? '');
  const [price, setPrice] = useState(service ? service.price.toFixed(2).replace('.', ',') : '');
  const [duration, setDuration] = useState(service?.duration_min ?? 30);
  const [active, setActive] = useState(service?.active ?? true);
  const [addon, setAddon] = useState(service?.is_addon ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(price.replace(/\./g, '').replace(',', '.'));
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Informe o nome do serviço.';
    if (!price.trim() || isNaN(value) || value < 0) errs.price = 'Informe um valor, como 45,00.';
    if (!duration || duration < 5) errs.duration = 'Informe a duração em minutos.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await saveService({
        id: service?.id,
        name,
        price: Math.round(value * 100) / 100,
        duration_min: duration,
        active,
        is_addon: addon,
        sort_order: service?.sort_order ?? services.length + 1,
      });
      await reloadCatalog();
      toast(service ? 'Serviço atualizado' : 'Serviço criado');
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={service ? 'Editar serviço' : 'Novo serviço'}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" type="button" onClick={onClose}>
            Voltar
          </Button>
          <Button variant="primary" type="submit" form="service-form" busy={saving}>
            {service ? 'Salvar alterações' : 'Criar serviço'}
          </Button>
        </>
      }
    >
      <form id="service-form" className="form" onSubmit={submit} noValidate>
        <Field label="Nome" error={errors.name}>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="form-row">
          <Field label="Valor (R$)" error={errors.price}>
            <Input inputMode="decimal" value={price} placeholder="45,00" onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ''))} />
          </Field>
          <Field label="Duração" error={errors.duration} hint="Quanto tempo ocupa na agenda.">
            <Select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {[10, 15, 20, 30, 40, 45, 60, 75, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>Aparece na hora de agendar</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={addon} onChange={(e) => setAddon(e.target.checked)} />
          <span>
            É um adicional (como sobrancelha): pode ser somado a um serviço principal ou marcado sozinho. Sem marcar, é
            principal: o cliente escolhe só um por horário.
          </span>
        </label>
      </form>
    </Modal>
  );
}

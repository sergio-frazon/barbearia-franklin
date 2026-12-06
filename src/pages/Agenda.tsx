import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useEditor } from '../components/AppointmentEditor';
import { Button, ErrorNote, Loading, StatusBadge } from '../components/ui';
import { listAppointments, revenueOf } from '../lib/api';
import { capitalize, fmt, hhmm, money } from '../lib/format';
import { atMinutes, isWorkDay, toMinutes } from '../lib/time';
import type { Appointment, Settings } from '../lib/types';
import { useApp, useLoad } from '../state/AppState';

type ViewMode = 'dia' | 'semana' | 'mes';
const WEEK_OPTS = { weekStartsOn: 0 as const };

function rangeFor(mode: ViewMode, d: Date) {
  if (mode === 'dia') return [startOfDay(d), addDays(startOfDay(d), 1)] as const;
  if (mode === 'semana') return [startOfWeek(d, WEEK_OPTS), addDays(endOfWeek(d, WEEK_OPTS), 1)] as const;
  return [startOfWeek(startOfMonth(d), WEEK_OPTS), addDays(endOfWeek(endOfMonth(d), WEEK_OPTS), 1)] as const;
}

function parseDate(s: string | null) {
  if (!s) return new Date();
  const [y, m, d] = s.split('-').map(Number);
  const out = new Date(y, (m || 1) - 1, d || 1);
  return isNaN(out.getTime()) ? new Date() : out;
}

export function Agenda() {
  const { settings } = useApp();
  const [params, setParams] = useSearchParams();
  const mode = (['dia', 'semana', 'mes'].includes(params.get('ver') ?? '') ? params.get('ver') : 'dia') as ViewMode;
  const date = parseDate(params.get('data'));
  const dateKey = format(date, 'yyyy-MM-dd');
  const go = (m: ViewMode, d: Date) => setParams({ ver: m, data: format(d, 'yyyy-MM-dd') }, { replace: true });

  const [from, to] = rangeFor(mode, date);
  const { data, error, loading } = useLoad(() => listAppointments(from, to), [mode, dateKey]);

  const step = (dir: 1 | -1) =>
    go(mode, mode === 'dia' ? addDays(date, dir) : mode === 'semana' ? addWeeks(date, dir) : addMonths(date, dir));

  const title =
    mode === 'dia'
      ? capitalize(fmt(date, "EEEE, d 'de' MMMM"))
      : mode === 'semana'
        ? `${fmt(from, "d 'de' MMM")} a ${fmt(addDays(to, -1), "d 'de' MMM")}`
        : capitalize(fmt(date, "MMMM 'de' yyyy"));

  return (
    <div className="page agenda">
      <header className="page-head agenda-head">
        <div>
          <p className="page-date">{title}</p>
          <h1 className="page-title">Agenda</h1>
        </div>
        <div className="agenda-tools">
          <div className="segmented" role="tablist" aria-label="Visualização">
            {(
              [
                ['dia', 'Dia'],
                ['semana', 'Semana'],
                ['mes', 'Mês'],
              ] as const
            ).map(([m, label]) => (
              <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'is-on' : ''} onClick={() => go(m, date)}>
                {label}
              </button>
            ))}
          </div>
          <div className="stepper">
            <button className="icon-btn" onClick={() => step(-1)} aria-label="Anterior">
              <ChevronLeft size={20} />
            </button>
            <Button variant="quiet" onClick={() => go(mode, new Date())}>
              Hoje
            </Button>
            <button className="icon-btn" onClick={() => step(1)} aria-label="Próximo">
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      </header>

      <div className="legend" aria-label="Legenda">
        <span className="legend-item s-agendado">Agendado</span>
        <span className="legend-item s-concluido">Concluído</span>
        <span className="legend-item s-cancelado">Cancelado</span>
        <span className="legend-item s-livre">Livre</span>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && !data ? (
        <Loading />
      ) : data && settings ? (
        mode === 'dia' ? (
          <DayView day={date} list={data} settings={settings} />
        ) : mode === 'semana' ? (
          <WeekView start={from} list={data} settings={settings} onDay={(d) => go('dia', d)} />
        ) : (
          <MonthView month={date} start={from} end={to} list={data} onDay={(d) => go('dia', d)} />
        )
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- tempo
function useNow() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function gridBounds(settings: Settings, list: Appointment[], days: Date[]) {
  let open = toMinutes(settings.open_time);
  let close = toMinutes(settings.close_time);
  for (const a of list) {
    if (a.status === 'cancelado' || !days.some((d) => isSameDay(d, new Date(a.starts_at)))) continue;
    const s = new Date(a.starts_at);
    const e = new Date(a.ends_at);
    open = Math.min(open, s.getHours() * 60 + s.getMinutes());
    close = Math.max(close, isSameDay(s, e) ? e.getHours() * 60 + e.getMinutes() : 24 * 60);
  }
  open = Math.floor(open / settings.slot_minutes) * settings.slot_minutes;
  close = Math.ceil(close / settings.slot_minutes) * settings.slot_minutes;
  return { open, close };
}

interface ColumnProps {
  day: Date;
  list: Appointment[];
  settings: Settings;
  open: number;
  close: number;
  pxPerMin: number;
  compact?: boolean;
}

function DayColumn({ day, list, settings, open, close, pxPerMin, compact }: ColumnProps) {
  const { openNew, openAppointment } = useEditor();
  const now = useNow();
  const items = list.filter((a) => a.status !== 'cancelado' && isSameDay(new Date(a.starts_at), day));
  const slotH = settings.slot_minutes * pxPerMin;

  const slots = [];
  for (let m = open; m < close; m += settings.slot_minutes) {
    const start = atMinutes(day, m);
    const end = atMinutes(day, m + settings.slot_minutes);
    const busy = items.some((a) => new Date(a.starts_at) < end && new Date(a.ends_at) > start);
    slots.push({ m, start, busy });
  }

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const showNow = isToday(day) && nowMin >= open && nowMin <= close;
  const off = !isWorkDay(day, settings);

  return (
    <div className={`col ${off ? 'is-off' : ''}`} style={{ height: (close - open) * pxPerMin }}>
      {slots.map((s) =>
        s.busy ? (
          <div key={s.m} className="cell" style={{ height: slotH }} />
        ) : (
          <button
            key={s.m}
            className={`cell cell-free ${s.start < now ? 'is-past' : ''}`}
            style={{ height: slotH }}
            onClick={() => openNew({ start: s.start })}
            aria-label={`Agendar às ${format(s.start, 'HH:mm')}`}
          >
            {!compact && <span>{format(s.start, 'HH:mm')} livre</span>}
          </button>
        ),
      )}
      {items.map((a) => {
        const s = new Date(a.starts_at);
        const e = new Date(a.ends_at);
        const top = (s.getHours() * 60 + s.getMinutes() - open) * pxPerMin;
        const endMin = isSameDay(s, e) ? e.getHours() * 60 + e.getMinutes() : 24 * 60;
        const h = Math.max((endMin - (s.getHours() * 60 + s.getMinutes())) * pxPerMin - 3, 22);
        return (
          <button
            key={a.id}
            className={`event s-${a.status} ${compact ? 'is-compact' : ''} ${h < 44 ? 'is-short' : ''}`}
            style={{ top: top + 1, height: h }}
            onClick={() => openAppointment(a)}
          >
            <span className="event-time num">
              {hhmm(s)}
              {!compact && `–${hhmm(e)}`}
            </span>
            <span className="event-name">{a.client?.full_name ?? 'Cliente'}</span>
            {!compact && <span className="event-service">{a.service_name}</span>}
          </button>
        );
      })}
      {showNow && <div className="now-line" style={{ top: (nowMin - open) * pxPerMin }} aria-hidden />}
    </div>
  );
}

function Hours({ open, close, step, pxPerMin }: { open: number; close: number; step: number; pxPerMin: number }) {
  const marks = [];
  for (let m = open; m < close; m += step) marks.push(m);
  return (
    <div className="hours" aria-hidden>
      {marks.map((m) => (
        <span key={m} style={{ height: step * pxPerMin }}>
          {m % 60 === 0 ? `${String(m / 60).padStart(2, '0')}:00` : ''}
        </span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ dia
function DayView({ day, list, settings }: { day: Date; list: Appointment[]; settings: Settings }) {
  const { openAppointment } = useEditor();
  const { open, close } = gridBounds(settings, list, [day]);
  const px = 1.8;
  const cancelled = list.filter((a) => a.status === 'cancelado');
  const active = list.filter((a) => a.status !== 'cancelado');
  const busyMin = active.reduce((s, a) => s + (new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60000, 0);
  const totalMin = toMinutes(settings.close_time) - toMinutes(settings.open_time);
  const freeMin = Math.max(totalMin - busyMin, 0);
  const freeText = `${Math.floor(freeMin / 60)} h${freeMin % 60 ? ` ${Math.round(freeMin % 60)} min` : ''}`;
  const count = active.length === 0 ? 'Nenhum atendimento' : `${active.length} ${active.length === 1 ? 'atendimento' : 'atendimentos'}`;
  const received = revenueOf(list);

  return (
    <>
      <p className="day-summary">
        {isWorkDay(day, settings)
          ? `${count}, ${freeText} livres. Toque num horário livre para agendar.`
          : `${count}. Dia de folga pelo seu horário de trabalho.`}
        {received > 0 && ` Recebido: ${money(received)}.`}
      </p>
      <div className="timegrid is-day">
        <Hours open={open} close={close} step={settings.slot_minutes} pxPerMin={px} />
        <DayColumn day={day} list={list} settings={settings} open={open} close={close} pxPerMin={px} />
      </div>
      {cancelled.length > 0 && (
        <section className="block">
          <h2 className="block-title">Cancelados neste dia</h2>
          <ul className="appt-list">
            {cancelled.map((a) => (
              <li key={a.id}>
                <button className="appt-row" onClick={() => openAppointment(a)}>
                  <span className="appt-time num">{hhmm(a.starts_at)}</span>
                  <span className="appt-who">
                    <strong>{a.client?.full_name}</strong>
                  </span>
                  <span className="appt-what">{a.service_name}</span>
                  <StatusBadge status={a.status} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// --------------------------------------------------------------- semana
function WeekView({ start, list, settings, onDay }: { start: Date; list: Appointment[]; settings: Settings; onDay: (d: Date) => void }) {
  const days = eachDayOfInterval({ start, end: addDays(start, 6) });
  const { open, close } = gridBounds(settings, list, days);
  const px = 1.3;
  return (
    <div className="week-scroll">
      <div className="week">
        <div className="week-head">
          <span />
          {days.map((d) => {
            const count = list.filter((a) => a.status !== 'cancelado' && isSameDay(new Date(a.starts_at), d)).length;
            return (
              <button key={d.toISOString()} className={`week-day ${isToday(d) ? 'is-today' : ''}`} onClick={() => onDay(d)}>
                <span>{capitalize(fmt(d, 'EEE'))}</span>
                <strong className="num">{fmt(d, 'd')}</strong>
                <small>{count ? `${count} ${count === 1 ? 'cliente' : 'clientes'}` : 'livre'}</small>
              </button>
            );
          })}
        </div>
        <div className="timegrid is-week">
          <Hours open={open} close={close} step={settings.slot_minutes} pxPerMin={px} />
          {days.map((d) => (
            <DayColumn key={d.toISOString()} day={d} list={list} settings={settings} open={open} close={close} pxPerMin={px} compact />
          ))}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ mês
function MonthView({
  month,
  start,
  end,
  list,
  onDay,
}: {
  month: Date;
  start: Date;
  end: Date;
  list: Appointment[];
  onDay: (d: Date) => void;
}) {
  const { settings } = useApp();
  const days = useMemo(() => eachDayOfInterval({ start, end: addDays(end, -1) }), [start, end]);
  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of list) {
      const k = format(new Date(a.starts_at), 'yyyy-MM-dd');
      map.set(k, [...(map.get(k) ?? []), a]);
    }
    return map;
  }, [list]);
  const weekdays = days.slice(0, 7).map((d) => capitalize(fmt(d, 'EEE')));

  return (
    <div className="month">
      {weekdays.map((w) => (
        <span key={w} className="month-wd">
          {w}
        </span>
      ))}
      {days.map((d) => {
        const items = byDay.get(format(d, 'yyyy-MM-dd')) ?? [];
        const n = (s: Appointment['status']) => items.filter((a) => a.status === s).length;
        const ag = n('agendado');
        const co = n('concluido');
        const ca = n('cancelado');
        const off = settings && !isWorkDay(d, settings);
        return (
          <button
            key={d.toISOString()}
            className={`month-day ${isSameMonth(d, month) ? '' : 'is-out'} ${isToday(d) ? 'is-today' : ''} ${off ? 'is-off' : ''}`}
            onClick={() => onDay(d)}
            aria-label={`${fmt(d, "d 'de' MMMM")}: ${ag} agendados, ${co} concluídos, ${ca} cancelados`}
          >
            <span className="month-num num">{fmt(d, 'd')}</span>
            <span className="month-marks">
              {ag > 0 && <span className="mark s-agendado">{ag}</span>}
              {co > 0 && <span className="mark s-concluido">{co}</span>}
              {ca > 0 && <span className="mark s-cancelado">{ca}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

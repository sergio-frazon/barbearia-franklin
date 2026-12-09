import { CalendarCheck, Check, Clock, RefreshCw, Scissors } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { BRAND, PHOTOS, serviceImage } from '../brand';
import { capitalize, fmt, formatPhone, money, onlyDigits } from '../lib/format';
import {
  book,
  BookingError,
  getBookingInfo,
  getBusy,
  nextWorkDays,
  publicSlots,
  type Booked,
  type BookingInfo,
  type Busy,
} from '../lib/publicApi';
import { isConfigured } from '../lib/supabase';

/** data 'yyyy-mm-dd' como Date ao meio-dia local, só para rótulos */
const asDate = (day: string) => new Date(`${day}T12:00:00`);

/**
 * Página pública: o cliente escolhe serviço, dia e horário e informa
 * nome e WhatsApp. Sem login. Horários já ocupados aparecem riscados.
 */
export function Agendar() {
  const [info, setInfo] = useState<BookingInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [serviceId, setServiceId] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [trap, setTrap] = useState(''); // campo invisível: só robôs preenchem

  const [busy, setBusy] = useState<Busy[] | null>(null);
  const [busyError, setBusyError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<Booked | null>(null);
  const [tick, setTick] = useState(0);

  const timeRef = useRef<HTMLElement>(null);
  const dataRef = useRef<HTMLElement>(null);

  useEffect(() => {
    document.title = `Agendar horário · ${BRAND.barber}`;
  }, []);

  const loadInfo = useCallback(() => {
    setLoadError(null);
    if (!isConfigured) {
      setLoadError('Agendamento indisponível no momento.');
      return;
    }
    getBookingInfo()
      .then(setInfo)
      .catch((e: BookingError) => setLoadError(e.message));
  }, []);
  useEffect(loadInfo, [loadInfo]);

  const services = info?.services ?? [];
  const service = services.find((s) => s.id === serviceId) ?? null;
  const days = useMemo(() => (info?.work_days ? nextWorkDays(info.work_days, 14) : []), [info]);

  // baixa as fotos dos serviços antes do clique, para trocar sem atraso
  useEffect(() => {
    for (const s of services) {
      const src = serviceImage(s.name);
      if (src) new Image().src = src;
    }
  }, [services]);

  // escolhe o primeiro dia automaticamente
  useEffect(() => {
    if (!day && days.length) setDay(days[0]);
  }, [days, day]);

  // horários ocupados do dia escolhido; atualiza a cada 30 s e ao voltar para a aba
  useEffect(() => {
    if (!day || !info?.enabled) return;
    let alive = true;
    const load = () =>
      getBusy(day)
        .then((b) => {
          if (!alive) return;
          setBusy(b);
          setBusyError(null);
        })
        .catch((e: BookingError) => alive && setBusyError(e.message));
    setBusy(null);
    load();
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(), 30_000);
    const onVis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [day, info, tick]);

  // relógio: horários de hoje que ficam no passado somem
  const [, setNow] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNow((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const slots = useMemo(
    () => (info && day && service && busy ? publicSlots(day, info, service.duration_min, busy) : []),
    [info, day, service, busy],
  );
  const freeCount = slots.filter((s) => s.free).length;

  // se o horário escolhido foi ocupado por outra pessoa, desmarca
  useEffect(() => {
    if (time && slots.length && !slots.some((s) => s.time === time && s.free)) setTime(null);
  }, [slots, time]);

  const pickService = (id: string) => {
    setServiceId(id);
    setTime(null);
    setErrors((e) => ({ ...e, service: '' }));
    // mostra a foto do serviço, que fica logo abaixo da lista
    window.setTimeout(
      () => document.querySelector('.bk-service-photo')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      80,
    );
  };

  const pickTime = (t: string) => {
    setTime(t);
    setErrors((e) => ({ ...e, time: '' }));
    window.setTimeout(() => dataRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setSubmitError(null);
    const errs: Record<string, string> = {};
    const cleanName = name.trim().replace(/\s+/g, ' ');
    const digits = onlyDigits(phone);
    if (!service) errs.service = 'Escolha um serviço.';
    if (!day || !time) errs.time = 'Escolha um horário livre.';
    if (cleanName.length < 2) errs.name = 'Informe seu nome.';
    if (digits.length < 10 || digits.length > 11) errs.phone = 'Informe o WhatsApp com DDD.';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    // robô preencheu o campo escondido: finge sucesso e não grava nada
    if (trap) {
      setDone({ id: '', starts_at: '', ends_at: '', service_name: service!.name, price: service!.price });
      return;
    }

    setSending(true);
    try {
      const b = await book({ name: cleanName, phone: digits, serviceId: service!.id, day: day!, time: time! });
      setDone(b);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      const err = e as BookingError;
      setSubmitError(err.message);
      if (err.code === 'SLOT_TAKEN' || err.code === 'INVALID_TIME') {
        setTime(null);
        setTick((t) => t + 1);
        timeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (err.code === 'INVALID_SERVICE') {
        setServiceId(null);
        loadInfo();
      }
    } finally {
      setSending(false);
    }
  };

  const restart = () => {
    setDone(null);
    setTime(null);
    setServiceId(null);
    setSubmitError(null);
    setTick((t) => t + 1);
    window.scrollTo({ top: 0 });
  };

  // ------------------------------------------------------------- render
  const header = (
    <header className="bk-head">
      <div className="bk-photo" style={{ backgroundImage: `url(${PHOTOS.agendar})` }} aria-hidden />
      <div className="bk-head-text">
        <p className="bk-shop">{BRAND.shop}</p>
        <h1 className="bk-title">Agende com o {BRAND.barber}</h1>
        <p className="bk-sub">Escolha o serviço, o dia e um horário livre. Leva menos de um minuto.</p>
      </div>
    </header>
  );

  if (loadError) {
    return (
      <div className="bk">
        {header}
        <main className="bk-body">
          <div className="bk-notice">
            <p>{loadError}</p>
            <button type="button" className="btn btn-ghost" onClick={loadInfo}>
              <RefreshCw size={16} aria-hidden />
              <span>Tentar de novo</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="bk">
        {header}
        <main className="bk-body">
          <div className="bk-loading">
            <span className="spinner" aria-hidden /> Carregando horários…
          </div>
        </main>
      </div>
    );
  }

  if (!info.enabled || !services.length) {
    return (
      <div className="bk">
        {header}
        <main className="bk-body">
          <div className="bk-notice">
            <p className="bk-notice-title">Agendamento online pausado</p>
            <p>No momento os horários não estão abertos pelo site. Fale direto com o {BRAND.barber}.</p>
          </div>
        </main>
      </div>
    );
  }

  if (done) {
    return (
      <div className="bk">
        {header}
        <main className="bk-body">
          <section className="bk-done" aria-live="polite">
            <span className="bk-done-icon" aria-hidden>
              <Check size={28} />
            </span>
            <h2>Horário marcado</h2>
            {done.starts_at && (
              <p className="bk-done-when">
                {capitalize(fmt(done.starts_at, "EEEE, d 'de' MMMM"))}
                <br />
                <strong>às {fmt(done.starts_at, 'HH:mm')}</strong>
              </p>
            )}
            <p className="bk-done-what">
              {done.service_name} · <span className="num">{money(done.price)}</span>
            </p>
            <p className="bk-done-note">
              Pagamento na barbearia. Se precisar desmarcar ou mudar o horário, avise o {BRAND.barber} pelo WhatsApp.
            </p>
            <button type="button" className="btn btn-ghost" onClick={restart}>
              <CalendarCheck size={16} aria-hidden />
              <span>Marcar outro horário</span>
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="bk">
      {header}
      <form className="bk-body" onSubmit={submit} noValidate>
        {/* 1. serviço */}
        <section className="bk-step" aria-labelledby="bk-s1">
          <h2 id="bk-s1" className="bk-step-title">
            <span className="bk-n">1</span> Serviço
          </h2>
          <div className="bk-services" role="radiogroup" aria-label="Serviço">
            {services.map((s) => (
              <button
                type="button"
                key={s.id}
                role="radio"
                aria-checked={s.id === serviceId}
                className={`bk-service ${s.id === serviceId ? 'is-on' : ''}`}
                onClick={() => pickService(s.id)}
              >
                <span className="bk-service-name">{s.name}</span>
                <span className="bk-service-meta">
                  <span className="num">{money(s.price)}</span>
                  <span>
                    <Clock size={13} aria-hidden /> {s.duration_min} min
                  </span>
                </span>
              </button>
            ))}
          </div>
          {service && serviceImage(service.name) && (
            <figure className="bk-service-photo" key={service.id}>
              <img src={serviceImage(service.name)} alt={`Exemplo de ${service.name}`} />
              <figcaption>{service.name}</figcaption>
            </figure>
          )}
          {errors.service && <p className="field-error">{errors.service}</p>}
        </section>

        {/* 2. dia */}
        <section className="bk-step" aria-labelledby="bk-s2">
          <h2 id="bk-s2" className="bk-step-title">
            <span className="bk-n">2</span> Dia
          </h2>
          <div className="bk-days" role="radiogroup" aria-label="Dia">
            {days.map((d, i) => {
              const dt = asDate(d);
              return (
                <button
                  type="button"
                  key={d}
                  role="radio"
                  aria-checked={d === day}
                  className={`bk-day ${d === day ? 'is-on' : ''}`}
                  onClick={() => {
                    setDay(d);
                    setTime(null);
                  }}
                >
                  <span className="bk-day-wd">{i === 0 && isToday(d) ? 'Hoje' : capitalize(fmt(dt, 'EEEE').slice(0, 3))}</span>
                  <span className="bk-day-n">{fmt(dt, 'd')}</span>
                  <span className="bk-day-m">{fmt(dt, 'MMM').replace('.', '')}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. horário */}
        <section className="bk-step" aria-labelledby="bk-s3" ref={timeRef}>
          <h2 id="bk-s3" className="bk-step-title">
            <span className="bk-n">3</span> Horário
          </h2>
          {!service ? (
            <p className="bk-hint">
              <Scissors size={15} aria-hidden /> Escolha um serviço para ver os horários.
            </p>
          ) : busyError ? (
            <div className="bk-notice is-inline">
              <p>{busyError}</p>
              <button type="button" className="btn btn-quiet" onClick={() => setTick((t) => t + 1)}>
                Tentar de novo
              </button>
            </div>
          ) : !busy ? (
            <div className="bk-loading">
              <span className="spinner" aria-hidden /> Buscando horários…
            </div>
          ) : !slots.length || !freeCount ? (
            <p className="bk-hint">Sem horários livres neste dia para esse serviço. Escolha outro dia.</p>
          ) : (
            <>
              <div className="slot-grid bk-slots">
                {slots.map((s) => (
                  <button
                    type="button"
                    key={s.time}
                    className={`slot ${s.time === time ? 'is-on' : ''}`}
                    disabled={!s.free}
                    aria-pressed={s.time === time}
                    aria-label={s.free ? `${s.time}, livre` : `${s.time}, ocupado`}
                    onClick={() => pickTime(s.time)}
                  >
                    {s.time}
                  </button>
                ))}
              </div>
              <p className="bk-legend">
                <span className="bk-key is-free" /> livre
                <span className="bk-key is-taken" /> ocupado
              </p>
            </>
          )}
          {errors.time && <p className="field-error">{errors.time}</p>}
        </section>

        {/* 4. dados */}
        <section className="bk-step" aria-labelledby="bk-s4" ref={dataRef}>
          <h2 id="bk-s4" className="bk-step-title">
            <span className="bk-n">4</span> Seus dados
          </h2>
          <div className="bk-fields">
            <label className={`field ${errors.name ? 'has-error' : ''}`}>
              <span className="field-label">Nome</span>
              <input
                className="input"
                autoComplete="name"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Como você se chama"
              />
              {errors.name && <span className="field-error">{errors.name}</span>}
            </label>
            <label className={`field ${errors.phone ? 'has-error' : ''}`}>
              <span className="field-label">WhatsApp</span>
              <input
                className="input"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => setPhone(formatPhone(e.target.value))}
                placeholder="(11) 98765-4321"
              />
              {errors.phone && <span className="field-error">{errors.phone}</span>}
            </label>
            <label className="bk-trap" aria-hidden>
              Site
              <input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
            </label>
          </div>
        </section>

        {submitError && (
          <p className="bk-submit-error" role="alert">
            {submitError}
          </p>
        )}
        <div className="bk-bar">
          <div className="bk-bar-summary">
            {service ? (
              <>
                <strong>{service.name}</strong>
                <span>
                  {day && time ? `${capitalize(fmt(asDate(day), 'EEEE').slice(0, 3))}, ${fmt(asDate(day), "d 'de' MMM")} às ${time}` : 'Escolha um horário'}
                  {' · '}
                  <span className="num">{money(service.price)}</span>
                </span>
              </>
            ) : (
              <span>Escolha um serviço</span>
            )}
          </div>
          <button type="submit" className="btn btn-primary bk-confirm" disabled={sending}>
            {sending ? <span className="spinner" aria-hidden /> : <Check size={18} aria-hidden />}
            <span>Confirmar</span>
          </button>
        </div>
      </form>
    </div>
  );
}

function isToday(day: string) {
  const d = new Date();
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return day === local;
}

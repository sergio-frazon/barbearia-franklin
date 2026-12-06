import { addDays, differenceInMinutes, endOfMonth, isToday, startOfDay, startOfMonth } from 'date-fns';
import { MessageCircle, Plus } from 'lucide-react';
import { useState } from 'react';
import { PHOTOS } from '../brand';
import { useEditor } from '../components/AppointmentEditor';
import { Button, Empty, ErrorNote, Loading, StatusBadge } from '../components/ui';
import { countClients, listAppointments, nextAppointments, revenueOf } from '../lib/api';
import { capitalize, firstName, fmt, formatPhone, hhmm, money, whatsappLink } from '../lib/format';
import type { Appointment } from '../lib/types';
import { useLoad } from '../state/AppState';

function relative(a: Appointment) {
  const start = new Date(a.starts_at);
  const mins = differenceInMinutes(start, new Date());
  if (mins <= 0) return 'Em atendimento agora';
  if (mins < 60) return `Daqui a ${mins} min`;
  if (isToday(start)) return `Daqui a ${Math.floor(mins / 60)} h ${mins % 60 ? `${mins % 60} min` : ''}`.trim();
  return capitalize(fmt(start, "EEEE, d 'de' MMM"));
}

export function Painel() {
  const { openNew, openAppointment } = useEditor();
  const [photoOk, setPhotoOk] = useState(true);
  const today = startOfDay(new Date());

  const { data, error, loading } = useLoad(async () => {
    const [todayList, monthList, upcoming, clients] = await Promise.all([
      listAppointments(today, addDays(today, 1)),
      listAppointments(startOfMonth(today), addDays(endOfMonth(today), 1), { status: 'concluido', paid: true }),
      nextAppointments(8),
      countClients(),
    ]);
    return { todayList, monthList, upcoming, clients };
  }, []);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return null;

  const active = data.todayList.filter((a) => a.status !== 'cancelado');
  const done = data.todayList.filter((a) => a.status === 'concluido');
  const next = data.upcoming[0];
  const rest = data.upcoming.slice(1);
  const pendingPay = done.filter((a) => !a.paid);

  return (
    <div className="page painel">
      <header className="page-head">
        <div>
          <p className="page-date">{capitalize(fmt(today, "EEEE, d 'de' MMMM"))}</p>
          <h1 className="page-title">Hoje</h1>
        </div>
      </header>

      <section className={`next ${photoOk ? 'has-photo' : ''}`} aria-labelledby="next-h">
        {photoOk && <img className="next-photo" src={PHOTOS.hoje} alt="" onError={() => setPhotoOk(false)} />}
        <div className="next-body">
          <h2 id="next-h" className="next-label">Próximo cliente</h2>
          {next ? (
            <>
              <button className="next-main" onClick={() => openAppointment(next)}>
                <span className="next-time">{hhmm(next.starts_at)}</span>
                <span className="next-name">{next.client?.full_name ?? 'Cliente'}</span>
                <span className="next-service">
                  {next.service_name}, {money(next.price)}
                </span>
              </button>
              <div className="next-foot">
                <span className="next-when">{relative(next)}</span>
                {next.client && (
                  <a className="link-inline" href={whatsappLink(next.client.phone)} target="_blank" rel="noreferrer">
                    <MessageCircle size={16} /> Chamar {firstName(next.client.full_name)} no WhatsApp
                  </a>
                )}
              </div>
            </>
          ) : (
            <div className="next-empty">
              <p>Nenhum atendimento marcado daqui pra frente.</p>
              <Button variant="primary" icon={<Plus size={18} />} onClick={() => openNew()}>
                Novo agendamento
              </Button>
            </div>
          )}
        </div>
      </section>

      <section className="ledger" aria-label="Resumo">
        <div className="ledger-cell">
          <span className="ledger-value num">{active.length}</span>
          <span className="ledger-label">agendamentos hoje</span>
        </div>
        <div className="ledger-cell">
          <span className="ledger-value num">{done.length}</span>
          <span className="ledger-label">concluídos hoje</span>
        </div>
        <div className="ledger-cell">
          <span className="ledger-value num">{data.clients}</span>
          <span className="ledger-label">clientes cadastrados</span>
        </div>
        <div className="ledger-cell is-money">
          <span className="ledger-value num">{money(revenueOf(data.todayList))}</span>
          <span className="ledger-label">faturamento hoje</span>
        </div>
        <div className="ledger-cell is-money">
          <span className="ledger-value num">{money(revenueOf(data.monthList))}</span>
          <span className="ledger-label">faturamento em {fmt(today, 'MMMM')}</span>
        </div>
      </section>

      {pendingPay.length > 0 && (
        <p className="notice">
          {pendingPay.length === 1 ? '1 atendimento concluído hoje ainda não foi pago' : `${pendingPay.length} atendimentos concluídos hoje ainda não foram pagos`}
          {' '}e não entra no faturamento até ser registrado.
        </p>
      )}

      <section className="block">
        <h2 className="block-title">Próximos atendimentos</h2>
        {rest.length === 0 ? (
          <Empty title={next ? 'Depois desse, a agenda está livre.' : 'Agenda livre.'}>Os próximos agendamentos aparecem aqui.</Empty>
        ) : (
          <ul className="appt-list">
            {rest.map((a) => (
              <li key={a.id}>
                <button className="appt-row" onClick={() => openAppointment(a)}>
                  <span className="appt-time num">
                    {hhmm(a.starts_at)}
                    {!isToday(new Date(a.starts_at)) && <small>{fmt(a.starts_at, 'dd/MM')}</small>}
                  </span>
                  <span className="appt-who">
                    <strong>{a.client?.full_name}</strong>
                    <span className="muted">
                      {a.client && formatPhone(a.client.phone)}
                      {a.source === 'site' && <span className="site-tag">site</span>}
                    </span>
                  </span>
                  <span className="appt-what">{a.service_name}</span>
                  <StatusBadge status={a.status} paid={a.paid} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

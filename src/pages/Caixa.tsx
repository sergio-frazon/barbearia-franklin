import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useEditor } from '../components/AppointmentEditor';
import { Button, Empty, ErrorNote, Loading, useToast } from '../components/ui';
import { appointmentItems, listAppointments, revenueOf, setPaid } from '../lib/api';
import { capitalize, fmt, hhmm, money } from '../lib/format';
import { useApp, useLoad } from '../state/AppState';

type Period = 'dia' | 'semana' | 'mes';
const WEEK = { weekStartsOn: 0 as const };

function range(p: Period, d: Date): [Date, Date] {
  if (p === 'dia') return [startOfDay(d), addDays(startOfDay(d), 1)];
  if (p === 'semana') return [startOfWeek(d, WEEK), addDays(endOfWeek(d, WEEK), 1)];
  return [startOfMonth(d), addDays(endOfMonth(d), 1)];
}

export function Caixa() {
  const { refresh } = useApp();
  const toast = useToast();
  const { openAppointment } = useEditor();
  const [period, setPeriod] = useState<Period>('mes');
  const [ref, setRef] = useState(new Date());
  const [paying, setPaying] = useState<string | null>(null);
  const [from, to] = range(period, ref);

  const { data, error, loading } = useLoad(() => listAppointments(from, to, { status: 'concluido' }), [period, from.getTime()]);

  const step = (dir: 1 | -1) =>
    setRef(period === 'dia' ? addDays(ref, dir) : period === 'semana' ? addWeeks(ref, dir) : addMonths(ref, dir));

  const label =
    period === 'dia'
      ? capitalize(fmt(from, "EEEE, d 'de' MMMM"))
      : period === 'semana'
        ? `${fmt(from, "d 'de' MMM")} a ${fmt(addDays(to, -1), "d 'de' MMM")}`
        : capitalize(fmt(from, "MMMM 'de' yyyy"));

  const paid = data?.filter((a) => a.paid) ?? [];
  const unpaid = data?.filter((a) => !a.paid) ?? [];
  const total = revenueOf(paid);

  const byService = new Map<string, { n: number; sum: number }>();
  // combos (ex.: cabelo e barba + sobrancelha) entram em cada serviço separado
  paid.forEach((a) =>
    appointmentItems(a).forEach((i) => {
      const cur = byService.get(i.name) ?? { n: 0, sum: 0 };
      byService.set(i.name, { n: cur.n + 1, sum: cur.sum + i.price });
    }),
  );
  const report = [...byService.entries()].sort((a, b) => b[1].sum - a[1].sum);
  const max = report[0]?.[1].sum ?? 1;

  async function markPaid(id: string) {
    setPaying(id);
    try {
      await setPaid(id, true);
      toast('Pagamento registrado');
      refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setPaying(null);
    }
  }

  return (
    <div className="page caixa">
      <header className="page-head agenda-head">
        <div>
          <p className="page-date">{label}</p>
          <h1 className="page-title">Caixa</h1>
        </div>
        <div className="agenda-tools">
          <div className="segmented" role="tablist" aria-label="Período">
            {(
              [
                ['dia', 'Dia'],
                ['semana', 'Semana'],
                ['mes', 'Mês'],
              ] as const
            ).map(([p, l]) => (
              <button key={p} role="tab" aria-selected={period === p} className={period === p ? 'is-on' : ''} onClick={() => setPeriod(p)}>
                {l}
              </button>
            ))}
          </div>
          <div className="stepper">
            <button className="icon-btn" onClick={() => step(-1)} aria-label="Período anterior">
              <ChevronLeft size={20} />
            </button>
            <Button variant="quiet" onClick={() => setRef(new Date())}>
              Atual
            </Button>
            <button className="icon-btn" onClick={() => step(1)} aria-label="Próximo período">
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      </header>

      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && !data ? (
        <Loading />
      ) : (
        <>
          <section className="till" aria-label="Faturamento">
            <span className="till-label">Faturamento</span>
            <span className="till-value num">{money(total)}</span>
            <span className="till-foot">
              {paid.length} {paid.length === 1 ? 'serviço realizado e pago' : 'serviços realizados e pagos'}
              {paid.length > 0 && `, ticket médio de ${money(total / paid.length)}`}
            </span>
          </section>

          {unpaid.length > 0 && (
            <section className="block">
              <h2 className="block-title">A receber ({money(revenueOf(unpaid.map((a) => ({ ...a, paid: true }))))})</h2>
              <p className="muted">Concluídos sem pagamento registrado. Não entram no faturamento até você registrar.</p>
              <ul className="appt-list">
                {unpaid.map((a) => (
                  <li key={a.id} className="appt-row is-static">
                    <span className="appt-time num">
                      {fmt(a.starts_at, 'dd/MM')}
                      <small>{hhmm(a.starts_at)}</small>
                    </span>
                    <span className="appt-who">
                      <strong>{a.client?.full_name}</strong>
                      <span className="muted">
                        {a.service_name}, {money(a.price)}
                      </span>
                    </span>
                    <Button variant="success" busy={paying === a.id} onClick={() => markPaid(a.id)}>
                      Registrar pagamento
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="two-col">
            <section className="block">
              <h2 className="block-title">Por serviço</h2>
              {report.length === 0 ? (
                <Empty title="Nenhum serviço pago neste período.">Conclua um atendimento e registre o pagamento para ele aparecer aqui.</Empty>
              ) : (
                <table className="report">
                  <thead>
                    <tr>
                      <th scope="col">Serviço</th>
                      <th scope="col" className="r">
                        Qtd.
                      </th>
                      <th scope="col" className="r">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.map(([name, v]) => (
                      <tr key={name}>
                        <td>
                          {name}
                          <span className="bar-track">
                            <span className="bar-fill" style={{ width: `${(v.sum / max) * 100}%` }} />
                          </span>
                        </td>
                        <td className="r num">{v.n}</td>
                        <td className="r num">{money(v.sum)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total</th>
                      <td className="r num">{paid.length}</td>
                      <td className="r num">{money(total)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </section>

            <section className="block">
              <h2 className="block-title">Recebimentos</h2>
              {paid.length === 0 ? (
                <p className="muted">Nada recebido neste período.</p>
              ) : (
                <ul className="appt-list">
                  {[...paid].reverse().map((a) => (
                    <li key={a.id}>
                      <button className="appt-row" onClick={() => openAppointment(a)}>
                        <span className="appt-time num">
                          {fmt(a.starts_at, 'dd/MM')}
                          <small>{hhmm(a.starts_at)}</small>
                        </span>
                        <span className="appt-who">
                          <strong>{a.client?.full_name}</strong>
                          <span className="muted">{a.service_name}</span>
                        </span>
                        <span className="appt-price num">{money(a.price)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

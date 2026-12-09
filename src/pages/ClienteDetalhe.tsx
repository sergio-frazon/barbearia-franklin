import { ArrowLeft, CalendarPlus, MessageCircle, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useEditor } from '../components/AppointmentEditor';
import { ClientForm } from '../components/ClientForm';
import { Button, Empty, ErrorNote, Loading, StatusBadge, useToast } from '../components/ui';
import { appointmentItems, deleteClient, getClient, listClientAppointments, revenueOf } from '../lib/api';
import { fmt, formatPhone, hhmm, money, whatsappLink } from '../lib/format';
import { useApp, useLoad } from '../state/AppState';

export function ClienteDetalhe() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { refresh } = useApp();
  const { openNew, openAppointment } = useEditor();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data, error, loading } = useLoad(async () => {
    const [client, history] = await Promise.all([getClient(id), listClientAppointments(id)]);
    return { client, history };
  }, [id]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data?.client)
    return (
      <Empty title="Cliente não encontrado." action={<Link to="/clientes">Voltar para clientes</Link>}>
        Ele pode ter sido excluído.
      </Empty>
    );

  const { client, history } = data;
  const done = history.filter((a) => a.status === 'concluido');
  const last = done[0];
  const now = new Date();
  const upcoming = history.filter((a) => a.status === 'agendado' && new Date(a.starts_at) >= now).reverse();

  const counts = new Map<string, number>();
  done.forEach((a) => appointmentItems(a).forEach((i) => counts.set(i.name, (counts.get(i.name) ?? 0) + 1)));
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const maxCount = top[0]?.[1] ?? 1;

  async function remove() {
    setDeleting(true);
    try {
      await deleteClient(client!.id);
      toast('Cliente excluído');
      refresh();
      navigate('/clientes');
    } catch (e) {
      toast((e as Error).message, 'error');
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="page">
      <Link to="/clientes" className="back">
        <ArrowLeft size={18} /> Clientes
      </Link>

      <header className="page-head client-head">
        <div>
          <p className="page-date">Cliente desde {fmt(client.created_at, "d 'de' MMMM 'de' yyyy")}</p>
          <h1 className="page-title">{client.full_name}</h1>
          <a className="link-inline" href={whatsappLink(client.phone)} target="_blank" rel="noreferrer">
            <MessageCircle size={16} /> {formatPhone(client.phone)}
          </a>
        </div>
        <div className="row wrap">
          <Button variant="primary" icon={<CalendarPlus size={18} />} onClick={() => openNew({ client })}>
            Agendar
          </Button>
          <Button icon={<Pencil size={16} />} onClick={() => setEditing(true)}>
            Editar
          </Button>
        </div>
      </header>

      {client.notes && <p className="client-notes pre">{client.notes}</p>}

      <section className="ledger is-client" aria-label="Resumo do cliente">
        <div className="ledger-cell">
          <span className="ledger-value num">{done.length}</span>
          <span className="ledger-label">{done.length === 1 ? 'visita' : 'visitas'}</span>
        </div>
        <div className="ledger-cell">
          <span className="ledger-value">{last ? fmt(last.starts_at, 'dd/MM/yy') : '—'}</span>
          <span className="ledger-label">último atendimento</span>
        </div>
        <div className="ledger-cell is-money">
          <span className="ledger-value num">{money(revenueOf(history))}</span>
          <span className="ledger-label">total gasto</span>
        </div>
      </section>

      <div className="two-col">
        <section className="block">
          <h2 className="block-title">Serviços mais feitos</h2>
          {top.length === 0 ? (
            <p className="muted">Aparece aqui depois do primeiro atendimento concluído.</p>
          ) : (
            <ul className="bars">
              {top.map(([name, n]) => (
                <li key={name}>
                  <span className="bar-label">{name}</span>
                  <span className="bar-track">
                    <span className="bar-fill" style={{ width: `${(n / maxCount) * 100}%` }} />
                  </span>
                  <span className="bar-value num">{n}×</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="block">
          <h2 className="block-title">Histórico</h2>
          {history.length === 0 ? (
            <Empty title="Nenhum atendimento ainda." action={<Button onClick={() => openNew({ client })}>Agendar agora</Button>} />
          ) : (
            <ul className="appt-list is-dated">
              {[...upcoming, ...history.filter((a) => !upcoming.includes(a))].map((a) => (
                <li key={a.id}>
                  <button className="appt-row" onClick={() => openAppointment(a)}>
                    <span className="appt-time num">
                      {fmt(a.starts_at, 'dd/MM/yy')}
                      <small>{hhmm(a.starts_at)}</small>
                    </span>
                    <span className="appt-who">
                      <strong>{a.service_name}</strong>
                      <span className="muted num">{money(a.price)}</span>
                    </span>
                    <StatusBadge status={a.status} paid={a.paid} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="danger-zone">
        {confirmDelete ? (
          history.length > 0 ? (
            <div className="confirm">
              <p>
                {client.full_name} tem {history.length} {history.length === 1 ? 'atendimento' : 'atendimentos'} no histórico. Para preservar o
                faturamento, clientes com histórico não são excluídos.
              </p>
              <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                Entendi
              </Button>
            </div>
          ) : (
            <div className="confirm">
              <p>Excluir {client.full_name}? Essa ação não pode ser desfeita.</p>
              <div className="row">
                <Button variant="danger" busy={deleting} onClick={remove}>
                  Excluir cliente
                </Button>
                <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                  Manter
                </Button>
              </div>
            </div>
          )
        ) : (
          <Button variant="quiet" icon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>
            Excluir cliente
          </Button>
        )}
      </section>

      {editing && <ClientForm client={client} onClose={() => setEditing(false)} />}
    </div>
  );
}

import { Search, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClientForm } from '../components/ClientForm';
import { Button, Empty, ErrorNote, Loading } from '../components/ui';
import { listClients } from '../lib/api';
import { fmt, formatPhone } from '../lib/format';
import { useLoad } from '../state/AppState';

export function Clientes() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q), 220);
    return () => clearTimeout(t);
  }, [q]);

  const { data, error, loading } = useLoad(() => listClients(term), [term]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-date">
            {data
              ? `${data.length} ${data.length === 1 ? 'cliente' : 'clientes'}${term ? (data.length === 1 ? ' encontrado' : ' encontrados') : ''}`
              : ' '}
          </p>
          <h1 className="page-title">Clientes</h1>
        </div>
        <Button variant="primary" icon={<UserPlus size={18} />} onClick={() => setCreating(true)}>
          Novo cliente
        </Button>
      </header>

      <div className="search">
        <Search size={18} aria-hidden />
        <input
          className="input"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nome ou telefone"
          aria-label="Buscar cliente"
        />
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && !data ? (
        <Loading />
      ) : data && data.length === 0 ? (
        term ? (
          <Empty title={`Nenhum cliente com “${term}”.`}>Confira a grafia ou busque pelo telefone.</Empty>
        ) : (
          <Empty
            title="Nenhum cliente cadastrado ainda."
            action={
              <Button variant="primary" icon={<UserPlus size={18} />} onClick={() => setCreating(true)}>
                Cadastrar o primeiro cliente
              </Button>
            }
          >
            Clientes também são cadastrados ao criar um agendamento.
          </Empty>
        )
      ) : (
        <ul className="client-list">
          {data?.map((c) => (
            <li key={c.id}>
              <Link to={`/clientes/${c.id}`} className="client-row">
                <span className="client-initial" aria-hidden>
                  {c.full_name.charAt(0).toUpperCase()}
                </span>
                <span className="client-main">
                  <strong>{c.full_name}</strong>
                  <span className="muted num">{formatPhone(c.phone)}</span>
                </span>
                <span className="client-since muted">desde {fmt(c.created_at, 'MMM yyyy')}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {creating && <ClientForm onClose={() => setCreating(false)} />}
    </div>
  );
}

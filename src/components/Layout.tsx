import { CalendarDays, Home, LogOut, Plus, Settings2, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { BRAND, PHOTOS } from '../brand';
import { supabase } from '../lib/supabase';
import { useApp } from '../state/AppState';
import { useEditor } from './AppointmentEditor';
import { ErrorNote, Loading } from './ui';

const NAV = [
  { to: '/', label: 'Hoje', icon: Home, end: true },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/clientes', label: 'Clientes', icon: Users },
  { to: '/caixa', label: 'Caixa', icon: Wallet },
  { to: '/ajustes', label: 'Ajustes', icon: Settings2 },
];

export function Layout() {
  const { settings, setupError } = useApp();
  const { openNew } = useEditor();
  const [avatarOk, setAvatarOk] = useState(true);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          {avatarOk ? (
            <span className="brand-avatar brand-photo" style={{ backgroundImage: `url(${PHOTOS.avatar})` }} aria-hidden>
              <img src={PHOTOS.avatar} alt="" hidden onError={() => setAvatarOk(false)} />
            </span>
          ) : (
            <span className="brand-avatar brand-initial">F</span>
          )}
          <div>
            <span className="brand-name">{BRAND.barber}</span>
            <span className="brand-shop">{BRAND.shop}</span>
          </div>
        </div>
        <button className="btn btn-primary new-btn" onClick={() => openNew()}>
          <Plus size={18} /> <span>Novo agendamento</span>
        </button>
        <nav className="nav" aria-label="Principal">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="nav-link">
              <Icon size={20} strokeWidth={1.75} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <button className="nav-link logout" onClick={() => supabase.auth.signOut()}>
          <LogOut size={20} strokeWidth={1.75} />
          <span>Sair</span>
        </button>
      </aside>

      <main className="main">
        {setupError ? (
          <ErrorNote>
            Não foi possível carregar seus dados: {setupError}. Confira se o script <code>supabase/schema.sql</code> foi
            executado no Supabase.
          </ErrorNote>
        ) : settings ? (
          <Outlet />
        ) : (
          <Loading />
        )}
      </main>

      <button className="fab" onClick={() => openNew()} aria-label="Novo agendamento">
        <Plus size={26} />
      </button>

      <nav className="tabbar" aria-label="Principal">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="tab-link">
            <Icon size={22} strokeWidth={1.75} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

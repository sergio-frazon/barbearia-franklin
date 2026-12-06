import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { EditorProvider } from './components/AppointmentEditor';
import { Layout } from './components/Layout';
import { Loading, ToastProvider } from './components/ui';
import { Agenda } from './pages/Agenda';
import { Agendar } from './pages/Agendar';
import { Ajustes } from './pages/Ajustes';
import { Caixa } from './pages/Caixa';
import { ClienteDetalhe } from './pages/ClienteDetalhe';
import { Clientes } from './pages/Clientes';
import { Login } from './pages/Login';
import { Painel } from './pages/Painel';
import { AppStateProvider, useApp } from './state/AppState';

function Gate() {
  const { session, authReady } = useApp();
  if (!authReady) return <Loading />;
  if (!session) return <Login />;
  return (
    <EditorProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Painel />} />
          <Route path="agenda" element={<Agenda />} />
          <Route path="clientes" element={<Clientes />} />
          <Route path="clientes/:id" element={<ClienteDetalhe />} />
          <Route path="caixa" element={<Caixa />} />
          <Route path="ajustes" element={<Ajustes />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </EditorProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* página pública: clientes marcam horário sem login */}
        <Route path="/agendar" element={<Agendar />} />
        <Route
          path="*"
          element={
            <ToastProvider>
              <AppStateProvider>
                <Gate />
              </AppStateProvider>
            </ToastProvider>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

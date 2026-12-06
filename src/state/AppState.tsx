import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ensureSetup, listServices } from '../lib/api';
import { isConfigured, supabase } from '../lib/supabase';
import type { Service, Settings } from '../lib/types';

interface AppState {
  session: Session | null;
  authReady: boolean;
  settings: Settings | null;
  services: Service[];
  setupError: string | null;
  /** muda sempre que algo é salvo, para as telas recarregarem */
  version: number;
  refresh: () => void;
  reloadCatalog: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!isConfigured) {
      setAuthReady(true);
      return;
    }
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setAuthReady(true));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const reloadCatalog = useCallback(async () => {
    const [s, list] = await Promise.all([ensureSetup(), listServices()]);
    setSettings(s);
    setServices(list);
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) {
      setSettings(null);
      setServices([]);
      return;
    }
    setSetupError(null);
    reloadCatalog().catch((e: Error) => setSetupError(e.message));
  }, [userId, reloadCatalog]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // agendamentos feitos pelo site aparecem sozinhos: atualiza a cada minuto
  // e ao voltar para o app (só com a tela visível, para poupar dados)
  useEffect(() => {
    if (!userId) return;
    const tick = () => document.visibilityState === 'visible' && refresh();
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [userId, refresh]);

  const value = useMemo(
    () => ({ session, authReady, settings, services, setupError, version, refresh, reloadCatalog }),
    [session, authReady, settings, services, setupError, version, refresh, reloadCatalog],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp fora do AppStateProvider');
  return v;
}

/** Carrega dados assíncronos e recarrega quando `version` ou as dependências mudam. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const { version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const lastDeps = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    // atualização de fundo (só mudou a versão): mantém os dados na tela sem piscar
    const key = JSON.stringify(deps);
    if (key !== lastDeps.current) setLoading(true);
    lastDeps.current = key;
    fn()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);

  return { data, error, loading };
}

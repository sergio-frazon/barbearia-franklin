import { useState } from 'react';
import { BRAND, PHOTOS } from '../brand';
import { Button, ErrorNote, Field, Input } from '../components/ui';
import { isConfigured, supabase } from '../lib/supabase';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Informe e-mail e senha.');
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setError(
        error.message.includes('Invalid login')
          ? 'E-mail ou senha incorretos.'
          : error.message.includes('fetch')
            ? 'Sem conexão com o servidor. Verifique a internet.'
            : error.message,
      );
    }
  }

  return (
    <div className="login">
      <div className="login-photo" style={{ backgroundImage: `url(${PHOTOS.login})` }} aria-hidden />
      <div className="login-panel">
        <div className="login-inner">
          <p className="login-shop">{BRAND.shop}</p>
          <h1 className="login-title">{BRAND.barber}</h1>
          <p className="login-sub">Agenda, clientes e caixa da cadeira.</p>

          {!isConfigured && (
            <ErrorNote>
              Falta configurar o Supabase. Crie o arquivo <code>.env.local</code> a partir de <code>.env.example</code> e
              reinicie o sistema.
            </ErrorNote>
          )}

          <form className="form" onSubmit={submit} noValidate>
            <Field label="E-mail">
              <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Senha">
              <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error && <p className="field-error" role="alert">{error}</p>}
            <Button variant="primary" type="submit" busy={busy} className="btn-block">
              Entrar
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

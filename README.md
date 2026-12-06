# Franklin, sistema da barbearia

Agenda, clientes e caixa para uso individual do barbeiro Franklin.
React + Vite + TypeScript no navegador, Supabase (Postgres + Auth) como banco.

## Regras de negócio garantidas pelo banco

- Dois atendimentos ativos não podem ocupar o mesmo horário (restrição `exclude` no Postgres). Cancelados liberam o horário.
- Faturamento conta só atendimentos **concluídos e pagos**.
- O agendamento guarda nome e preço do serviço no momento em que foi marcado. Mudar a tabela de preços não altera o histórico.
- Cada linha pertence ao usuário logado (RLS). Visitantes sem login não leem nenhuma tabela.

## Agendamento pelo site (`/agendar`)

Página pública em que o cliente escolhe serviço, dia e horário e informa nome e WhatsApp, sem criar conta.

- O visitante só chama três funções do banco (`booking_info`, `booking_busy`, `book_appointment`). Elas mostram os serviços, o horário de trabalho e os intervalos ocupados, sem nomes de outros clientes.
- Tudo é validado no servidor: expediente, dia de trabalho, encaixe na grade, de 10 minutos a 60 dias de antecedência, choque de horário, no máximo 2 horários futuros por WhatsApp e no máximo 30 agendamentos pelo site por hora.
- O Franklin pausa ou abre o agendamento e copia o link em **Ajustes > Agendamento pelo site**.

## Como colocar no ar

1. Crie um projeto em <https://supabase.com/dashboard>.
2. No projeto, abra **SQL Editor** e rode, em ordem, `supabase/schema.sql`, `supabase/002_agendamento_publico.sql` e `supabase/003_seguranca.sql`.
3. Em **Authentication > Sign In / Providers**, desligue **Allow new users to sign up**.
4. Em **Authentication > Users > Add user**, crie o usuário do Franklin com e-mail e senha.
5. Em **Project Settings > API Keys**, copie a URL do projeto e a *publishable key*.
6. Copie `.env.example` para `.env.local` e preencha os dois valores.
7. As fotos ficam em `public/fotos/`. Qual foto vai em cada tela é definido em `src/brand.ts`.

No primeiro login o sistema cria a tabela de preços (corte, cabelo e barba, barba, sobrancelha, depilação nasal e de orelha) e o horário padrão (segunda a sábado, 9h às 19h). Tudo isso pode ser alterado em **Ajustes**.

## Rodar no computador

```powershell
npm install
npm run dev
```

## Publicar (Vercel)

Importe a pasta na Vercel, defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` nas variáveis de ambiente e publique. O `vercel.json` já cuida das rotas e dos cabeçalhos de segurança (CSP, HSTS, bloqueio de iframe). Se trocar de projeto Supabase, atualize o endereço em `connect-src` no `vercel.json`.

import { useState } from 'react';
import { saveClient } from '../lib/api';
import { formatPhone, onlyDigits } from '../lib/format';
import type { Client } from '../lib/types';
import { useApp } from '../state/AppState';
import { Button, Field, Input, Modal, Textarea, useToast } from './ui';

export function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved?: (c: Client) => void }) {
  const { refresh } = useApp();
  const toast = useToast();
  const [name, setName] = useState(client?.full_name ?? '');
  const [phone, setPhone] = useState(client ? formatPhone(client.phone) : '');
  const [notes, setNotes] = useState(client?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Informe o nome completo.';
    const d = onlyDigits(phone);
    if (d.length < 10 || d.length > 11) errs.phone = 'Informe DDD e número, como (11) 98765-4321.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const saved = await saveClient({ id: client?.id, full_name: name, phone: d, notes });
      toast(client ? 'Cliente atualizado' : 'Cliente cadastrado');
      refresh();
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={client ? 'Editar cliente' : 'Novo cliente'}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" type="button" onClick={onClose}>
            Voltar
          </Button>
          <Button variant="primary" type="submit" form="client-form" busy={saving}>
            {client ? 'Salvar alterações' : 'Cadastrar cliente'}
          </Button>
        </>
      }
    >
      <form id="client-form" className="form" onSubmit={submit} noValidate>
        <Field label="Nome completo" error={errors.name}>
          <Input value={name} autoComplete="off" maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Telefone ou WhatsApp" error={errors.phone}>
          <Input inputMode="tel" value={phone} placeholder="(11) 98765-4321" onChange={(e) => setPhone(formatPhone(e.target.value))} />
        </Field>
        <Field label="Observações" hint="Opcional. Preferências, alergias, estilo de corte.">
          <Textarea value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

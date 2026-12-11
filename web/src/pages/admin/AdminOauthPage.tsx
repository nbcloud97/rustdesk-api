import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState, Input, Modal, PageHeader, Select } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface OauthItem {
  id: number;
  op: string;
  oauthType: string;
  clientId: string;
  autoRegister: boolean;
  pkceEnable: boolean;
  pkceMethod: string;
  issuer: string;
}

export function AdminOauthPage() {
  const [list, setList] = useState<OauthItem[]>([]);
  const [open, setOpen] = useState(false);

  const [op, setOp] = useState('');
  const [oauthType, setOauthType] = useState('oidc');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [issuer, setIssuer] = useState('');
  const [autoRegister, setAutoRegister] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await api.get<{ list: OauthItem[] }>('/api/admin/oauth/list');
    setList(res.list);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/oauth/create', {
        op,
        oauth_type: oauthType,
        client_id: clientId,
        client_secret: clientSecret,
        issuer,
        auto_register: autoRegister,
        pkce_enable: true,
        pkce_method: 'S256',
      });
      setOpen(false);
      setOp('');
      setClientId('');
      setClientSecret('');
      setIssuer('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear proveedor');
    }
  };

  return (
    <div>
      <PageHeader
        title="Proveedores OAuth2 / OIDC"
        description="Configuración de inicio de sesión único (SSO) para clientes y panel."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Nuevo proveedor
          </Button>
        }
      />

      {list.length === 0 ? (
        <EmptyState text="No hay proveedores OAuth configurados." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Identificador (op)</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5">Client ID</th>
                <th className="px-4 py-2.5">Auto-registro</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {list.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">{item.op}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone="blue">{item.oauthType}</Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-400">{item.clientId}</td>
                  <td className="px-4 py-2.5">
                    {item.autoRegister ? <Badge tone="green">Sí</Badge> : <Badge>No</Badge>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        await api.post('/api/admin/oauth/delete', { id: item.id });
                        await load();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} title="Añadir proveedor OAuth2 / OIDC" onClose={() => setOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-3.5">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Input
            label="Identificador único (op)"
            value={op}
            onChange={(e) => setOp(e.target.value)}
            placeholder="corporativo-oidc"
            required
          />
          <Select label="Tipo" value={oauthType} onChange={(e) => setOauthType(e.target.value)}>
            <option value="oidc">OIDC Genérico</option>
            <option value="google">Google</option>
            <option value="github">GitHub</option>
            <option value="linuxdo">Linux.do</option>
          </Select>
          <Input label="Client ID" value={clientId} onChange={(e) => setClientId(e.target.value)} required />
          <Input
            label="Client Secret"
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            required
          />
          {oauthType === 'oidc' && (
            <Input
              label="Issuer URL"
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              placeholder="https://auth.miempresa.com/realms/main"
            />
          )}
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={autoRegister}
              onChange={(e) => setAutoRegister(e.target.checked)}
            />
            Crear usuario automáticamente en el primer acceso
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Guardar</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Button, Input, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, ApiError } from '../../lib/api';

interface ServerConfig {
  id_server: string;
  relay_server: string;
  api_server: string;
  key: string;
}

export function MyProfilePage() {
  const { user, logout } = useAuth();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [serverCfg, setServerCfg] = useState<ServerConfig | null>(null);

  useEffect(() => {
    api
      .get<ServerConfig>('/api/admin/config/server')
      .then(setServerCfg)
      .catch(() => {});
  }, []);

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await api.post('/api/admin/user/changeCurPwd', {
        old_password: oldPassword,
        new_password: newPassword,
      });
      setMsg('Contraseña actualizada. Cerrando sesión por seguridad...');
      setTimeout(() => void logout(), 1500);
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'No se pudo cambiar la contraseña');
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Mi cuenta" description="Información de tu perfil, contraseña y parámetros de conexión." />

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Cambiar contraseña</h2>
          {msg && (
            <div className="mb-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {msg}
            </div>
          )}
          {err && (
            <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {err}
            </div>
          )}
          <form onSubmit={handleChangePwd} className="space-y-3.5">
            <Input
              label="Usuario"
              value={user?.username ?? ''}
              disabled
              className="bg-zinc-50 text-zinc-500 dark:text-zinc-400"
            />
            <Input
              label="Contraseña actual"
              type="password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              required
            />
            <Input
              label="Nueva contraseña (mínimo 8 caracteres)"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              required
            />
            <Button type="submit">Actualizar contraseña</Button>
          </form>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Datos para el cliente RustDesk</h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Servidor ID (hbbs)</dt>
              <dd className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{serverCfg?.id_server || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Servidor Relay (hbbr)</dt>
              <dd className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{serverCfg?.relay_server || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Servidor API</dt>
              <dd className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{serverCfg?.api_server || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Clave pública (Key)</dt>
              <dd className="font-mono text-xs break-all text-zinc-900 dark:text-zinc-100">{serverCfg?.key || '—'}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

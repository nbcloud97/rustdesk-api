import React, { useCallback, useEffect, useState } from 'react';
import { Key, Plus, Search, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
} from '../../components/ui';
import { api, ApiError, formatFecha } from '../../lib/api';

interface AdminUser {
  id: number;
  username: string;
  email: string | null;
  nickname: string;
  groupId: number;
  isAdmin: boolean;
  status: number;
  createdAt: string;
}

interface GroupItem {
  id: number;
  name: string;
}

export function AdminUsersPage() {
  const [list, setList] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [groupId, setGroupId] = useState('1');
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState('');

  const [pwdUser, setPwdUser] = useState<AdminUser | null>(null);
  const [newPwd, setNewPwd] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, gRes] = await Promise.all([
        api.get<{ total: number; list: AdminUser[] }>('/api/admin/user/list', {
          page,
          page_size: 20,
          username: search || undefined,
        }),
        api.get<{ list: GroupItem[] }>('/api/admin/group/list', { page: 1, page_size: 100 }),
      ]);
      setList(uRes.list);
      setTotal(uRes.total);
      setGroups(gRes.list);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/user/create', {
        username,
        email,
        password,
        nickname,
        group_id: Number(groupId),
        is_admin: isAdmin,
        status: 1,
      });
      setCreateOpen(false);
      setUsername('');
      setEmail('');
      setPassword('');
      setNickname('');
      setIsAdmin(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear usuario');
    }
  };

  const toggleStatus = async (u: AdminUser) => {
    try {
      await api.post('/api/admin/user/update', {
        id: u.id,
        status: u.status === 1 ? 2 : 1,
      });
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'No se pudo cambiar el estado');
    }
  };

  const handleDelete = async (u: AdminUser) => {
    if (!confirm(`¿Eliminar al usuario "${u.username}"?`)) return;
    try {
      await api.post('/api/admin/user/delete', { id: u.id });
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'No se pudo eliminar');
    }
  };

  const handleResetPwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdUser) return;
    setError('');
    try {
      await api.post('/api/admin/user/changePwd', { id: pwdUser.id, password: newPwd });
      setPwdUser(null);
      setNewPwd('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña');
    }
  };

  const groupMap = new Map(groups.map((g) => [g.id, g.name]));

  return (
    <div>
      <PageHeader
        title="Usuarios"
        description="Administración de cuentas, permisos y estado de acceso."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Nuevo usuario
          </Button>
        }
      />

      <div className="mb-4 relative max-w-xs">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
        <Input
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          placeholder="Buscar usuario..."
          className="pl-9"
        />
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando usuarios...</div>
      ) : list.length === 0 ? (
        <EmptyState text="No se encontraron usuarios." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Usuario</th>
                <th className="px-4 py-2.5">Grupo</th>
                <th className="px-4 py-2.5">Rol</th>
                <th className="px-4 py-2.5">Estado</th>
                <th className="px-4 py-2.5">Alta</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {list.map((u) => (
                <tr key={u.id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">{u.username}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">{u.email || u.nickname || '—'}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {groupMap.get(u.groupId) ?? `Grupo ${u.groupId}`}
                  </td>
                  <td className="px-4 py-2.5">
                    {u.isAdmin ? <Badge tone="blue">Administrador</Badge> : <Badge>Usuario</Badge>}
                  </td>
                  <td className="px-4 py-2.5">
                    <button onClick={() => void toggleStatus(u)} className="cursor-pointer">
                      {u.status === 1 ? (
                        <Badge tone="green">Activo</Badge>
                      ) : (
                        <Badge tone="red">Deshabilitado</Badge>
                      )}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-zinc-500 dark:text-zinc-400">{formatFecha(u.createdAt)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPwdUser(u);
                          setNewPwd('');
                          setError('');
                        }}
                        title="Restablecer contraseña"
                      >
                        <Key className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDelete(u)}
                        title="Eliminar usuario"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} pageSize={20} total={total} onChange={setPage} />

      <Modal open={createOpen} title="Crear usuario" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-3.5">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Input label="Usuario" value={username} onChange={(e) => setUsername(e.target.value)} required />
          <Input label="Nombre visible" value={nickname} onChange={(e) => setNickname(e.target.value)} />
          <Input label="Correo electrónico" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input
            label="Contraseña (mínimo 8 caracteres)"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
          <Select label="Grupo" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={String(g.id)}>
                {g.name}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={isAdmin}
              onChange={(e) => setIsAdmin(e.target.checked)}
              className="rounded border-zinc-300"
            />
            Conceder permisos de administrador
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear usuario</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(pwdUser)}
        title={`Restablecer contraseña: ${pwdUser?.username ?? ''}`}
        onClose={() => setPwdUser(null)}
      >
        <form onSubmit={handleResetPwd} className="space-y-3.5">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Input
            label="Nueva contraseña (mínimo 8 caracteres)"
            type="password"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            minLength={8}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPwdUser(null)}>
              Cancelar
            </Button>
            <Button type="submit">Guardar</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

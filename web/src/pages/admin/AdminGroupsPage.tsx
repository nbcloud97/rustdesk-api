import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Input, Modal, PageHeader, Select } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface GroupItem {
  id: number;
  name: string;
  type?: number;
}

export function AdminGroupsPage() {
  const [userGroups, setUserGroups] = useState<GroupItem[]>([]);
  const [deviceGroups, setDeviceGroups] = useState<GroupItem[]>([]);

  const [ugOpen, setUgOpen] = useState(false);
  const [ugName, setUgName] = useState('');
  const [ugType, setUgType] = useState('1');

  const [dgOpen, setDgOpen] = useState(false);
  const [dgName, setDgName] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [ug, dg] = await Promise.all([
      api.get<{ list: GroupItem[] }>('/api/admin/group/list', { page: 1, page_size: 100 }),
      api.get<{ list: GroupItem[] }>('/api/admin/device_group/list', { page: 1, page_size: 100 }),
    ]);
    setUserGroups(ug.list);
    setDeviceGroups(dg.list);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createUserGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/group/create', { name: ugName, type: Number(ugType) });
      setUgName('');
      setUgOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear grupo');
    }
  };

  const createDeviceGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/device_group/create', { name: dgName });
      setDgName('');
      setDgOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear grupo de dispositivos');
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div>
        <PageHeader
          title="Grupos de usuarios"
          description="Controlan la visibilidad de usuarios y equipos entre compañeros."
          actions={
            <Button size="sm" onClick={() => setUgOpen(true)}>
              <Plus className="h-4 w-4" />
              Nuevo grupo
            </Button>
          }
        />
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Nombre</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {userGroups.map((g) => (
                <tr key={g.id}>
                  <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">{g.name}</td>
                  <td className="px-4 py-2.5">
                    {g.type === 2 ? <Badge tone="blue">Compartido</Badge> : <Badge>Estándar</Badge>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        try {
                          await api.post('/api/admin/group/delete', { id: g.id });
                          await load();
                        } catch (err) {
                          alert(err instanceof ApiError ? err.message : 'No se pudo eliminar');
                        }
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
      </div>

      <div>
        <PageHeader
          title="Grupos de dispositivos"
          description="Etiquetas organizativas para clasificar equipos."
          actions={
            <Button size="sm" variant="secondary" onClick={() => setDgOpen(true)}>
              <Plus className="h-4 w-4" />
              Nuevo grupo
            </Button>
          }
        />
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Nombre</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {deviceGroups.map((g) => (
                <tr key={g.id}>
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">{g.id}</td>
                  <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">{g.name}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        await api.post('/api/admin/device_group/delete', { id: g.id });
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
      </div>

      <Modal open={ugOpen} title="Nuevo grupo de usuarios" onClose={() => setUgOpen(false)}>
        <form onSubmit={createUserGroup} className="space-y-3.5">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Input label="Nombre" value={ugName} onChange={(e) => setUgName(e.target.value)} required />
          <Select label="Tipo" value={ugType} onChange={(e) => setUgType(e.target.value)}>
            <option value="1">Estándar (aislado)</option>
            <option value="2">Compartido (visible entre miembros)</option>
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setUgOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear</Button>
          </div>
        </form>
      </Modal>

      <Modal open={dgOpen} title="Nuevo grupo de dispositivos" onClose={() => setDgOpen(false)}>
        <form onSubmit={createDeviceGroup} className="space-y-3.5">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Input label="Nombre" value={dgName} onChange={(e) => setDgName(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setDgOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

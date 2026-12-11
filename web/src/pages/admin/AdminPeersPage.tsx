import { useCallback, useEffect, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState, Input, PageHeader, Pagination } from '../../components/ui';
import { api, formatFecha } from '../../lib/api';

interface GlobalPeer {
  rowId: number;
  peerId: string;
  hostname: string;
  username: string;
  os: string;
  version: string;
  alias: string;
  lastOnlineTime: string | null;
  lastOnlineIp: string;
  user?: { id: number; username: string } | null;
  deviceGroup?: { id: number; name: string } | null;
}

export function AdminPeersPage() {
  const [list, setList] = useState<GlobalPeer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ total: number; list: GlobalPeer[] }>('/api/admin/peer/list', {
        page,
        page_size: 20,
        id: search || undefined,
      });
      setList(res.list);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (rowId: number) => {
    if (!confirm('¿Eliminar este equipo y revocar su sesión asociada?')) return;
    await api.post('/api/admin/peer/delete', { row_id: rowId });
    await load();
  };

  return (
    <div>
      <PageHeader
        title="Todos los equipos"
        description="Inventario global de dispositivos conectados al servidor."
      />

      <div className="mb-4 relative max-w-xs">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
        <Input
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          placeholder="Buscar por ID RustDesk..."
          className="pl-9"
        />
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando equipos...</div>
      ) : list.length === 0 ? (
        <EmptyState text="No hay equipos registrados." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Equipo</th>
                <th className="px-4 py-2.5">Propietario</th>
                <th className="px-4 py-2.5">Sistema</th>
                <th className="px-4 py-2.5">Última actividad</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {list.map((p) => (
                <tr key={p.rowId} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {p.peerId}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">{p.alias || p.hostname || '—'}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">{p.username || '—'}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {p.user ? <Badge>{p.user.username}</Badge> : <span className="text-zinc-400">Sin asignar</span>}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">{p.os || '—'}</td>
                  <td className="px-4 py-2.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <div>{formatFecha(p.lastOnlineTime)}</div>
                    <div className="font-mono text-[11px]">{p.lastOnlineIp}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button variant="ghost" size="sm" onClick={() => void handleDelete(p.rowId)}>
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} pageSize={20} total={total} onChange={setPage} />
    </div>
  );
}

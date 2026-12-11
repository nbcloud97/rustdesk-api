import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState, PageHeader, Pagination } from '../../components/ui';
import { api, formatFecha } from '../../lib/api';

interface LoginLogItem {
  id: number;
  client: string;
  deviceId: string;
  ip: string;
  type: string;
  platform: string;
  createdAt: string;
}

export function MyLogsPage() {
  const [list, setList] = useState<LoginLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ total: number; list: LoginLogItem[] }>(
        '/api/admin/my/login_log/list',
        { page, page_size: 20 },
      );
      setList(res.list);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (id: number) => {
    await api.post('/api/admin/my/login_log/delete', { id });
    await load();
  };

  return (
    <div>
      <PageHeader
        title="Historial de accesos"
        description="Inicios de sesión recientes realizados con tu cuenta."
      />

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando historial...</div>
      ) : list.length === 0 ? (
        <EmptyState text="No hay registros de acceso." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Cliente</th>
                <th className="px-4 py-2.5">ID Dispositivo</th>
                <th className="px-4 py-2.5">IP</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {list.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">{formatFecha(item.createdAt)}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone="neutral">{item.client}</Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                    {item.deviceId || '—'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                    {item.ip || '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button variant="ghost" size="sm" onClick={() => void handleDelete(item.id)}>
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

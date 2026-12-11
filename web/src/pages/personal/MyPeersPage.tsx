import { useCallback, useEffect, useState } from 'react';
import { BookPlus, Search } from 'lucide-react';
import { Badge, Button, EmptyState, Input, PageHeader, Pagination } from '../../components/ui';
import { api, ApiError, formatFecha } from '../../lib/api';

interface PeerItem {
  rowId: number;
  peerId: string;
  hostname: string;
  username: string;
  os: string;
  version: string;
  alias: string;
  lastOnlineTime: string | null;
  lastOnlineIp: string;
}

interface ListResp {
  page: number;
  page_size: number;
  total: number;
  list: PeerItem[];
}

function isOnline(lastOnlineTime: string | null): boolean {
  if (!lastOnlineTime) return false;
  return Date.now() - new Date(lastOnlineTime).getTime() < 5 * 60 * 1000;
}

export function MyPeersPage() {
  const [data, setData] = useState<ListResp>({ page: 1, page_size: 20, total: 0, list: [] });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<ListResp>('/api/admin/my/peer/list', {
        page,
        page_size: 20,
        id: search || undefined,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const addToBook = async (rowId: number) => {
    setNotice('');
    try {
      const res = await api.post<{ added: number }>('/api/admin/my/address_book/batchCreateFromPeers', {
        peer_ids: [rowId],
        collection_id: 0,
      });
      setNotice(
        res.added > 0
          ? 'Equipo añadido a tu libreta personal.'
          : 'El equipo ya estaba en tu libreta personal.',
      );
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : 'No se pudo añadir el equipo');
    }
  };

  return (
    <div>
      <PageHeader
        title="Mis equipos"
        description="Dispositivos vinculados a tu cuenta de RustDesk."
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
          <Input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Buscar por ID de equipo..."
            className="pl-9"
          />
        </div>
        {notice && <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{notice}</span>}
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando equipos...</div>
      ) : data.list.length === 0 ? (
        <EmptyState text="No hay equipos registrados en tu cuenta todavía." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">ID RustDesk</th>
                <th className="px-4 py-2.5">Equipo / Usuario</th>
                <th className="px-4 py-2.5">Sistema</th>
                <th className="px-4 py-2.5">Estado</th>
                <th className="px-4 py-2.5">Última IP</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.list.map((peer) => {
                const online = isOnline(peer.lastOnlineTime);
                return (
                  <tr key={peer.rowId} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {peer.peerId}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100">
                        {peer.alias || peer.hostname || 'Sin nombre'}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">{peer.username || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                      <div>{peer.os || '—'}</div>
                      <div className="text-zinc-400">v{peer.version || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      {online ? (
                        <Badge tone="green">En línea</Badge>
                      ) : (
                        <Badge tone="neutral">Desconectado</Badge>
                      )}
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {formatFecha(peer.lastOnlineTime)}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                      {peer.lastOnlineIp || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void addToBook(peer.rowId)}
                      >
                        <BookPlus className="h-3.5 w-3.5" />
                        Guardar
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} pageSize={20} total={data.total} onChange={setPage} />
    </div>
  );
}

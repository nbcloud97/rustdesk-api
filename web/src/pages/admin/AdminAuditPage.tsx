import { useCallback, useEffect, useState } from 'react';
import { Badge, EmptyState, PageHeader, Pagination } from '../../components/ui';
import { api, formatFecha } from '../../lib/api';

type AuditTab = 'conn' | 'file' | 'admin';

interface AuditConnItem {
  id: number;
  action: string;
  connId: number;
  peerId: string;
  fromPeer: string;
  fromName: string;
  ip: string;
  createdAt: string;
  closeTime: string | null;
}

interface AuditFileItem {
  id: number;
  peerId: string;
  fromPeer: string;
  fromName: string;
  path: string;
  isFile: boolean;
  num: number;
  ip: string;
  createdAt: string;
}

interface AdminAuditItem {
  id: number;
  action: string;
  targetType: string;
  targetId: string;
  ip: string;
  createdAt: string;
  actor?: { username: string } | null;
}

export function AdminAuditPage() {
  const [tab, setTab] = useState<AuditTab>('conn');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [conns, setConns] = useState<AuditConnItem[]>([]);
  const [files, setFiles] = useState<AuditFileItem[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminAuditItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'conn') {
        const res = await api.get<{ total: number; list: AuditConnItem[] }>(
          '/api/admin/audit_conn/list',
          { page, page_size: 20 },
        );
        setConns(res.list);
        setTotal(res.total);
      } else if (tab === 'file') {
        const res = await api.get<{ total: number; list: AuditFileItem[] }>(
          '/api/admin/audit_file/list',
          { page, page_size: 20 },
        );
        setFiles(res.list);
        setTotal(res.total);
      } else {
        const res = await api.get<{ total: number; list: AdminAuditItem[] }>(
          '/api/admin/audit_admin/list',
          { page, page_size: 20 },
        );
        setAdminLogs(res.list);
        setTotal(res.total);
      }
    } finally {
      setLoading(false);
    }
  }, [tab, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const tabButton = (key: AuditTab, label: string) => (
    <button
      onClick={() => {
        setTab(key);
        setPage(1);
      }}
      className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
        tab === key
          ? 'border-zinc-900 text-zinc-900 dark:border-zinc-100 dark:text-zinc-100 dark:text-zinc-100'
          : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-800'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <PageHeader
        title="Auditoría y seguridad"
        description="Registro de conexiones remotas, transferencias de archivos y acciones administrativas."
      />

      <div className="mb-5 flex gap-4 border-b border-zinc-200 dark:border-zinc-800">
        {tabButton('conn', 'Conexiones remotas')}
        {tabButton('file', 'Transferencia de archivos')}
        {tabButton('admin', 'Acciones de administración')}
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando registros...</div>
      ) : tab === 'conn' ? (
        conns.length === 0 ? (
          <EmptyState text="No hay conexiones registradas." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">Inicio</th>
                  <th className="px-4 py-2.5">Origen</th>
                  <th className="px-4 py-2.5">Destino</th>
                  <th className="px-4 py-2.5">IP</th>
                  <th className="px-4 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {conns.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">{formatFecha(c.createdAt)}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-800">
                      {c.fromPeer || '—'} {c.fromName ? `(${c.fromName})` : ''}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-800">{c.peerId}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">{c.ip || '—'}</td>
                    <td className="px-4 py-2.5">
                      {c.action === 'close' ? (
                        <Badge>Cerrada ({formatFecha(c.closeTime)})</Badge>
                      ) : (
                        <Badge tone="green">Activa</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'file' ? (
        files.length === 0 ? (
          <EmptyState text="No hay transferencias de archivos registradas." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">Fecha</th>
                  <th className="px-4 py-2.5">Origen</th>
                  <th className="px-4 py-2.5">Destino</th>
                  <th className="px-4 py-2.5">Ruta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {files.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">{formatFecha(f.createdAt)}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{f.fromPeer || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{f.peerId}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-400 break-all">{f.path}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : adminLogs.length === 0 ? (
        <EmptyState text="No hay acciones administrativas registradas." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Acción</th>
                <th className="px-4 py-2.5">Objetivo</th>
                <th className="px-4 py-2.5">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {adminLogs.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">{formatFecha(a.createdAt)}</td>
                  <td className="px-4 py-2.5 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {a.actor?.username ?? 'Sistema'}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone="neutral">{a.action}</Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                    {a.targetType} #{a.targetId}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">{a.ip || '—'}</td>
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

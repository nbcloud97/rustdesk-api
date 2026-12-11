import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Share2, Trash2 } from 'lucide-react';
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
import { api, ApiError } from '../../lib/api';

interface AddressBookEntry {
  row_id: number;
  id: string;
  username: string;
  hostname: string;
  alias: string;
  platform: string;
  tags: string[];
  collection_id: number;
  collection?: { id: number; name: string } | null;
}

interface CollectionItem {
  id: number;
  name: string;
}

export function MyAddressBookPage() {
  const [list, setList] = useState<AddressBookEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [selectedCid, setSelectedCid] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [formPeerId, setFormPeerId] = useState('');
  const [formAlias, setFormAlias] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formHostname, setFormHostname] = useState('');
  const [formPlatform, setFormPlatform] = useState('Windows');
  const [formCid, setFormCid] = useState('0');
  const [error, setError] = useState('');

  const [shareModalPeer, setShareModalPeer] = useState<string | null>(null);
  const [sharePwd, setSharePwd] = useState('');
  const [shareToken, setShareToken] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [abRes, colRes] = await Promise.all([
        api.get<{ total: number; list: AddressBookEntry[] }>('/api/admin/my/address_book/list', {
          page,
          page_size: 20,
          collection_id: selectedCid !== '' ? selectedCid : undefined,
        }),
        api.get<{ list: CollectionItem[] }>('/api/admin/my/address_book_collection/list', {
          page: 1,
          page_size: 100,
        }),
      ]);
      setList(abRes.list);
      setTotal(abRes.total);
      setCollections(colRes.list);
    } finally {
      setLoading(false);
    }
  }, [page, selectedCid]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/my/address_book/create', {
        id: formPeerId,
        alias: formAlias,
        username: formUsername,
        hostname: formHostname,
        platform: formPlatform,
        collection_id: Number(formCid),
      });
      setModalOpen(false);
      setFormPeerId('');
      setFormAlias('');
      setFormUsername('');
      setFormHostname('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo guardar el registro');
    }
  };

  const handleDelete = async (rowId: number) => {
    await api.post('/api/admin/my/address_book/delete', { row_id: rowId });
    await load();
  };

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareModalPeer) return;
    const res = await api.post<{ share_token: string }>('/api/admin/address_book/shareByWebClient', {
      id: shareModalPeer,
      password_type: 'once',
      password: sharePwd,
      expire: 3600,
    });
    setShareToken(res.share_token);
  };

  return (
    <div>
      <PageHeader
        title="Mi libreta de direcciones"
        description="Equipos guardados y accesos rápidos sincronizados con tus clientes."
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Añadir equipo
          </Button>
        }
      />

      <div className="mb-4 max-w-xs">
        <Select
          value={selectedCid}
          onChange={(e) => {
            setPage(1);
            setSelectedCid(e.target.value);
          }}
        >
          <option value="">Todas las libretas</option>
          <option value="0">Libreta personal</option>
          {collections.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando libreta...</div>
      ) : list.length === 0 ? (
        <EmptyState text="No hay equipos guardados en esta libreta." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Alias / Equipo</th>
                <th className="px-4 py-2.5">Plataforma</th>
                <th className="px-4 py-2.5">Libreta</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {list.map((item) => (
                <tr key={item.row_id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {item.id}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">
                      {item.alias || item.hostname || 'Sin alias'}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">{item.username || '—'}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">{item.platform || '—'}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone="neutral">{item.collection?.name || 'Personal'}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setShareModalPeer(item.id);
                          setSharePwd('');
                          setShareToken('');
                        }}
                        title="Compartir enlace temporal"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDelete(item.row_id)}
                        title="Eliminar"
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

      <Modal open={modalOpen} title="Añadir equipo a la libreta" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-3.5">
          {error && (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          <Input
            label="ID de RustDesk"
            value={formPeerId}
            onChange={(e) => setFormPeerId(e.target.value)}
            placeholder="123456789"
            required
          />
          <Input
            label="Alias"
            value={formAlias}
            onChange={(e) => setFormAlias(e.target.value)}
            placeholder="PC Recepción"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Usuario del sistema"
              value={formUsername}
              onChange={(e) => setFormUsername(e.target.value)}
            />
            <Input
              label="Nombre del equipo"
              value={formHostname}
              onChange={(e) => setFormHostname(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Plataforma"
              value={formPlatform}
              onChange={(e) => setFormPlatform(e.target.value)}
            >
              <option value="Windows">Windows</option>
              <option value="Linux">Linux</option>
              <option value="Mac OS">Mac OS</option>
              <option value="Android">Android</option>
            </Select>
            <Select label="Libreta" value={formCid} onChange={(e) => setFormCid(e.target.value)}>
              <option value="0">Personal</option>
              {collections.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Guardar</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(shareModalPeer)}
        title={`Compartir equipo ${shareModalPeer ?? ''}`}
        onClose={() => setShareModalPeer(null)}
      >
        {shareToken ? (
          <div className="space-y-3">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Token temporal generado (válido durante 1 hora):
            </p>
            <div className="rounded border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs break-all text-zinc-900 dark:text-zinc-100">
              {shareToken}
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setShareModalPeer(null)}>Cerrar</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleShare} className="space-y-3.5">
            <Input
              label="Contraseña temporal de acceso"
              type="password"
              value={sharePwd}
              onChange={(e) => setSharePwd(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setShareModalPeer(null)}>
                Cancelar
              </Button>
              <Button type="submit">Generar enlace</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

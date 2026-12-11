import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, EmptyState, Input, Modal, PageHeader, Select } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface CollectionItem {
  id: number;
  name: string;
}

interface RuleItem {
  id: number;
  collectionId: number;
  rule: number;
  type: number;
  toId: number;
  collection?: { id: number; name: string };
}

const RULE_LABELS: Record<number, string> = {
  1: 'Solo lectura',
  2: 'Lectura y escritura',
  3: 'Control total',
};

export function MyCollectionsPage() {
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [rules, setRules] = useState<RuleItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [colOpen, setColOpen] = useState(false);
  const [colName, setColName] = useState('');

  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleCid, setRuleCid] = useState('');
  const [ruleType, setRuleType] = useState('1');
  const [ruleToId, setRuleToId] = useState('');
  const [ruleLevel, setRuleLevel] = useState('1');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, rRes] = await Promise.all([
        api.get<{ list: CollectionItem[] }>('/api/admin/my/address_book_collection/list', {
          page: 1,
          page_size: 100,
        }),
        api.get<{ list: RuleItem[] }>('/api/admin/my/address_book_collection_rule/list', {
          page: 1,
          page_size: 100,
        }),
      ]);
      setCollections(cRes.list);
      setRules(rRes.list);
      if (cRes.list[0] && !ruleCid) setRuleCid(String(cRes.list[0].id));
    } finally {
      setLoading(false);
    }
  }, [ruleCid]);

  useEffect(() => {
    void load();
  }, [load]);

  const createCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/my/address_book_collection/create', { name: colName });
      setColName('');
      setColOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear colección');
    }
  };

  const deleteCollection = async (id: number) => {
    await api.post('/api/admin/my/address_book_collection/delete', { id });
    await load();
  };

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/admin/my/address_book_collection_rule/create', {
        collection_id: Number(ruleCid),
        type: Number(ruleType),
        to_id: Number(ruleToId),
        rule: Number(ruleLevel),
      });
      setRuleToId('');
      setRuleOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear regla');
    }
  };

  const deleteRule = async (id: number) => {
    await api.post('/api/admin/my/address_book_collection_rule/delete', { id });
    await load();
  };

  return (
    <div className="space-y-8">
      <div>
        <PageHeader
          title="Colecciones compartidas"
          description="Organiza tus equipos en carpetas y compártelas con otros usuarios o grupos."
          actions={
            <Button onClick={() => setColOpen(true)}>
              <Plus className="h-4 w-4" />
              Nueva colección
            </Button>
          }
        />

        {loading ? (
          <div className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">Cargando...</div>
        ) : collections.length === 0 ? (
          <EmptyState text="No tienes colecciones creadas." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Nombre</th>
                  <th className="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {collections.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">{c.id}</td>
                    <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">{c.name}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => void deleteCollection(c.id)}>
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <PageHeader
          title="Reglas de compartición"
          description="Permisos otorgados sobre tus colecciones."
          actions={
            collections.length > 0 && (
              <Button variant="secondary" onClick={() => setRuleOpen(true)}>
                <Plus className="h-4 w-4" />
                Añadir regla
              </Button>
            )
          }
        />

        {rules.length === 0 ? (
          <EmptyState text="No has compartido ninguna colección todavía." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">Colección</th>
                  <th className="px-4 py-2.5">Destino</th>
                  <th className="px-4 py-2.5">Permiso</th>
                  <th className="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                      {r.collection?.name || `#${r.collectionId}`}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                      {r.type === 1 ? `Usuario #${r.toId}` : `Grupo #${r.toId}`}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                      {RULE_LABELS[r.rule] ?? r.rule}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => void deleteRule(r.id)}>
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={colOpen} title="Nueva colección" onClose={() => setColOpen(false)}>
        <form onSubmit={createCollection} className="space-y-4">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Input
            label="Nombre de la colección"
            value={colName}
            onChange={(e) => setColName(e.target.value)}
            placeholder="Servidores Oficina"
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setColOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Crear</Button>
          </div>
        </form>
      </Modal>

      <Modal open={ruleOpen} title="Compartir colección" onClose={() => setRuleOpen(false)}>
        <form onSubmit={createRule} className="space-y-3.5">
          {error && <div className="text-xs text-red-600">{error}</div>}
          <Select label="Colección" value={ruleCid} onChange={(e) => setRuleCid(e.target.value)}>
            {collections.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Tipo" value={ruleType} onChange={(e) => setRuleType(e.target.value)}>
              <option value="1">Usuario</option>
              <option value="2">Grupo</option>
            </Select>
            <Input
              label="ID destino"
              type="number"
              value={ruleToId}
              onChange={(e) => setRuleToId(e.target.value)}
              required
            />
          </div>
          <Select label="Nivel de permiso" value={ruleLevel} onChange={(e) => setRuleLevel(e.target.value)}>
            <option value="1">Solo lectura</option>
            <option value="2">Lectura y escritura</option>
            <option value="3">Control total</option>
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRuleOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Guardar regla</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

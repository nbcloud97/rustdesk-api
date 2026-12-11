import React, { useCallback, useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { Button, Input, PageHeader, Select } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface CmdItem {
  id: number;
  cmd: string;
  alias: string;
  option: string;
  explain: string;
  target: string;
}

export function AdminServerPage() {
  const [cmds, setCmds] = useState<CmdItem[]>([]);
  const [target, setTarget] = useState<'IdServer' | 'RelayServer'>('IdServer');
  const [cmd, setCmd] = useState('h');
  const [option, setOption] = useState('');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    const res = await api.get<{ list: CmdItem[] }>('/api/admin/rustdesk/cmdList');
    setCmds(res.list);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runCmd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setOutput('');
    setRunning(true);
    try {
      const res = await api.post<{ output: string }>('/api/admin/rustdesk/sendCmd', {
        cmd,
        option,
        target,
      });
      setOutput(res.output || '(Sin salida)');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error ejecutando comando');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Servidor RustDesk (hbbs / hbbr)"
        description="Consola administrativa protegida para enviar comandos TCP locales."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Ejecutar comando</h2>
          <form onSubmit={runCmd} className="space-y-3.5">
            <Select
              label="Servicio destino"
              value={target}
              onChange={(e) => setTarget(e.target.value as 'IdServer' | 'RelayServer')}
            >
              <option value="IdServer">ID Server (hbbs - 21115)</option>
              <option value="RelayServer">Relay Server (hbbr - 21117)</option>
            </Select>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Comando" value={cmd} onChange={(e) => setCmd(e.target.value)} required />
              <Input
                label="Parámetros (opcional)"
                value={option}
                onChange={(e) => setOption(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={running}>
              <Play className="h-3.5 w-3.5" />
              {running ? 'Enviando...' : 'Ejecutar'}
            </Button>
          </form>

          {error && (
            <div className="mt-4 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {error}
            </div>
          )}
          {output && (
            <pre className="mt-4 max-h-60 overflow-auto rounded border border-zinc-200 bg-zinc-950 p-3 font-mono text-xs text-zinc-100">
              {output}
            </pre>
          )}
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Comandos disponibles</h2>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {cmds.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2.5">
                <div>
                  <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    <span className="font-mono text-xs text-zinc-700 dark:text-zinc-300">{c.cmd}</span> — {c.alias}
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">{c.explain}</div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setCmd(c.cmd);
                    setOption(c.option);
                    setTarget(c.target === '21117' ? 'RelayServer' : 'IdServer');
                  }}
                >
                  Cargar
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

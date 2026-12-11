import React, { useEffect, useState } from 'react';
import { Moon, RefreshCw, Sun } from 'lucide-react';
import { Button, Input } from '../components/ui';
import { AuthUser, useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api, ApiError } from '../lib/api';

interface LoginOptions {
  ops: string[];
  register: boolean;
  need_captcha: boolean;
  disable_pwd: boolean;
}

export function LoginPage() {
  const { loginSuccess } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [options, setOptions] = useState<LoginOptions | null>(null);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [needCaptcha, setNeedCaptcha] = useState(false);
  const [captchaId, setCaptchaId] = useState('');
  const [captchaB64, setCaptchaB64] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const loadCaptcha = async () => {
    try {
      const res = await api.get<{ captcha: { id: string; b64: string } }>('/api/admin/captcha');
      setCaptchaId(res.captcha.id);
      setCaptchaB64(res.captcha.b64);
      setCaptchaInput('');
    } catch {
      // Ignorar si falla carga puntual
    }
  };

  useEffect(() => {
    api
      .get<LoginOptions>('/api/admin/login-options')
      .then((res) => {
        setOptions(res);
        if (res.need_captcha) {
          setNeedCaptcha(true);
          void loadCaptcha();
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);

    try {
      if (mode === 'login') {
        const res = await api.post<AuthUser>('/api/admin/login', {
          username,
          password,
          platform: 'web',
          captcha: captchaInput,
          captcha_id: captchaId,
        });
        loginSuccess(res);
      } else {
        const res = await api.post<AuthUser | null>('/api/admin/user/register', {
          username,
          email,
          password,
          confirm_password: confirmPassword,
        });
        if (res && res.token) {
          loginSuccess(res);
        } else {
          setInfo('Cuenta creada correctamente. Un administrador debe activarla antes de acceder.');
          setMode('login');
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.code === 110) {
          setNeedCaptcha(true);
          void loadCaptcha();
        }
      } else {
        setError('No se pudo conectar con el servidor');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-zinc-50 px-4 dark:bg-zinc-950">
      <button
        type="button"
        onClick={toggleTheme}
        className="absolute top-4 right-4 rounded-md border border-zinc-200 bg-white p-2 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer"
        aria-label="Cambiar tema"
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-7 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-6">
          <div className="mb-3 flex h-8 w-8 items-center justify-center rounded bg-zinc-900 text-sm font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
            R
          </div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            {mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Panel de administración y equipos RustDesk
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
            {info}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Usuario"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="admin"
            autoComplete="username"
            required
          />

          {mode === 'register' && (
            <Input
              label="Correo electrónico (opcional)"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nombre@empresa.com"
              autoComplete="email"
            />
          )}

          <Input
            label="Contraseña"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
          />

          {mode === 'register' && (
            <Input
              label="Confirmar contraseña"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          )}

          {mode === 'login' && needCaptcha && (
            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-700">
                Verificación de seguridad
              </span>
              <div className="mb-2 flex items-center gap-2">
                {captchaB64 && (
                  <img
                    src={captchaB64}
                    alt="Código captcha"
                    className="h-10 rounded border border-zinc-200 bg-zinc-50"
                  />
                )}
                <Button type="button" variant="secondary" size="sm" onClick={() => void loadCaptcha()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Recargar
                </Button>
              </div>
              <Input
                value={captchaInput}
                onChange={(e) => setCaptchaInput(e.target.value)}
                placeholder="Escribe los 4 caracteres"
                required
              />
            </div>
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting
              ? 'Procesando...'
              : mode === 'login'
                ? 'Entrar'
                : 'Registrar cuenta'}
          </Button>
        </form>

        {options?.register && (
          <div className="mt-5 border-t border-zinc-100 pt-4 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className="font-medium text-zinc-900 hover:underline dark:text-zinc-100 cursor-pointer"
              >
                ¿No tienes cuenta? Regístrate aquí
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className="font-medium text-zinc-900 hover:underline dark:text-zinc-100 cursor-pointer"
              >
                Ya tengo cuenta, iniciar sesión
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

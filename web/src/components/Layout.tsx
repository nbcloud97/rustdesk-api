import React, { useState } from 'react';
import {
  BookUser,
  FolderKanban,
  History,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Server,
  ShieldCheck,
  Sun,
  Terminal,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export type RouteKey =
  | 'my-peers'
  | 'my-ab'
  | 'my-collections'
  | 'my-logs'
  | 'my-profile'
  | 'admin-users'
  | 'admin-peers'
  | 'admin-groups'
  | 'admin-audit'
  | 'admin-oauth'
  | 'admin-server';

interface NavItem {
  key: RouteKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const personalNav: NavItem[] = [
  { key: 'my-peers', label: 'Mis equipos', icon: Monitor },
  { key: 'my-ab', label: 'Mi libreta', icon: BookUser },
  { key: 'my-collections', label: 'Colecciones', icon: FolderKanban },
  { key: 'my-logs', label: 'Mis accesos', icon: History },
  { key: 'my-profile', label: 'Mi cuenta', icon: UserCog },
];

const adminNav: NavItem[] = [
  { key: 'admin-users', label: 'Usuarios', icon: Users },
  { key: 'admin-peers', label: 'Todos los equipos', icon: Server },
  { key: 'admin-groups', label: 'Grupos', icon: Layers },
  { key: 'admin-audit', label: 'Auditoría', icon: ShieldCheck },
  { key: 'admin-oauth', label: 'Proveedores OAuth', icon: KeyRound },
  { key: 'admin-server', label: 'Servidor RustDesk', icon: Terminal },
];

export function Layout({
  activeRoute,
  onNavigate,
  children,
}: {
  activeRoute: RouteKey;
  onNavigate: (route: RouteKey) => void;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const renderNavGroup = (title: string, items: NavItem[]) => (
    <div className="mb-6">
      <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
        {title}
      </div>
      <nav className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.key;
          return (
            <button
              key={item.key}
              onClick={() => {
                onNavigate(item.key);
                setMobileOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors cursor-pointer ${
                active
                  ? 'bg-zinc-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-zinc-200 bg-white px-3 py-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <div className="mb-6 flex items-center justify-between px-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
              R
            </span>
            <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              RustDesk Control
            </span>
          </div>
          <button
            className="rounded p-1 text-zinc-500 lg:hidden dark:text-zinc-400"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {renderNavGroup('Espacio personal', personalNav)}
        {user?.is_admin && renderNavGroup('Administración', adminNav)}
      </div>

      <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
        <div className="mb-2 px-2.5">
          <div className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
            {user?.nickname || user?.username}
          </div>
          <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
            {user?.is_admin ? 'Administrador' : 'Usuario estándar'}
          </div>
        </div>
        <button
          onClick={toggleTheme}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          <span>{theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>
        <button
          onClick={() => void logout()}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>Cerrar sesión</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 lg:flex">
      {/* Sidebar escritorio */}
      <aside className="hidden w-60 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Sidebar móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-60">{sidebarContent}</div>
          <div className="flex-1 bg-zinc-950/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Contenido */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center justify-between border-b border-zinc-200 bg-white px-4 dark:border-zinc-800 dark:bg-zinc-900 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded p-1.5 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            aria-label="Abrir menú"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            RustDesk Control
          </span>
          <button
            onClick={toggleTheme}
            className="rounded p-1.5 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            aria-label="Cambiar tema"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

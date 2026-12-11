import { useState } from 'react';
import { Layout, RouteKey } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { AdminGroupsPage } from './pages/admin/AdminGroupsPage';
import { AdminOauthPage } from './pages/admin/AdminOauthPage';
import { AdminPeersPage } from './pages/admin/AdminPeersPage';
import { AdminServerPage } from './pages/admin/AdminServerPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { LoginPage } from './pages/LoginPage';
import { MyAddressBookPage } from './pages/personal/MyAddressBookPage';
import { MyCollectionsPage } from './pages/personal/MyCollectionsPage';
import { MyLogsPage } from './pages/personal/MyLogsPage';
import { MyPeersPage } from './pages/personal/MyPeersPage';
import { MyProfilePage } from './pages/personal/MyProfilePage';

function AppShell() {
  const { user, loading } = useAuth();
  const [route, setRoute] = useState<RouteKey>('my-peers');

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 text-sm text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
        Cargando panel...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const renderPage = () => {
    switch (route) {
      case 'my-peers':
        return <MyPeersPage />;
      case 'my-ab':
        return <MyAddressBookPage />;
      case 'my-collections':
        return <MyCollectionsPage />;
      case 'my-logs':
        return <MyLogsPage />;
      case 'my-profile':
        return <MyProfilePage />;
      case 'admin-users':
        return user.is_admin ? <AdminUsersPage /> : <MyPeersPage />;
      case 'admin-peers':
        return user.is_admin ? <AdminPeersPage /> : <MyPeersPage />;
      case 'admin-groups':
        return user.is_admin ? <AdminGroupsPage /> : <MyPeersPage />;
      case 'admin-audit':
        return user.is_admin ? <AdminAuditPage /> : <MyPeersPage />;
      case 'admin-oauth':
        return user.is_admin ? <AdminOauthPage /> : <MyPeersPage />;
      case 'admin-server':
        return user.is_admin ? <AdminServerPage /> : <MyPeersPage />;
      default:
        return <MyPeersPage />;
    }
  };

  return (
    <Layout activeRoute={route} onNavigate={setRoute}>
      {renderPage()}
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ThemeProvider>
  );
}

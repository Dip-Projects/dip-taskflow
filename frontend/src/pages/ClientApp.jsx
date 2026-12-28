import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { isClient, syncSiteUser } from '../lib/api';
import { useEffect } from 'react';
import ClientPortal from './client/ClientPortal';
import Dec28Decor from '../components/Dec28Decor';
import NewYearCountdown from '../components/NewYearCountdown';
import { useDec28Theme } from '../lib/dec28Theme';

export default function ClientApp() {
  const { user, isAuthenticated } = useAuth();
  const dec28Theme = useDec28Theme();

  useEffect(() => {
    if (user) syncSiteUser(user);
  }, [user]);

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!isClient(user)) return <Navigate to="/app" replace />;

  return (
    <div className={dec28Theme ? 'dec28-theme' : undefined}>
      {dec28Theme && <Dec28Decor />}
      <NewYearCountdown />
      <ClientPortal />
    </div>
  );
}

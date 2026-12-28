import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { isHr } from '../lib/api';
import ChristmasDecor from '../components/ChristmasDecor';
import Dec28Decor from '../components/Dec28Decor';
import NewYearCountdown from '../components/NewYearCountdown';
import { useChristmasSeason } from '../lib/christmasSeason';
import { useDec28Theme } from '../lib/dec28Theme';
import HrPortal from './hr/HrPortal';

export default function HrApp() {
  const { user, isAuthenticated, logout } = useAuth();
  const christmasSeason = useChristmasSeason();
  const dec28Theme = useDec28Theme();
  const navigate = useNavigate();

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  const role = String(user?.role || '').toLowerCase();
  const allowed = role === 'admin' || isHr(user);
  if (!allowed) {
    return <Navigate to="/app" replace />;
  }

  const doLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const goOffice = () => {
    navigate('/app');
  };

  const hrClasses = [
    christmasSeason ? 'christmas-hr' : '',
    dec28Theme ? 'dec28-theme' : '',
  ].filter(Boolean).join(' ') || undefined;

  return (
    <div className={hrClasses}>
      {christmasSeason && <ChristmasDecor />}
      {dec28Theme && <Dec28Decor />}
      <NewYearCountdown />
      <HrPortal
        user={user}
        onLogout={doLogout}
        onOpenOffice={role === 'admin' ? goOffice : undefined}
      />
    </div>
  );
}

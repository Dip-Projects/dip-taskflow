import { Navigate, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import { syncSiteUser, canToggleMdo } from '../lib/api';
import MDOPortal from './mdo/MDOPortal';
import ChristmasDecor from '../components/ChristmasDecor';
import Dec28Decor from '../components/Dec28Decor';
import NewYearCountdown from '../components/NewYearCountdown';
import { useChristmasSeason } from '../lib/christmasSeason';
import { useDec28Theme } from '../lib/dec28Theme';
import './SurfaceToggle.css';

export default function MdoApp() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const christmasSeason = useChristmasSeason();
  const dec28Theme = useDec28Theme();

  useEffect(() => {
    if (user) syncSiteUser(user);
  }, [user]);

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  if ((user?.role || '').toLowerCase() === 'client' || (user?.department || '').toLowerCase() === 'client') {
    return <Navigate to="/client" replace />;
  }

  if (!canToggleMdo(user)) {
    return <Navigate to="/app" replace />;
  }

  const doLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const goOffice = () => {
    localStorage.setItem('tf_surface', 'app');
    navigate('/app');
  };

  return (
    <div className={`site-shell site-theme${christmasSeason ? ' christmas-mdo' : ''}${dec28Theme ? ' dec28-theme' : ''}`}>
      {christmasSeason && <ChristmasDecor />}
      {dec28Theme && <Dec28Decor />}
      <NewYearCountdown />
      <div className="tf-surface-bar">
        <span className="tf-surface-label">Switch view</span>
        <div className="tf-surface-toggle">
          <button type="button" className="active" disabled>
            MDO
          </button>
          <button type="button" onClick={goOffice}>
            Office
          </button>
        </div>
      </div>
      <div className="site-shell-body">
        <MDOPortal onLogout={doLogout} />
      </div>
    </div>
  );
}

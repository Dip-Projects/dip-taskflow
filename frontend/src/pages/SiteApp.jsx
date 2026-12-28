import { Navigate, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import { syncSiteUser, isSitePortalOnlyStaff } from '../lib/api';
import SitePortal from './site/SitePortal';
import QrAttendance from './site/QrAttendance';
import ChristmasDecor from '../components/ChristmasDecor';
import Dec28Decor from '../components/Dec28Decor';
import NewYearCountdown from '../components/NewYearCountdown';
import { useChristmasSeason } from '../lib/christmasSeason';
import { useDec28Theme } from '../lib/dec28Theme';
import './SurfaceToggle.css';

export default function SiteApp() {
  const { user, isAuthenticated, canToggleSite, canToggleMdo, isSiteEngineer } = useAuth();
  const christmasSeason = useChristmasSeason();
  const dec28Theme = useDec28Theme();
  const navigate = useNavigate();
  const location = useLocation();
  const isQrScan = /\/site\/qr-scan\/?$/.test(location.pathname);

  useEffect(() => {
    if (user) syncSiteUser(user);
  }, [user]);

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  if ((user?.role || '').toLowerCase() === 'client' || (user?.department || '').toLowerCase() === 'client') {
    return <Navigate to="/client" replace />;
  }

  if (canToggleMdo && !canToggleSite) {
    const last = localStorage.getItem('tf_surface');
    return <Navigate to={last === 'app' || last === 'office' ? '/app' : '/mdo'} replace />;
  }

  // Site portal: field staff OR office users with Office↔Site permission
  const mayUseSite = isSiteEngineer || isSitePortalOnlyStaff(user) || canToggleSite;
  if (!mayUseSite) {
    return <Navigate to="/app" replace />;
  }

  const goApp = () => {
    localStorage.setItem('tf_surface', 'app');
    navigate('/app');
  };

  return (
    <div className={`site-shell site-theme${christmasSeason ? ' christmas-site' : ''}${dec28Theme ? ' dec28-theme' : ''}`}>
      {christmasSeason && <ChristmasDecor />}
      {dec28Theme && <Dec28Decor />}
      <NewYearCountdown />
      {canToggleSite && !isQrScan && (
        <div className="tf-surface-bar">
          <span className="tf-surface-label">Switch view</span>
          <div className="tf-surface-toggle">
            <button type="button" onClick={goApp}>
              Office
            </button>
            <button type="button" className="active" disabled>
              Site
            </button>
          </div>
        </div>
      )}
      <div className="site-shell-body">
        <Routes>
          <Route path="qr-scan" element={<QrAttendance />} />
          <Route path="*" element={<SitePortal christmasSeason={christmasSeason} />} />
        </Routes>
      </div>
    </div>
  );
}

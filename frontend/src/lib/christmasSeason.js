import { useEffect, useState } from 'react';

export function isChristmasSeason(date = new Date()) {
  return date instanceof Date
    && !Number.isNaN(date.getTime())
    && date.getFullYear() === 2026
    && date.getMonth() === 11
    && date.getDate() >= 19
    && date.getDate() <= 31;
}

export function showChristmasVerifiedCelebration() {
  if (typeof window !== 'undefined') window.__showXmasVerifiedPopup?.();
}

export function useChristmasSeason() {
  const [active, setActive] = useState(() => isChristmasSeason());

  useEffect(() => {
    let timer;
    const scheduleNextCheck = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refresh, nextDay.getTime() - now.getTime() + 50);
    };
    const refresh = () => {
      setActive(isChristmasSeason());
      scheduleNextCheck();
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  useEffect(() => {
    window.dispatchEvent(new Event('tf-christmas-season-changed'));
  }, [active]);

  return active;
}

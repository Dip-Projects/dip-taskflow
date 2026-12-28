import { useEffect, useState } from 'react';

/** Active December 28–31 (month index 11, days 28–31) — runs up to New Year's Day. */
export function isDec28Theme(date = new Date()) {
  return date instanceof Date
    && !Number.isNaN(date.getTime())
    && date.getMonth() === 11
    && date.getDate() >= 28;
}

export function useDec28Theme() {
  const [active, setActive] = useState(() => isDec28Theme());

  useEffect(() => {
    let timer;
    const scheduleNextCheck = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refresh, nextDay.getTime() - now.getTime() + 50);
    };
    const refresh = () => {
      setActive(isDec28Theme());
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

  return active;
}

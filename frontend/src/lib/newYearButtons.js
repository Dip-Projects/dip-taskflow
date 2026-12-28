import { isNewYearCountdownActive } from './newYearCountdown.js';

const FILL = 'linear-gradient(135deg, #061329 0%, #0b2249 55%, #12356e 100%)';
const BLUE = '#0b2249';
const RGB_RE = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/g;

/** Bright brand orange (filled buttons and orange gradient stops), not brown, red, or yellow. */
export function isBrightBrandOrange(r, g, b) {
  r = Number(r);
  g = Number(g);
  b = Number(b);
  if (![r, g, b].every((n) => Number.isFinite(n))) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 18 || max === 0) return false;
  let hue;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  const sat = d / max;
  const light = (max + min) / 2 / 255;
  return hue >= 12 && hue <= 40 && sat >= 0.55 && light >= 0.32 && light <= 0.72;
}

export function cssHasBrightBrandOrange(value) {
  if (!value || value === 'none' || value === 'transparent') return false;
  RGB_RE.lastIndex = 0;
  let match = RGB_RE.exec(value);
  while (match) {
    if (isBrightBrandOrange(match[1], match[2], match[3])) return true;
    match = RGB_RE.exec(value);
  }
  return false;
}

function isLight(color) {
  RGB_RE.lastIndex = 0;
  const match = RGB_RE.exec(color || '');
  if (!match) return true;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const alpha = color.includes('rgba') ? Number(color.split(',')[3]) : 1;
  if (Number.isFinite(alpha) && alpha < 0.35) return true;
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2 / 255 > 0.82;
}

function buttonKind(style) {
  const filled = cssHasBrightBrandOrange(style.backgroundImage)
    || cssHasBrightBrandOrange(style.backgroundColor);
  if (filled) return 'fill';
  const outlined = isLight(style.backgroundColor)
    && (cssHasBrightBrandOrange(style.borderTopColor)
      || cssHasBrightBrandOrange(style.borderRightColor)
      || cssHasBrightBrandOrange(style.borderBottomColor)
      || cssHasBrightBrandOrange(style.borderLeftColor)
      || cssHasBrightBrandOrange(style.color));
  return outlined ? 'outline' : '';
}

function alreadyPainted(el, kind) {
  if (el.dataset.nyMode !== kind) return false;
  if (kind === 'fill') {
    return el.style.getPropertyPriority('background') === 'important'
      && el.style.getPropertyValue('background').includes('#061329');
  }
  return el.style.getPropertyPriority('color') === 'important'
    && el.style.getPropertyValue('color').includes(BLUE);
}

function remember(el) {
  if (el.dataset.nySaved === '1') return;
  el.dataset.nySaved = '1';
  el.dataset.nyBg = el.style.background || '';
  el.dataset.nyBgColor = el.style.backgroundColor || '';
  el.dataset.nyColor = el.style.color || '';
  el.dataset.nyBorder = el.style.borderColor || '';
}

function paint(el, kind) {
  if (alreadyPainted(el, kind)) return;
  remember(el);
  el.dataset.nyMode = kind;
  if (kind === 'fill') {
    el.style.setProperty('background', FILL, 'important');
    el.style.setProperty('color', '#fff', 'important');
    el.style.setProperty('border-color', BLUE, 'important');
    return;
  }
  el.style.setProperty('color', BLUE, 'important');
  el.style.setProperty('border-color', BLUE, 'important');
}

function restore(el) {
  const restoreProp = (prop, value) => {
    if (value) el.style.setProperty(prop, value);
    else el.style.removeProperty(prop);
  };
  restoreProp('background', el.dataset.nyBg || '');
  restoreProp('background-color', el.dataset.nyBgColor || '');
  restoreProp('color', el.dataset.nyColor || '');
  restoreProp('border-color', el.dataset.nyBorder || '');
  delete el.dataset.nyMode;
  delete el.dataset.nySaved;
  delete el.dataset.nyBg;
  delete el.dataset.nyBgColor;
  delete el.dataset.nyColor;
  delete el.dataset.nyBorder;
}

export function paintNewYearButtons(root = document) {
  const buttons = root.querySelectorAll('button, a.btn, a.primary-btn, a.hr-btn, a.lp-btn-primary, [role="button"]');
  buttons.forEach((el) => {
    if (el.closest('.ny-countdown-wrap')) return;
    const kind = buttonKind(getComputedStyle(el));
    if (kind) paint(el, kind);
  });
  root.querySelectorAll('button [style], [role="button"] [style]').forEach((el) => {
    const kind = buttonKind(getComputedStyle(el));
    if (kind === 'fill') paint(el, 'fill');
  });
}

export function clearNewYearButtons(root = document) {
  root.querySelectorAll('[data-ny-saved]').forEach(restore);
}

/** Dark-blue button theme while the New Year countdown is active (Dec 28–31). */
export function startNewYearButtonTheme() {
  const root = document.documentElement;
  let debounce = 0;
  let painting = false;

  const apply = () => {
    const active = isNewYearCountdownActive(new Date());
    root.classList.toggle('ny-period', active);
    painting = true;
    if (active) paintNewYearButtons(document);
    else clearNewYearButtons(document);
    window.setTimeout(() => {
      painting = false;
    }, 0);
  };

  const schedule = () => {
    if (painting) return;
    window.clearTimeout(debounce);
    debounce = window.setTimeout(apply, 40);
  };

  apply();
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'disabled'],
  });

  const interval = window.setInterval(apply, 30000);
  let midnight = 0;
  const scheduleMidnight = () => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    midnight = window.setTimeout(() => {
      apply();
      scheduleMidnight();
    }, next.getTime() - now.getTime() + 50);
  };
  scheduleMidnight();

  return () => {
    observer.disconnect();
    window.clearTimeout(debounce);
    window.clearInterval(interval);
    window.clearTimeout(midnight);
    root.classList.remove('ny-period');
    clearNewYearButtons(document);
  };
}

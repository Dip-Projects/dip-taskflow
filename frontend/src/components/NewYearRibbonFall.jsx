import { useEffect } from 'react';
import nyFireworks from '../assets/ny-fireworks.png';
import nyVineLights from '../assets/ny-vine-lights.png';
import './NewYearRibbonFall.css';

const HOST_SELECTOR = [
  '.main-content',
  '.site-shell-body',
  '.hr-shell',
  '.client-shell',
].join(', ');

const RIBBON_PALETTE = [
  { main: '#f59e0b', highlight: '#fef08a', shadow: '#b45309' }, // gold
  { main: '#eab308', highlight: '#fffbeb', shadow: '#a16207' }, // bright gold
  { main: '#cbd5e1', highlight: '#ffffff', shadow: '#64748b' }, // silver
  { main: '#94a3b8', highlight: '#f1f5f9', shadow: '#475569' }, // cool silver
];

function drawRibbon(ctx, r) {
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.rotate(r.rot);

  const flip = Math.cos(r.twistPhase);
  const w = Math.max(1.8, r.width * Math.abs(flip));
  const h = r.length;

  // Metallic curling ribbon wave
  const grad = ctx.createLinearGradient(-w, -h / 2, w, h / 2);
  if (flip >= 0) {
    grad.addColorStop(0, r.palette.shadow);
    grad.addColorStop(0.45, r.palette.highlight);
    grad.addColorStop(1, r.palette.main);
  } else {
    grad.addColorStop(0, r.palette.main);
    grad.addColorStop(0.55, r.palette.shadow);
    grad.addColorStop(1, r.palette.highlight);
  }

  ctx.globalAlpha = r.alpha;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.quadraticCurveTo(w * 0.9, -h * 0.15, -w / 2, h / 2);
  ctx.lineTo(w / 2, h / 2);
  ctx.quadraticCurveTo(w * 1.4, -h * 0.15, w / 2, -h / 2);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

export function startRibbonFall() {
  const existing = document.querySelector('.ny-ribbon-canvas');
  if (existing) return () => {};

  const canvas = document.createElement('canvas');
  canvas.className = 'ny-ribbon-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  const ensureHost = () => {
    const host = document.querySelector(HOST_SELECTOR) || document.body;
    if (canvas.parentElement !== host) {
      host.prepend(canvas);
    }
  };
  ensureHost();

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return () => {};
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  let width = window.innerWidth;
  let height = window.innerHeight;
  let topOffset = 0;
  let cHeight = height;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();

  const getTopbarBottom = () => {
    const bar = document.querySelector('.topbar, .app-navbar');
    if (!bar) return 0;
    return Math.max(0, Math.round(bar.getBoundingClientRect().bottom));
  };

  const resize = () => {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    topOffset = getTopbarBottom();
    cHeight = Math.max(1, height - topOffset);
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.style.top = `${topOffset}px`;
    canvas.style.height = `${cHeight}px`;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(cHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', resize, { passive: true });

  const RIBBON_COUNT = 44;
  const ribbons = Array.from({ length: RIBBON_COUNT }, () => ({
    x: Math.random() * width,
    y: Math.random() * cHeight,
    width: 4 + Math.random() * 4.5,
    length: 14 + Math.random() * 14,
    vy: 28 + Math.random() * 38,
    vx: (Math.random() - 0.5) * 16,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 1.4,
    swayPhase: Math.random() * Math.PI * 2,
    swaySpeed: 0.9 + Math.random() * 1.1,
    twistPhase: Math.random() * Math.PI * 2,
    twistSpeed: 1.6 + Math.random() * 2.2,
    alpha: 0.68 + Math.random() * 0.28,
    palette: RIBBON_PALETTE[Math.floor(Math.random() * RIBBON_PALETTE.length)],
  }));

  const obs = new MutationObserver(ensureHost);
  obs.observe(document.body, { childList: true, subtree: true });

  if (reducedMotion) {
    ribbons.forEach((r) => drawRibbon(ctx, r));
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', resize);
      canvas.remove();
    };
  }

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    ctx.clearRect(0, 0, width, cHeight);
    for (const r of ribbons) {
      r.swayPhase += r.swaySpeed * dt;
      r.twistPhase += r.twistSpeed * dt;
      r.x += (r.vx + Math.sin(r.swayPhase) * 18) * dt;
      r.y += r.vy * dt;
      r.rot += r.vRot * dt;

      if (r.y > cHeight + 24) {
        r.y = -24;
        r.x = Math.random() * width;
      }
      if (r.x < -24) r.x = width + 24;
      if (r.x > width + 24) r.x = -24;

      drawRibbon(ctx, r);
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    obs.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', resize);
    canvas.remove();
  };
}

const MENU_HOVER_SELECTOR = [
  '.sidebar button',
  '.sidebar a',
  '.nav-item',
  '.nav-btn',
  '.nav-group-toggle',
  '.topbar-chip',
  '.topbar-more',
  '.topbar-quick button',
  '.topbar-quick a',
  '.tf-surface-toggle button',
  '.navbar-portal-btn',
  '[role="tab"]',
  '[role="menuitem"]',
].join(', ');

// Interactive / menu / document elements — clicking one of these does NOT count
// as a "blank" click, so no cracker is fired.
const INTERACTIVE_CLICK_SELECTOR = [
  'button',
  'a',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[contenteditable="true"]',
  '.tf-doc',
  '.doc-item',
  '.file-item',
  '.drawing-item',
  '[data-doc]',
  MENU_HOVER_SELECTOR,
].join(', ');

const GLITTER_COLORS = [
  [255, 251, 235], // white-gold
  [253, 224, 71],  // bright gold
  [250, 204, 21],  // gold
  [226, 232, 240], // bright silver
  [255, 255, 255], // sparkle white
];

// Random vivid colours for the blank-click cracker bursts.
const CRACKER_COLORS = [
  [255, 251, 235], // white
  [253, 224, 71],  // yellow
  [250, 204, 21],  // gold
  [249, 115, 22],  // orange
  [239, 68, 68],   // red
  [251, 113, 133], // rose
  [34, 197, 94],   // green
  [45, 212, 191],  // teal
  [56, 189, 248],  // sky
  [129, 140, 248], // indigo
  [167, 139, 250], // violet
  [244, 114, 182], // pink
];

function drawStar(ctx, x, y, r, rot, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    const mid = a + Math.PI / 4;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(mid) * (r * 0.28), Math.sin(mid) * (r * 0.28));
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function startGlitterEffects() {
  const existing = document.querySelector('.ny-glitter-canvas');
  if (existing) return () => {};

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return () => {};

  const canvas = document.createElement('canvas');
  canvas.className = 'ny-glitter-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return () => {};
  }

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();
  let lastEmit = 0;
  const particles = [];
  const flashes = [];

  const resize = () => {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  const spawn = (x, y, count, spread, speedMin, speedMax) => {
    for (let i = 0; i < count; i += 1) {
      if (particles.length >= 220) break;
      const angle = Math.random() * Math.PI * 2;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      particles.push({
        x: x + (Math.random() - 0.5) * spread,
        y: y + (Math.random() - 0.5) * spread,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 8,
        r: 2.5 + Math.random() * 4.5,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 4.2,
        age: 0,
        life: 0.45 + Math.random() * 0.55,
        color: GLITTER_COLORS[Math.floor(Math.random() * GLITTER_COLORS.length)],
        twinkle: Math.random() * Math.PI * 2,
      });
    }
  };

  // Explosive cracker burst fired when the user clicks an empty/blank area.
  const spawnCracker = (x, y) => {
    const primary = CRACKER_COLORS[Math.floor(Math.random() * CRACKER_COLORS.length)];
    const white = CRACKER_COLORS[0];
    flashes.push({ x, y, age: 0, life: 0.42, color: primary });
    const count = 52 + Math.floor(Math.random() * 24);
    const maxSpeed = 170 + Math.random() * 130;
    for (let i = 0; i < count; i += 1) {
      if (particles.length >= 520) break;
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
      const speed = maxSpeed * (0.35 + Math.random() * 0.75);
      particles.push({
        cracker: true,
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 1.2 + Math.random() * 1.8,
        age: 0,
        life: 0.6 + Math.random() * 0.6,
        // Mostly the burst's colour, with a few white sparks.
        color: i % 5 === 0 ? white : primary,
      });
    }
  };

  const onClick = (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !target.closest(INTERACTIVE_CLICK_SELECTOR)) {
      // Blank click → fire a cracker at the click point.
      spawnCracker(e.clientX, e.clientY);
    } else {
      spawn(e.clientX, e.clientY, 16, 10, 26, 95);
    }
  };

  const onMouseMove = (e) => {
    if (!e.target?.closest?.(MENU_HOVER_SELECTOR)) return;
    const now = performance.now();
    if (now - lastEmit < 28) return;
    lastEmit = now;
    spawn(e.clientX, e.clientY, 3, 8, 8, 34);
  };

  window.addEventListener('click', onClick, true);
  window.addEventListener('mousemove', onMouseMove, { passive: true });

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    ctx.clearRect(0, 0, width, height);

    // Cracker muzzle flashes
    for (let i = flashes.length - 1; i >= 0; i -= 1) {
      const f = flashes[i];
      f.age += dt;
      if (f.age >= f.life) {
        flashes.splice(i, 1);
        continue;
      }
      const k = f.age / f.life;
      const r = 10 + k * 48;
      const a = (1 - k) * 0.5;
      const c = f.color || [253, 224, 71];
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      grad.addColorStop(0, `rgba(255, 251, 235, ${a})`);
      grad.addColorStop(0.5, `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a * 0.55})`);
      grad.addColorStop(1, `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }

      if (p.cracker) {
        // Explosive spark that shoots out then falls.
        p.px = p.x;
        p.py = p.y;
        p.vx *= Math.pow(0.2, dt);
        p.vy = p.vy * Math.pow(0.2, dt) + 44 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const prog = p.age / p.life;
        const alpha = Math.max(0, 1 - Math.pow(prog, 1.4));
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        ctx.moveTo(p.px - p.vx * 0.035, p.py - p.vy * 0.035);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(${p.color[0]}, ${p.color[1]}, ${p.color[2]}, ${alpha * 0.9})`;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 251, 235, ${alpha})`;
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        continue;
      }

      p.vx *= Math.pow(0.26, dt);
      p.vy = p.vy * Math.pow(0.32, dt) + 52 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;

      const prog = p.age / p.life;
      const twinkle = 0.55 + 0.45 * Math.sin(now * 0.022 + p.twinkle);
      const alpha = Math.max(0, (1 - Math.pow(prog, 1.35)) * twinkle);
      drawStar(ctx, p.x, p.y, p.r * (1 - prog * 0.3), p.rot, p.color, alpha);
    }

    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('mousemove', onMouseMove);
    canvas.remove();
  };
}

export function startNewYearCardDecor() {
  const created = [];

  const sync = () => {
    const appendImg = (parent, className, src) => {
      if (!parent.querySelector(`.${className}`)) {
        const img = document.createElement('img');
        img.src = src;
        img.className = className;
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        img.draggable = false;
        parent.appendChild(img);
        created.push(img);
      }
    };

    // 1. ONLY fireworks image in the bottom-right corner of Admin & Head calendars
    document.querySelectorAll('.tf-dash-calendar, .hd-calendar-card').forEach((cal) => {
      cal.querySelectorAll('.ny-cal-corner-vine').forEach((el) => el.remove());
      appendImg(cal, 'ny-cal-corner-fireworks', nyFireworks);
    });

    // 2. ONLY vine lights in the bottom-right corner of Rating report
    document.querySelectorAll('.tf-dash-score').forEach((card) => {
      appendImg(card, 'ny-rating-corner-vine', nyVineLights);
    });

    // 3. ONLY 1 vine image in the bottom-right corner of Task activity (no fireworks, no other vines)
    document.querySelectorAll('section.tf-dash-heatmap').forEach((card) => {
      card.querySelectorAll('.ny-heatmap-bottom-vines, .ny-heatmap-corner-fireworks').forEach((el) => el.remove());
      appendImg(card, 'ny-heatmap-corner-vine', nyVineLights);
    });
  };

  sync();
  let raf = 0;
  const obs = new MutationObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      sync();
    });
  });
  obs.observe(document.body, { childList: true, subtree: true });

  return () => {
    obs.disconnect();
    if (raf) cancelAnimationFrame(raf);
    created.forEach((el) => el.remove());
  };
}

export default function NewYearRibbonFall() {
  useEffect(() => startRibbonFall(), []);
  return null;
}

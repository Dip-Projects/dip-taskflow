import { useEffect } from 'react';
import './SnowFall.css';

const PILE_SELECTOR = [
  '.dec28-theme .table-card',
  '.dec28-theme .table-wrap',
  '.dec28-theme .table-scroll',
  '.dec28-theme .hd-table-wrap',
  '.dec28-theme .hr-table-wrap',
  '.dec28-theme .hd-clock-records',
  '.dec28-theme .task-deliverables-table-wrap',
  '.dec28-theme .task-deliverables-excel-wrap',
  '.dec28-theme .tf-dash-card',
  '.dec28-theme .hd-section',
  '.dec28-theme .hr-card',
  '.dec28-theme .card',
].join(', ');

const HOST_SELECTOR = [
  '.dec28-theme .main-content',
  '.dec28-theme .site-shell-body',
  '.dec28-theme .hr-shell',
  '.dec28-theme .client-shell',
].join(', ');

const SECTION_SNOW_SELECTOR = [
  '.dec28-theme .tf-dash-calendar',
  '.dec28-theme .hd-calendar-card',
  '.dec28-theme .hr-cal',
  '.dec28-theme section.tf-dash-heatmap',
].join(', ');

const SECTION_FLAKE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path stroke="rgba(148,163,184,0.72)" stroke-width="2.1" d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1"/>
    <path stroke="rgba(255,255,255,0.95)" stroke-width="1.15" d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1"/>
  </g>
</svg>`;

const SECTION_FLAKES = [
  { left: '4%', size: 11, dur: '11.5s', delay: '-1s' },
  { left: '11%', size: 12, dur: '12.5s', delay: '-5.5s' },
  { left: '19%', size: 10, dur: '13s', delay: '-2.2s' },
  { left: '27%', size: 13, dur: '11s', delay: '-8.4s' },
  { left: '34%', size: 10, dur: '14s', delay: '-4.1s' },
  { left: '42%', size: 12, dur: '12s', delay: '-6.8s' },
  { left: '49%', size: 11, dur: '13.5s', delay: '-0.6s' },
  { left: '57%', size: 13, dur: '10.8s', delay: '-7.2s' },
  { left: '64%', size: 10, dur: '12.8s', delay: '-3.5s' },
  { left: '72%', size: 12, dur: '11.2s', delay: '-9.1s' },
  { left: '79%', size: 11, dur: '13.2s', delay: '-5s' },
  { left: '86%', size: 12, dur: '12.2s', delay: '-1.8s' },
  { left: '92%', size: 10, dur: '11.8s', delay: '-6.3s' },
  { left: '97%', size: 11, dur: '13.8s', delay: '-3.9s' },
];

function syncSectionSnow() {
  document.querySelectorAll(SECTION_SNOW_SELECTOR).forEach((el) => {
    if (el.querySelector(':scope > .dec28-section-snow')) return;
    if (window.getComputedStyle(el).position === 'static') {
      el.style.position = 'relative';
    }
    const wrap = document.createElement('div');
    wrap.className = 'dec28-section-snow';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML = SECTION_FLAKES.map((f) => (
      `<span class="dec28-section-flake" style="left:${f.left};width:${f.size}px;height:${f.size}px;animation-duration:${f.dur};animation-delay:${f.delay}">${SECTION_FLAKE_SVG}</span>`
    )).join('');
    el.prepend(wrap);
  });
}

function drawSnowflake(ctx, x, y, r, rot, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const traceCrystal = () => {
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      ctx.rotate(Math.PI / 3);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r);
      const b1 = r * 0.55;
      const barb = r * 0.28;
      ctx.moveTo(0, -b1);
      ctx.lineTo(-barb, -b1 - barb * 0.75);
      ctx.moveTo(0, -b1);
      ctx.lineTo(barb, -b1 - barb * 0.75);
    }
  };

  traceCrystal();
  ctx.strokeStyle = `rgba(148, 163, 184, ${alpha * 0.75})`;
  ctx.lineWidth = Math.max(1.8, r * 0.28);
  ctx.stroke();

  // White inner crystal
  traceCrystal();
  ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.lineWidth = Math.max(1.0, r * 0.16);
  ctx.stroke();

  ctx.restore();
}

export default function SnowFall() {
  useEffect(() => {
    // Mount bgCanvas inside the main content container so it stays strictly behind
    // cards/tables/calendar and never covers the sidebar or topbar.
    const bgCanvas = document.createElement('canvas');
    bgCanvas.className = 'dec28-snow-canvas';
    bgCanvas.setAttribute('aria-hidden', 'true');

    const ensureHost = () => {
      const host = document.querySelector(HOST_SELECTOR) || document.body;
      if (bgCanvas.parentElement !== host) {
        host.prepend(bgCanvas);
      }
    };
    ensureHost();

    const fgCanvas = document.createElement('canvas');
    fgCanvas.className = 'dec28-snow-fg-canvas';
    fgCanvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(fgCanvas);

    const bgCtx = bgCanvas.getContext('2d');
    const fgCtx = fgCanvas.getContext('2d');
    if (!bgCtx || !fgCtx) {
      bgCanvas.remove();
      fgCanvas.remove();
      return undefined;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const FG_HEIGHT = 72;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let topOffset = 0;
    let bgHeight = height;
    let dpr = 1;
    let rafId = 0;
    let lastTime = performance.now();
    let pileSyncTimer = 0;

    const pileDepths = new WeakMap();
    const piles = new Set();

    const BOTTOM_COLS = 48;
    const bottomCols = new Float32Array(BOTTOM_COLS).fill(0.08);
    const brushedPuffs = [];
    const bottomPuffs = [];

    const getTopbarBottom = () => {
      const bar = document.querySelector('.topbar, .app-navbar');
      if (!bar) return 0;
      return Math.max(0, Math.round(bar.getBoundingClientRect().bottom));
    };

    const resize = () => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      topOffset = getTopbarBottom();
      bgHeight = Math.max(1, height - topOffset);
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      bgCanvas.style.top = `${topOffset}px`;
      bgCanvas.style.height = `${bgHeight}px`;
      bgCanvas.width = Math.floor(width * dpr);
      bgCanvas.height = Math.floor(bgHeight * dpr);
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      fgCanvas.width = Math.floor(width * dpr);
      fgCanvas.height = Math.floor(FG_HEIGHT * dpr);
      fgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const syncTopOffset = () => {
      const nextTop = getTopbarBottom();
      if (Math.abs(nextTop - topOffset) > 1) {
        topOffset = nextTop;
        bgHeight = Math.max(1, height - topOffset);
        bgCanvas.style.top = `${topOffset}px`;
        bgCanvas.style.height = `${bgHeight}px`;
        bgCanvas.width = Math.floor(width * dpr);
        bgCanvas.height = Math.floor(bgHeight * dpr);
        bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('scroll', syncTopOffset, { passive: true });

    const syncPiles = () => {
      ensureHost();
      syncSectionSnow();
      document.querySelectorAll(PILE_SELECTOR).forEach((el) => {
        if (el.closest('.topbar, .app-navbar, .sidebar, .modal, .modal-backdrop, #view-fms, .fms-sheet, .fms-table, .wvd-table-wrap')) return;
        // Avoid double snow piles on nested containers (e.g. .table-card > .table-scroll)
        if (el.parentElement?.closest(PILE_SELECTOR)) return;
        let pile = el.querySelector(':scope > .dec28-snow-pile');
        if (!pile) {
          if (window.getComputedStyle(el).position === 'static') {
            el.style.position = 'relative';
          }
          pile = document.createElement('div');
          pile.className = 'dec28-snow-pile';
          pile.setAttribute('aria-hidden', 'true');
          el.appendChild(pile);
          pileDepths.set(pile, 0.06);
          piles.add(pile);
        }
        const d = pileDepths.get(pile) ?? 0.06;
        pile.style.setProperty('--snow-depth', d.toFixed(4));
      });
    };

    const spawnBrushedSnow = (x, clientY, vx, vy, count) => {
      const localY = Math.max(0, clientY - topOffset);
      for (let i = 0; i < count; i += 1) {
        if (brushedPuffs.length >= 160) break;
        brushedPuffs.push({
          x: x + (Math.random() - 0.5) * 18,
          y: localY + (Math.random() - 0.5) * 8,
          vx: vx * (0.35 + Math.random() * 0.55) + (Math.random() - 0.5) * 35,
          vy: Math.max(20, vy * 0.3 + Math.random() * 45),
          r: 2.2 + Math.random() * 2.8,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 3.5,
          age: 0,
          life: 0.65 + Math.random() * 0.55,
        });
      }
    };

    // Same brushed-snow puff as the section caps, but drawn on the foreground canvas so it
    // stays visible against the bottom drift instead of falling off the bottom edge.
    const spawnBottomPuffs = (x, clientY, vx, count) => {
      const fgTop = height - FG_HEIGHT;
      for (let i = 0; i < count; i += 1) {
        if (bottomPuffs.length >= 140) break;
        bottomPuffs.push({
          x: x + (Math.random() - 0.5) * 20,
          y: Math.min(FG_HEIGHT - 2, Math.max(1, clientY - fgTop + (Math.random() - 0.5) * 6)),
          vx: vx * 0.25 + (Math.random() - 0.5) * 70,
          vy: -(45 + Math.random() * 95),
          r: 2.2 + Math.random() * 2.6,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 3.5,
          age: 0,
          life: 0.55 + Math.random() * 0.5,
        });
      }
    };

    let lastMouseX = null;
    let lastMouseY = null;
    let lastMouseT = performance.now();

    const onMouseMove = (e) => {
      const now = performance.now();
      const dt = Math.max(0.008, (now - lastMouseT) / 1000);
      const dx = lastMouseX == null ? 0 : e.clientX - lastMouseX;
      const dy = lastMouseY == null ? 0 : e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      lastMouseT = now;

      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      const speed = Math.min(2200, dist / dt);
      const clearPower = Math.min(0.45, (speed / 900) * 0.22);
      const vx = Math.max(-260, Math.min(260, dx / dt));
      const vy = Math.max(-120, Math.min(260, dy / dt));

      const colW = width / BOTTOM_COLS;
      const centerCol = Math.floor(e.clientX / colW);
      const maxNearHeight = 46;
      if (e.clientY >= height - maxNearHeight - 12) {
        let clearedAny = false;
        for (let offset = -3; offset <= 3; offset += 1) {
          const idx = centerCol + offset;
          if (idx < 0 || idx >= BOTTOM_COLS) continue;
          const colH = bottomCols[idx] * 42;
          if (colH > 1 && e.clientY >= height - colH - 14) {
            const falloff = 1 - Math.abs(offset) / 4;
            const prev = bottomCols[idx];
            bottomCols[idx] = Math.max(0, prev - clearPower * falloff);
            if (prev - bottomCols[idx] > 0.01) clearedAny = true;
          }
        }
        if (clearedAny) {
          spawnBottomPuffs(e.clientX, e.clientY, vx, Math.min(7, Math.ceil(speed / 220)));
        }
      }

      piles.forEach((pile) => {
        if (!pile.isConnected) {
          piles.delete(pile);
          return;
        }
        const parent = pile.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        const depth = pileDepths.get(pile) ?? 0;
        if (depth <= 0.01) return;
        const snowZoneH = Math.max(18, depth * 32);
        const inX = e.clientX >= rect.left - 8 && e.clientX <= rect.right + 8;
        const inY = e.clientY >= rect.top - 8 && e.clientY <= rect.top + snowZoneH;
        if (inX && inY) {
          const next = Math.max(0, depth - clearPower * 1.15);
          pileDepths.set(pile, next);
          pile.style.setProperty('--snow-depth', next.toFixed(4));
          const nearLeft = Math.abs(e.clientX - rect.left) < Math.abs(e.clientX - rect.right);
          const cornerX = nearLeft ? rect.left + 8 : rect.right - 8;
          const emitX = (e.clientX * 0.65 + cornerX * 0.35);
          spawnBrushedSnow(emitX, rect.top + 6, vx, Math.max(40, vy), Math.min(7, Math.ceil(speed / 220)));
        }
      });
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });

    const FLAKE_COUNT = 56;
    const flakes = Array.from({ length: FLAKE_COUNT }, () => ({
      x: Math.random() * width,
      y: Math.random() * bgHeight,
      r: 5 + Math.random() * 5,
      vy: 20 + Math.random() * 26,
      vx: (Math.random() - 0.5) * 10,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.65,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.7 + Math.random() * 0.9,
      alpha: 0.75 + Math.random() * 0.25,
    }));

    const drawBottomDrift = () => {
      const hasAny = bottomCols.some((v) => v > 0.01);
      if (!hasAny) return;
      fgCtx.save();
      fgCtx.beginPath();
      fgCtx.moveTo(0, FG_HEIGHT);
      for (let i = 0; i < BOTTOM_COLS; i += 1) {
        const t = i / (BOTTOM_COLS - 1);
        const x = t * width;
        const cornerBoost = 1 + Math.pow(Math.abs(t - 0.5) * 2, 2.2) * 0.35;
        const h = bottomCols[i] * 42 * cornerBoost;
        const y = FG_HEIGHT - h;
        if (i === 0) fgCtx.lineTo(0, y);
        else fgCtx.lineTo(x, y);
      }
      fgCtx.lineTo(width, FG_HEIGHT);
      fgCtx.closePath();

      const grad = fgCtx.createLinearGradient(0, FG_HEIGHT - 56, 0, FG_HEIGHT);
      grad.addColorStop(0, 'rgba(203, 213, 225, 0.92)');
      grad.addColorStop(0.4, 'rgba(219, 227, 236, 0.96)');
      grad.addColorStop(1, 'rgba(190, 202, 216, 0.98)');
      fgCtx.fillStyle = grad;
      fgCtx.fill();

      fgCtx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
      fgCtx.lineWidth = 1.1;
      fgCtx.stroke();
      fgCtx.restore();
    };

    syncPiles();
    const obs = new MutationObserver(syncPiles);
    obs.observe(document.body, { childList: true, subtree: true });

    if (reducedMotion) {
      flakes.forEach((f) => drawSnowflake(bgCtx, f.x, f.y, f.r, f.rot, f.alpha));
      drawBottomDrift();
      return () => {
        obs.disconnect();
        window.removeEventListener('resize', resize);
        window.removeEventListener('scroll', syncTopOffset);
        window.removeEventListener('mousemove', onMouseMove);
        bgCanvas.remove();
        fgCanvas.remove();
        document.querySelectorAll('.dec28-snow-pile, .dec28-section-snow').forEach((el) => el.remove());
      };
    }

    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      for (let i = 0; i < BOTTOM_COLS; i += 1) {
        bottomCols[i] = Math.min(1, bottomCols[i] + dt * 0.0038);
      }

      pileSyncTimer += dt;
      if (pileSyncTimer >= 0.9) {
        pileSyncTimer = 0;
        piles.forEach((pile) => {
          if (!pile.isConnected) {
            piles.delete(pile);
            return;
          }
          const next = Math.min(1, (pileDepths.get(pile) ?? 0) + 0.0034);
          pileDepths.set(pile, next);
          pile.style.setProperty('--snow-depth', next.toFixed(4));
        });
      }

      bgCtx.clearRect(0, 0, width, bgHeight);
      for (const f of flakes) {
        f.swayPhase += f.swaySpeed * dt;
        f.x += (f.vx + Math.sin(f.swayPhase) * 10) * dt;
        f.y += f.vy * dt;
        f.rot += f.vRot * dt;

        if (f.y > bgHeight + 10) {
          f.y = -10;
          f.x = Math.random() * width;
        }
        if (f.x < -12) f.x = width + 12;
        if (f.x > width + 12) f.x = -12;

        drawSnowflake(bgCtx, f.x, f.y, f.r, f.rot, f.alpha);
      }

      for (let i = brushedPuffs.length - 1; i >= 0; i -= 1) {
        const p = brushedPuffs[i];
        p.age += dt;
        if (p.age >= p.life) {
          brushedPuffs.splice(i, 1);
          continue;
        }
        p.vx *= Math.pow(0.45, dt);
        p.vy += 190 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        const alpha = (1 - p.age / p.life) * 0.9;
        drawSnowflake(bgCtx, p.x, p.y, p.r, p.rot, alpha);
      }

      fgCtx.clearRect(0, 0, width, FG_HEIGHT);
      drawBottomDrift();

      for (let i = bottomPuffs.length - 1; i >= 0; i -= 1) {
        const p = bottomPuffs[i];
        p.age += dt;
        if (p.age >= p.life) {
          bottomPuffs.splice(i, 1);
          continue;
        }
        p.vx *= Math.pow(0.6, dt);
        p.vy += 230 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        const alpha = (1 - p.age / p.life) * 0.95;
        drawSnowflake(fgCtx, p.x, p.y, p.r, p.rot, alpha);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      obs.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', syncTopOffset);
      window.removeEventListener('mousemove', onMouseMove);
      bgCanvas.remove();
      fgCanvas.remove();
      document.querySelectorAll('.dec28-snow-pile, .dec28-section-snow').forEach((el) => el.remove());
    };
  }, []);

  return null;
}

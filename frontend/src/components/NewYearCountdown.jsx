import { useEffect } from 'react';
import { getNewYearCountdown, isNewYearDay } from '../lib/newYearCountdown';
import { startGlitterEffects, startNewYearCardDecor } from './NewYearRibbonFall';
import './NewYearCountdown.css';

const BLAST_COLORS = [
  [255, 251, 235], // white-gold
  [253, 224, 71],  // bright yellow
  [250, 204, 21],  // gold
  [249, 115, 22],  // fiery orange
  [251, 113, 133], // festive rose
  [56, 189, 248],  // bright sky
  [167, 139, 250], // soft violet
];

function startNewYearBlasts() {
  const existing = document.querySelector('.ny-celebrate-canvas');
  if (existing) return () => {};

  const canvas = document.createElement('canvas');
  canvas.className = 'ny-celebrate-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return () => {};
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const HEIGHT = 150;
  let width = window.innerWidth;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();
  let spawnTimer = 0;
  const bursts = [];

  const resize = () => {
    width = Math.max(1, window.innerWidth);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const spawnBlast = (xRatio, big = true) => {
    const cx = (xRatio ?? (0.1 + Math.random() * 0.8)) * width;
    const cy = 24 + Math.random() * 58;
    const count = big ? 56 + Math.floor(Math.random() * 24) : 34 + Math.floor(Math.random() * 14);
    const maxSpeed = big ? 95 + Math.random() * 55 : 58 + Math.random() * 32;
    const primary = BLAST_COLORS[Math.floor(Math.random() * BLAST_COLORS.length)];
    const secondary = [254, 240, 138];
    const particles = [];

    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
      const speed = maxSpeed * (0.45 + Math.random() * 0.65);
      const color = i % 3 === 0 ? secondary : primary;
      particles.push({
        x: cx,
        y: cy,
        px: cx,
        py: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: big ? 1.4 + Math.random() * 1.4 : 1.0 + Math.random() * 1.1,
        color,
        twinkle: Math.random() * Math.PI * 2,
      });
    }

    bursts.push({
      cx,
      cy,
      age: 0,
      life: big ? 2.4 + Math.random() * 0.9 : 1.9 + Math.random() * 0.6,
      big,
      particles,
    });
  };

  resize();
  window.addEventListener('resize', resize);

  // Opening celebratory salvo!
  spawnBlast(0.22, true);
  spawnBlast(0.45, true);
  spawnBlast(0.68, true);
  spawnBlast(0.86, true);

  if (reducedMotion) {
    return () => {
      window.removeEventListener('resize', resize);
      canvas.remove();
    };
  }

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    ctx.clearRect(0, 0, width, HEIGHT);
    ctx.globalCompositeOperation = 'lighter';

    spawnTimer += dt;
    if (spawnTimer >= 0.72 && bursts.length < 8) {
      spawnTimer = 0;
      spawnBlast(null, Math.random() > 0.35);
    }

    for (let i = bursts.length - 1; i >= 0; i -= 1) {
      const b = bursts[i];
      b.age += dt;
      const progress = b.age / b.life;
      if (progress >= 1) {
        bursts.splice(i, 1);
        continue;
      }

      if (b.age < 0.45) {
        const flashAlpha = (1 - b.age / 0.45) * (b.big ? 0.55 : 0.35);
        const r = b.big ? 42 : 26;
        const grad = ctx.createRadialGradient(b.cx, b.cy, 0, b.cx, b.cy, r);
        grad.addColorStop(0, `rgba(255, 251, 235, ${flashAlpha})`);
        grad.addColorStop(0.45, `rgba(253, 224, 71, ${flashAlpha * 0.5})`);
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      const drag = Math.pow(0.24, dt);
      const fade = progress < 0.14 ? progress / 0.14 : Math.pow(1 - (progress - 0.14) / 0.86, 1.35);

      for (const p of b.particles) {
        p.px = p.x;
        p.py = p.y;
        p.vx *= drag;
        p.vy = p.vy * drag + 22 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const twinkle = progress > 0.4 ? 0.55 + 0.45 * Math.sin(now * 0.016 + p.twinkle) : 1;
        const alpha = Math.max(0, Math.min(1, fade * twinkle * 0.92));
        if (alpha <= 0.01) continue;

        const [r, g, bl] = p.color;
        ctx.beginPath();
        ctx.moveTo(p.px - p.vx * 0.055, p.py - p.vy * 0.055);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, ${alpha * 0.85})`;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 251, 235, ${alpha})`;
        ctx.fill();
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    canvas.remove();
  };
}

/** Full-viewport firecracker bursts used by the Jan-1 verification popup. */
function launchVerifyFireworks(canvas, durationMs) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return () => {};

  let width = 1;
  let height = 1;
  let dpr = 1;
  let rafId = 0;
  const bursts = [];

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

  const spawnBurst = () => {
    const cx = width * (0.08 + Math.random() * 0.84);
    const cy = height * (0.08 + Math.random() * 0.6);
    const count = 70 + Math.floor(Math.random() * 40);
    const maxSpeed = 140 + Math.random() * 120;
    const primary = BLAST_COLORS[Math.floor(Math.random() * BLAST_COLORS.length)];
    const secondary = [254, 240, 138];
    const particles = [];
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.13;
      const speed = maxSpeed * (0.4 + Math.random() * 0.7);
      particles.push({
        x: cx,
        y: cy,
        px: cx,
        py: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 1.5 + Math.random() * 1.6,
        color: i % 3 === 0 ? secondary : primary,
      });
    }
    bursts.push({ cx, cy, age: 0, life: 1.7 + Math.random() * 0.7, particles });
  };

  // Big opening salvo across the whole screen
  for (let i = 0; i < 7; i += 1) spawnBurst();

  let last = performance.now();
  const started = last;
  let nextAt = 0.12;

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    const elapsed = now - started;

    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';

    nextAt -= dt;
    if (nextAt <= 0 && elapsed < durationMs - 500 && bursts.length < 24) {
      spawnBurst();
      spawnBurst();
      nextAt = 0.12 + Math.random() * 0.16;
    }

    for (let i = bursts.length - 1; i >= 0; i -= 1) {
      const b = bursts[i];
      b.age += dt;
      const progress = b.age / b.life;
      if (progress >= 1) {
        bursts.splice(i, 1);
        continue;
      }

      const drag = Math.pow(0.22, dt);
      const fade = progress < 0.12 ? progress / 0.12 : Math.pow(1 - (progress - 0.12) / 0.88, 1.3);

      for (const p of b.particles) {
        p.px = p.x;
        p.py = p.y;
        p.vx *= drag;
        p.vy = p.vy * drag + 32 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const alpha = Math.max(0, Math.min(1, fade * 0.95));
        if (alpha <= 0.01) continue;
        const [r, g, bl] = p.color;

        ctx.beginPath();
        ctx.moveTo(p.px - p.vx * 0.05, p.py - p.vy * 0.05);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, ${alpha * 0.85})`;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 251, 235, ${alpha})`;
        ctx.fill();
      }
    }

    ctx.globalCompositeOperation = 'source-over';

    if (elapsed < durationMs) {
      rafId = requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, width, height);
    }
  };
  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
  };
}

const VERIFY_POPUP_MS = 3600;

/** Jan-1 only: firecracker bursts + a creative success popup. Runs for ~3.6s
 *  then cleans itself up. Used for both "sent for verification" (employee)
 *  and "task verified" (admin/verifier). */
function showNewYearCelebrationPopup({ title, sub }) {
  // Only on New Year's Day (Jan 1)
  if (!isNewYearDay()) return;
  if (document.getElementById('ny-verify-popup')) return;

  const now = new Date();
  const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();

  const overlay = document.createElement('div');
  overlay.id = 'ny-verify-popup';
  overlay.className = 'ny-verify-popup';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  const canvas = document.createElement('canvas');
  canvas.className = 'ny-verify-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  const card = document.createElement('div');
  card.className = 'ny-verify-card';
  card.innerHTML = `
    <span class="ny-verify-spark ny-verify-spark--one" aria-hidden="true">✦</span>
    <span class="ny-verify-spark ny-verify-spark--two" aria-hidden="true">✦</span>
    <span class="ny-verify-spark ny-verify-spark--three" aria-hidden="true">★</span>
    <div class="ny-verify-badge" aria-hidden="true">✓</div>
    <p class="ny-verify-title">${title}</p>
    <p class="ny-verify-sub">${sub}</p>
    <p class="ny-verify-wish">🎆 Happy New Year ${year}! 🎆</p>
    <p class="ny-verify-note">Wishing you a sparkling year ahead ✨</p>
  `;

  overlay.appendChild(canvas);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const stopFireworks = launchVerifyFireworks(canvas, VERIFY_POPUP_MS);

  window.setTimeout(() => {
    overlay.classList.add('is-out');
    window.setTimeout(() => {
      stopFireworks();
      overlay.remove();
    }, 420);
  }, VERIFY_POPUP_MS);
}

/** Employee sends a task for verification. */
function showNewYearVerifyPopup() {
  showNewYearCelebrationPopup({
    title: 'Sent for Verification!',
    sub: 'Verification sent successfully 🎉',
  });
}

/** Admin/verifier approves (verifies) a task. */
function showNewYearVerifiedPopup() {
  showNewYearCelebrationPopup({
    title: 'Task Verified!',
    sub: 'Verified successfully 🎉',
  });
}

const SPARK_COLORS = [
  [255, 251, 235], // white-hot
  [253, 224, 71],  // bright yellow
  [250, 204, 21],  // gold
  [249, 115, 22],  // fiery orange
];

function buildCountdownHtml(data) {
  const units = [
    ['DAYS', 'days', data.days],
    ['HOURS', 'hours', data.hours],
    ['MINUTES', 'minutes', data.minutes],
    ['SECONDS', 'seconds', data.seconds],
  ];
  return `
    <canvas class="ny-fuse-canvas" aria-hidden="true"></canvas>
    <div class="ny-fuse-track ny-fuse-track--left">
      <div class="ny-fuse-fill"></div>
    </div>
    <div class="ny-flip-group">
      ${units.map(([label, key, val]) => `
        <div class="ny-flip-unit">
          <span class="ny-flip-label">${label}</span>
          <div class="ny-flip-card"><span class="ny-flip-digits" data-ny-unit="${key}">${val}</span></div>
        </div>
      `).join('')}
    </div>
    <div class="ny-fuse-track ny-fuse-track--right">
      <div class="ny-fuse-fill"></div>
    </div>
  `;
}

function startFuseSparks(wrap) {
  const canvas = wrap.querySelector('.ny-fuse-canvas');
  const leftFill = wrap.querySelector('.ny-fuse-track--left .ny-fuse-fill');
  const rightFill = wrap.querySelector('.ny-fuse-track--right .ny-fuse-fill');
  if (!canvas || !leftFill || !rightFill) return () => {};

  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const particles = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();
  let crackleTimer = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  ro?.observe(wrap);

  if (reducedMotion) return () => ro?.disconnect();

  const emitFromTip = (x, y, count, speedBoost = 1) => {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (18 + Math.random() * 44) * speedBoost;
      const color = SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)];
      particles.push({
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 6,
        age: 0,
        life: 0.28 + Math.random() * 0.42,
        size: 0.85 + Math.random() * 1.15,
        color,
      });
    }
  };

  const getTips = () => {
    const cRect = canvas.getBoundingClientRect();
    const lRect = leftFill.getBoundingClientRect();
    const rRect = rightFill.getBoundingClientRect();
    return [
      { x: lRect.right - cRect.left, y: lRect.top + lRect.height / 2 - cRect.top },
      { x: rRect.left - cRect.left, y: rRect.top + rRect.height / 2 - cRect.top },
    ];
  };

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (width > 1 && height > 1) {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      const tips = getTips();
      crackleTimer += dt;

      // Continuous sizzling sparks + periodic crackling micro-bursts
      if (particles.length < 90) {
        tips.forEach((tip) => {
          if (tip.x > 0 && tip.x < width) {
            emitFromTip(tip.x, tip.y, 1, 0.7);
          }
        });
      }
      if (crackleTimer >= 0.52 && particles.length < 110) {
        crackleTimer = 0;
        tips.forEach((tip) => {
          if (tip.x > 0 && tip.x < width) {
            emitFromTip(tip.x, tip.y, 6, 1.2);
          }
        });
      }

      // Draw soft glowing core at each fuse tip
      tips.forEach((tip) => {
        if (tip.x <= 0 || tip.x >= width) return;
        const grad = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 7);
        grad.addColorStop(0, 'rgba(254, 249, 195, 0.48)');
        grad.addColorStop(0.5, 'rgba(250, 204, 21, 0.28)');
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 7, 0, Math.PI * 2);
        ctx.fill();
      });

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.age += dt;
        const progress = p.age / p.life;
        if (progress >= 1) {
          particles.splice(i, 1);
          continue;
        }
        p.px = p.x;
        p.py = p.y;
        p.vx *= Math.pow(0.18, dt);
        p.vy = p.vy * Math.pow(0.18, dt) + 28 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const alpha = Math.max(0, (1 - Math.pow(progress, 1.4)) * 0.55);
        const [r, g, b] = p.color;

        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.85})`;
        ctx.lineWidth = p.size * 0.9;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(254, 240, 138, ${alpha * 0.8})`;
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'source-over';
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    ro?.disconnect();
  };
}

function updateCountdownElements(cleanups, blastState, glitterState) {
  const now = new Date();
  const data = getNewYearCountdown(now);
  const newYearDay = isNewYearDay(now);
  const bars = document.querySelectorAll('.topbar, .app-navbar');

  // Glitter trail & blank-click fireworks run strictly on Jan 1 only.
  if (newYearDay && !glitterState.stop) {
    const stopGlitter = startGlitterEffects();
    glitterState.stop = stopGlitter;
    cleanups.push(() => {
      glitterState.stop?.();
      glitterState.stop = null;
    });
  } else if (!newYearDay && glitterState.stop) {
    glitterState.stop();
    glitterState.stop = null;
  }

  if (newYearDay) {
    // Enable Jan 1 styling (hides snowflakes, adds golden sparkling right/bottom borders)
    document.documentElement.classList.add('ny-jan1-day');
    // Remove countdown timer immediately once midnight hits
    document.querySelectorAll('.ny-countdown-wrap').forEach((el) => el.remove());
    const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
    bars.forEach((bar) => {
      if (!bar.querySelector('.ny-celebrate-wrap')) {
        const banner = document.createElement('div');
        banner.className = 'ny-celebrate-wrap';
        banner.setAttribute('role', 'status');
        banner.setAttribute('aria-label', `Happy New Year ${year}`);
        banner.innerHTML = `<span class="ny-celebrate-text">Happy New Year</span><span class="ny-celebrate-year">${year}</span>`;
        bar.appendChild(banner);
      }
    });
    if (!blastState.stop) {
      const stopBlasts = startNewYearBlasts();
      const stopDecor = startNewYearCardDecor();
      blastState.stop = () => {
        stopBlasts();
        stopDecor();
      };
      cleanups.push(() => {
        blastState.stop?.();
        blastState.stop = null;
        document.documentElement.classList.remove('ny-jan1-day');
        document.querySelectorAll('.ny-celebrate-wrap').forEach((el) => el.remove());
      });
    }
    return true;
  }

  document.documentElement.classList.remove('ny-jan1-day');
  if (blastState.stop) {
    blastState.stop();
    blastState.stop = null;
    document.querySelectorAll('.ny-celebrate-wrap').forEach((el) => el.remove());
  }

  if (!data) {
    document.querySelectorAll('.ny-countdown-wrap').forEach((el) => el.remove());
    return false;
  }

  bars.forEach((bar) => {
    let wrap = bar.querySelector('.ny-countdown-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'ny-countdown-wrap';
      wrap.setAttribute('aria-label', `Countdown to New Year ${data.targetYear}`);
      wrap.style.setProperty('--ny-progress', String(data.progress));
      wrap.innerHTML = buildCountdownHtml(data);
      bar.appendChild(wrap);
      const stop = startFuseSparks(wrap);
      cleanups.push(() => {
        stop();
        wrap.remove();
      });
    } else {
      wrap.style.setProperty('--ny-progress', String(data.progress));
      ['days', 'hours', 'minutes', 'seconds'].forEach((key) => {
        const el = wrap.querySelector(`[data-ny-unit="${key}"]`);
        if (el && el.textContent !== data[key]) el.textContent = data[key];
      });
    }
  });
  return true;
}

export default function NewYearCountdown() {
  useEffect(() => {
    // Expose the Jan-1 verification celebration popups for the task flow.
    window.__showNewYearVerifyPopup = showNewYearVerifyPopup;
    window.__showNewYearVerifiedPopup = showNewYearVerifiedPopup;
    const removeWindowFn = () => {
      delete window.__showNewYearVerifyPopup;
      delete window.__showNewYearVerifiedPopup;
    };

    const cleanups = [];
    const blastState = { stop: null };
    const glitterState = { stop: null };
    if (!updateCountdownElements(cleanups, blastState, glitterState)) return removeWindowFn;

    const interval = window.setInterval(() => {
      if (!updateCountdownElements(cleanups, blastState, glitterState)) {
        window.clearInterval(interval);
      }
    }, 1000);

    let raf = 0;
    const obs = new MutationObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        updateCountdownElements(cleanups, blastState, glitterState);
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.clearInterval(interval);
      obs.disconnect();
      if (raf) cancelAnimationFrame(raf);
      cleanups.forEach((fn) => fn());
      removeWindowFn();
      document.getElementById('ny-verify-popup')?.remove();
    };
  }, []);

  return null;
}

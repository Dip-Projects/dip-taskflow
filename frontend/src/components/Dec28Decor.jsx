import { useEffect } from 'react';
import './Dec28Theme.css';
import SnowFall from './SnowFall';
import nyFireworks from '../assets/ny-fireworks.jpg';
import nyVine from '../assets/ny-vine.jpg';
import { isNewYearDay } from '../lib/newYearCountdown';

const GOLD_PALETTE = [
  [254, 249, 195], // #fef9c3 warm white-gold
  [253, 224, 71],  // #fde047 bright yellow
  [250, 204, 21],  // #facc15 golden yellow
  [245, 158, 11],  // #f59e0b rich amber-gold
];

function startCanvasFireworks(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();
  let spawnTimer = 0;
  const bursts = [];

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const spawnBurst = (xRatio) => {
    const cx = (xRatio ?? (0.12 + Math.random() * 0.78)) * width;
    const cy = (0.24 + Math.random() * 0.5) * height;
    const count = 40 + Math.floor(Math.random() * 20);
    const maxRadius = Math.min(height * 0.78, 44) + Math.random() * 16;
    const particles = [];

    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16;
      const speedScale = 0.45 + Math.random() * 0.65;
      const speed = maxRadius * speedScale * 0.85;
      const color = GOLD_PALETTE[Math.floor(Math.random() * GOLD_PALETTE.length)];
      particles.push({
        x: cx,
        y: cy,
        px: cx,
        py: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 0.9 + Math.random() * 1.25,
        color,
        twinkleOffset: Math.random() * Math.PI * 2,
      });
    }

    bursts.push({
      cx,
      cy,
      age: 0,
      life: 3.4 + Math.random() * 1.4,
      particles,
    });
  };

  resize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);

  // Seed 3 initial bursts so it feels alive immediately
  spawnBurst(0.2);
  spawnBurst(0.5);
  spawnBurst(0.8);

  if (reducedMotion) {
    // Draw a single gentle frame
    for (const b of bursts) {
      b.age = 0.9;
      for (const p of b.particles) {
        p.x = b.cx + p.vx * 0.75;
        p.y = b.cy + p.vy * 0.75;
        ctx.beginPath();
        ctx.moveTo(b.cx, b.cy);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(${p.color[0]}, ${p.color[1]}, ${p.color[2]}, 0.55)`;
        ctx.lineWidth = p.size;
        ctx.stroke();
      }
    }
    return () => ro?.disconnect();
  }

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';

    spawnTimer += dt;
    if (spawnTimer >= 1.15 && bursts.length < 7) {
      spawnTimer = 0;
      spawnBurst();
    }

    for (let i = bursts.length - 1; i >= 0; i -= 1) {
      const b = bursts[i];
      b.age += dt;
      const progress = b.age / b.life;
      if (progress >= 1) {
        bursts.splice(i, 1);
        continue;
      }

      // Soft flash at the burst center during the first 0.5s
      if (b.age < 0.55) {
        const flashAlpha = (1 - b.age / 0.55) * 0.28;
        const grad = ctx.createRadialGradient(b.cx, b.cy, 0, b.cx, b.cy, 18);
        grad.addColorStop(0, `rgba(254, 249, 195, ${flashAlpha})`);
        grad.addColorStop(0.5, `rgba(250, 204, 21, ${flashAlpha * 0.45})`);
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, 18, 0, Math.PI * 2);
        ctx.fill();
      }

      const drag = Math.pow(0.28, dt);
      const fade = progress < 0.2
        ? progress / 0.2
        : Math.pow(1 - (progress - 0.2) / 0.8, 1.35);

      for (const p of b.particles) {
        p.px = p.x;
        p.py = p.y;
        p.vx *= drag;
        p.vy = p.vy * drag + 8.5 * dt; // subtle gravity droop
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const twinkle = progress > 0.45
          ? 0.6 + 0.4 * Math.sin(now * 0.012 + p.twinkleOffset)
          : 1;
        const alpha = Math.max(0, Math.min(1, fade * twinkle * 0.66));
        if (alpha <= 0.01) continue;

        const [r, g, bl] = p.color;

        // Tapered glowing trail
        ctx.beginPath();
        ctx.moveTo(p.px - p.vx * 0.045, p.py - p.vy * 0.045);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, ${alpha * 0.72})`;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Soft spark head
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.75, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(254, 240, 138, ${alpha * 0.75})`;
        ctx.fill();
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    ro?.disconnect();
  };
}

function attachFireworks(bar, cleanups) {
  if (bar.querySelector('.dec28-topbar-fireworks')) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'dec28-topbar-fireworks';
  canvas.setAttribute('aria-hidden', 'true');
  bar.appendChild(canvas);
  const stop = startCanvasFireworks(canvas);
  cleanups.push(() => {
    stop();
    canvas.remove();
  });
}

export default function Dec28Decor() {
  useEffect(() => {
    // Corner decoration images used by Dec28Theme.css
    document.documentElement.style.setProperty('--ny-fireworks-url', `url(${nyFireworks})`);
    document.documentElement.style.setProperty('--ny-vine-url', `url(${nyVine})`);

    const cleanups = [];
    const scan = () => {
      document.querySelectorAll('.dec28-theme .topbar, .dec28-theme .app-navbar').forEach((bar) => {
        attachFireworks(bar, cleanups);
      });
    };

    scan();
    let raf = 0;
    const obs = new MutationObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        scan();
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });

    return () => {
      obs.disconnect();
      if (raf) cancelAnimationFrame(raf);
      cleanups.forEach((fn) => fn());
      document.documentElement.style.removeProperty('--ny-fireworks-url');
      document.documentElement.style.removeProperty('--ny-vine-url');
    };
  }, []);

  return isNewYearDay() ? null : <SnowFall />;
}

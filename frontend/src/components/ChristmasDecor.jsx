import { useEffect } from 'react';
import './ChristmasTheme.css';
import xmasTree from '../assets/xmas-tree.png';
import xmasSnowman from '../assets/xmas-snowman.png';
import xmasCap from '../assets/xmas-cap.png';
import xmasGifts from '../assets/xmas-gifts.png';
import xmasBell from '../assets/xmas-bell.png';
import xmasSock from '../assets/xmas-sock.png';
import xmasLetter from '../assets/xmas-letter.png';
import xmasSanta from '../assets/xmas-santa.png';
import xmasCandy from '../assets/xmas-candy.png';

/** Inject a cap <img> above every table wrapper that doesn't already have one.
 *  Covers all Christmas portals. Skips FMS and related views. */
function injectCaps(capSrc) {
  document.querySelectorAll(
    '.christmas-office .table-card, .christmas-office .table-scroll, ' +
    '.christmas-mdo .table-card, .christmas-mdo .table-scroll, ' +
    '.christmas-site .table-card, .christmas-site .table-scroll, ' +
    '.christmas-hr .table-card, .christmas-hr .table-scroll, ' +
    '.christmas-client .table-card, .christmas-client .table-scroll'
  ).forEach((container) => {
    if (!container.querySelector('table')) return;
    if (container.querySelector('.xmas-cap-badge')) return;
    // Skip FMS and related views — do not alter their UI
    if (container.closest('#view-fms, #view-emp-report-2, .fms-sheet, .wvd-table-wrap')) return;

    const cap = document.createElement('img');
    cap.src = capSrc;
    cap.alt = '';
    cap.draggable = false;
    cap.className = 'xmas-cap-badge';
    cap.setAttribute('aria-hidden', 'true');
    if (window.getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }
    container.appendChild(cap);
  });
}

/** Show a 4-second Christmas verification celebration popup. */
function showXmasVerifyPopup() {
  // Only run on Christmas portals
  if (!document.querySelector('.christmas-office, .christmas-mdo, .christmas-site, .christmas-client, .christmas-hr')) return;
  // Don't stack
  if (document.getElementById('xmas-verify-popup')) return;

  // 36 burst particles: squares + stars ★ + snowflakes ❄ ❅ + ribbons
  const symbols = ['', '', '❄', '❅', '★', '✦', '✶', '☆'];
  const colors  = ['#e63946','#f9d71c','#2ecc71','#fff','#ff9f1c','#c77dff','#48cae4','#f4a261'];
  const particles = Array.from({length: 36}, (_, i) => {
    const sym   = symbols[i % symbols.length];
    const color = colors[i % colors.length];
    const isShape = sym === '';
    return `<span class="xvpc xvpc-${i + 1}" style="color:${color};${isShape ? `background:${color};` : 'background:transparent;font-size:14px;'}">${sym}</span>`;
  }).join('');

  const overlay = document.createElement('div');
  overlay.id = 'xmas-verify-popup';
  overlay.innerHTML = `
    <div class="xmas-vp-backdrop" aria-hidden="true"></div>
    <div class="xmas-vp-stage" role="dialog" aria-label="Sent for verification">
      <div class="xmas-vp-confetti" aria-hidden="true">${particles}</div>
      <div class="xmas-vp-scene">
        <img class="xmas-vp-letter" src="${xmasLetter}" alt="" draggable="false" />
        <img class="xmas-vp-sock"   src="${xmasSock}"   alt="" draggable="false" />
      </div>
      <p class="xmas-vp-label">Sent for Verification! 🎉</p>
      <p class="xmas-vp-sub">Great work! Merry Christmas ⭐</p>
    </div>
  `;
  document.body.appendChild(overlay);

  // Auto-remove after 4 s
  window.setTimeout(() => {
    overlay.classList.add('xmas-vp-out');
    window.setTimeout(() => overlay.remove(), 400);
  }, 4000);
}

/** Show a 4-second Task Verified Christmas celebration popup. */
function showXmasVerifiedPopup() {
  if (!document.querySelector('.christmas-office, .christmas-mdo, .christmas-site, .christmas-client, .christmas-hr')) return;
  if (document.getElementById('xmas-verified-popup')) return;

  const symbols = ['★','❄','❅','✦','✶','☆','🎀','★','❄','✦'];
  const colors  = ['#f9d71c','#fff','#48cae4','#ff9f1c','#2ecc71','#c77dff','#e63946','#f4a261','#fff','#f9d71c'];
  const particles = Array.from({length: 44}, (_, i) => {
    const sym   = symbols[i % symbols.length];
    const color = colors[i % colors.length];
    return `<span class="xvdp xvdp-${i+1}" style="color:${color}">${sym}</span>`;
  }).join('');

  const overlay = document.createElement('div');
  overlay.id = 'xmas-verified-popup';
  overlay.innerHTML = `
    <div class="xvd-backdrop" aria-hidden="true"></div>
    <div class="xvd-stage" role="dialog" aria-label="Task Verified">
      <div class="xvd-burst" aria-hidden="true">${particles}</div>
      <div class="xvd-rays" aria-hidden="true"></div>
      <img class="xvd-santa" src="${xmasSanta}" alt="" draggable="false" />
      <div class="xvd-card">
        <div class="xvd-check">✓</div>
        <h2 class="xvd-title">🎄 Task Verified!</h2>
        <p class="xvd-msg">Merry Christmas! Great work all around.</p>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  window.setTimeout(() => {
    overlay.classList.add('xvd-out');
    window.setTimeout(() => overlay.remove(), 450);
  }, 4200);
}

export default function ChristmasDecor() {
  useEffect(() => {
    // CSS variables for pseudo-elements
    document.documentElement.style.setProperty('--xmas-cap-url',   `url(${xmasCap})`);
    document.documentElement.style.setProperty('--xmas-gifts-url', `url(${xmasGifts})`);
    document.documentElement.style.setProperty('--xmas-tree-url',  `url(${xmasTree})`);
    document.documentElement.style.setProperty('--xmas-bell-url',  `url(${xmasBell})`);
    window.__xmasTreeUrl  = xmasTree;
    window.__xmasGiftsUrl = xmasGifts;
    window.__showXmasVerifyPopup  = showXmasVerifyPopup;
    window.__showXmasVerifiedPopup = showXmasVerifiedPopup;

    // ── Inject falling snowflakes into ALL portal navbars ──
    const addFlakesToBar = (bar) => {
      if (!bar || bar.querySelector('.christmas-topbar-flakes')) return;
      const wrap = document.createElement('div');
      wrap.className = 'christmas-topbar-flakes';
      wrap.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 12; i++) {
        const s = document.createElement('span');
        s.textContent = i % 3 === 0 ? '❅' : '❄';
        wrap.appendChild(s);
      }
      bar.appendChild(wrap);
    };
    [
      '.christmas-office .topbar',
      '.christmas-mdo .app-navbar',
      '.christmas-site .app-navbar',
      '.christmas-hr .app-navbar',
      '.christmas-client .app-navbar',
    ].forEach((sel) => addFlakesToBar(document.querySelector(sel)));

    // ── Inject candy cane after brand in ALL portals ──
    const injectCandy = () => {
      const brandSelectors = [
        { root: '.christmas-office',  brand: '.topbar-brand',       container: '.topbar' },
        { root: '.christmas-mdo',     brand: '.navbar-brand-text',  container: '.app-navbar' },
        { root: '.christmas-site',    brand: '.navbar-brand-text',  container: '.app-navbar' },
        { root: '.christmas-hr',      brand: '.navbar-brand-text',  container: '.app-navbar' },
        { root: '.christmas-client',  brand: '.navbar-brand-text',  container: '.app-navbar' },
      ];
      brandSelectors.forEach(({ root, brand, container }) => {
        const bar = document.querySelector(`${root} ${container}`);
        if (!bar || bar.querySelector('.xmas-topbar-candy')) return;
        const brandEl = bar.querySelector(brand);
        if (!brandEl) return;
        const img = document.createElement('img');
        img.src = xmasCandy;
        img.alt = '';
        img.draggable = false;
        img.className = 'xmas-topbar-candy';
        img.setAttribute('aria-hidden', 'true');
        brandEl.insertAdjacentElement('afterend', img);
      });
    };
    injectCandy();

    // ── Cap injection: poll briefly to catch tables that render after mount ──
    // No MutationObserver — avoids layout thrashing on dashboard render
    injectCaps(xmasCap);
    const capTimers = [
      window.setTimeout(() => injectCaps(xmasCap), 800),
      window.setTimeout(() => injectCaps(xmasCap), 2000),
      window.setTimeout(() => injectCaps(xmasCap), 4000),
    ];

    // Re-inject when user navigates to a new view (custom event from mountTaskflowApp)
    const onViewChange = () => window.setTimeout(() => injectCaps(xmasCap), 200);
    window.addEventListener('tf-view-changed', onViewChange);
    document.addEventListener('click', onViewChange);

    // ── Hover sparkle ──
    const selector = '.christmas-office .nav-btn, .christmas-office button, .christmas-office a, ' +
      '.christmas-mdo button, .christmas-mdo a, .christmas-site button, .christmas-site a, ' +
      '.christmas-client button, .christmas-client a, .christmas-hr button, .christmas-hr a';
    const addSparkle = (event) => {
      if (!(event.target instanceof Element)) return;
      const target = event.target.closest(selector);
      if (!target) return;
      if (event.type === 'pointerover' && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;
      const sparkle = document.createElement('span');
      sparkle.className = 'christmas-sparkle';
      sparkle.textContent = '❄';
      sparkle.style.left = `${event.clientX}px`;
      sparkle.style.top = `${event.clientY}px`;
      document.body.appendChild(sparkle);
      window.setTimeout(() => sparkle.remove(), 1350);
    };
    document.addEventListener('pointerover', addSparkle);
    document.addEventListener('pointerdown', addSparkle);

    return () => {
      capTimers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('tf-view-changed', onViewChange);
      document.removeEventListener('click', onViewChange);
      document.querySelectorAll('.xmas-cap-badge').forEach((el) => el.remove());
      document.querySelectorAll('.christmas-topbar-flakes').forEach((el) => el.remove());
      document.querySelectorAll('.xmas-topbar-candy').forEach((el) => el.remove());
      document.removeEventListener('pointerover', addSparkle);
      document.removeEventListener('pointerdown', addSparkle);
      document.querySelectorAll('.christmas-sparkle').forEach((sparkle) => sparkle.remove());
      document.documentElement.style.removeProperty('--xmas-cap-url');
      document.documentElement.style.removeProperty('--xmas-gifts-url');
      document.documentElement.style.removeProperty('--xmas-tree-url');
      document.documentElement.style.removeProperty('--xmas-bell-url');
      delete window.__xmasTreeUrl;
      delete window.__xmasGiftsUrl;
      delete window.__showXmasVerifyPopup;
      delete window.__showXmasVerifiedPopup;
      document.getElementById('xmas-verify-popup')?.remove();
      document.getElementById('xmas-verified-popup')?.remove();
    };
  }, []);

  return (
    <div className="christmas-scene" aria-hidden="true">
      <svg className="christmas-snow-ground" viewBox="0 0 1000 120" preserveAspectRatio="none">
        <defs>
          <linearGradient id="christmasSnow" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#dcecf4" />
          </linearGradient>
        </defs>
        <path d="M0 80 Q90 60 190 78 T390 75 T590 74 T790 73 T1000 76 V120 H0Z" fill="#eaf4f8" />
        <path d="M0 90 Q130 68 250 87 T500 83 T760 82 T1000 85 V120 H0Z" fill="#f7fbfd" />
        <path d="M0 100 Q160 80 330 97 T670 92 T1000 95 V120 H0Z" fill="url(#christmasSnow)" />
      </svg>
      <img className="christmas-img-tree"    src={xmasTree}    alt="" draggable="false" />
      <img className="christmas-img-snowman" src={xmasSnowman} alt="" draggable="false" />
    </div>
  );
}

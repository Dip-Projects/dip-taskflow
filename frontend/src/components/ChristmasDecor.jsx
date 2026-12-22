import { useEffect, useRef } from 'react';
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
import xmasPenguin from '../assets/xmas-penguin.png';
import xmasWoohoo from '../assets/xmas-woohoo.png';
import xmasScenePenguin from '../assets/xmas-scene-penguin.png';
import xmasUnicorn from '../assets/xmas-unicorn.png';

/** The one special user who gets a penguin in their topbar. */
const PENGUIN_USER_ID = 'c5969237-d550-48c4-8056-9ff0732cbbba';

/** Daily surprise messages — keyed by MM-DD (Dec 22 to Dec 31). */
const PENGUIN_DAILY_MESSAGES = {
  '12-22': '🐧 Stay cool like a penguin, even when deadlines start melting! 😂',
  '12-23': '🦄 Sprinkle a little magic on your work today. Make something amazing happen! ✨',
  '12-24': '🎅 Santa is getting ready! Hope your pending tasks are ready too! 😂🎁',
  '12-25': '🎄 Merry Christmas! May your day be filled with joy, laughter, gifts and a little Christmas magic! ❤️',
  '12-26': '🐧 Waddle through your problems. Don\'t let little things steal your happiness!',
  '12-27': '🦄 Believe in yourself! A little sparkle can make an ordinary day magical!',
  '12-28': '☕ Coffee, confidence and a little Christmas magic. That\'s your recipe for today!',
  '12-29': '🎁 You deserve a little treat today. Consider this message your virtual chocolate!',
  '12-30': '⭐ Another year, countless lessons and so many little victories. Keep shining!',
  '12-31': '🎆 Penguins say stay cool, Unicorns say keep sparkling! Wishing you a New Year full of happiness, success and magical moments! ❤️✨',
};

function getTodayMessageKey() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function showScenePenguinMessage() {
  if (document.getElementById('xmas-penguin-msg-popup')) return;
  const key = getTodayMessageKey();
  const text = PENGUIN_DAILY_MESSAGES[key] || '🐧 Keep waddling forward — you\'re doing amazing! ✨';

  const overlay = document.createElement('div');
  overlay.id = 'xmas-penguin-msg-popup';
  overlay.innerHTML = `
    <div class="xpm-bubble" role="dialog" aria-label="Daily penguin message">
      <div class="xpm-cloud-wrap" aria-hidden="true">
        <svg class="xpm-cloud-svg" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M48 10 C25 10 10 26 10 49 C10 84 14 112 31 130 C39 138 48 140 62 140 C57 164 62 174 68 177 L91 143 C137 140 233 140 276 122 C301 111 311 87 310 57 C309 25 292 11 267 8 C200 2 110 7 48 10Z"
            fill="#fff"
            stroke="#333"
            strokeWidth="4"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <p class="xpm-text">${text}</p>
    </div>
  `;
  document.body.appendChild(overlay);

  // Fade out after 5s
  window.setTimeout(() => {
    overlay.classList.add('xpm-out');
    window.setTimeout(() => overlay.remove(), 600);
  }, 5200);
  overlay.addEventListener('click', () => {
    overlay.classList.add('xpm-out');
    window.setTimeout(() => overlay.remove(), 600);
  });
}

function showUnicornRainbow(unicorn) {
  unicorn.querySelector('.xmas-unicorn-rainbow')?.remove();

  const effect = document.createElement('div');
  effect.className = 'xmas-unicorn-rainbow';
  effect.setAttribute('aria-hidden', 'true');
  effect.innerHTML = `
    <svg viewBox="0 0 180 130" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 118 A78 78 0 0 1 168 118" pathLength="1" stroke="#ef4444"/>
      <path d="M22 118 A68 68 0 0 1 158 118" pathLength="1" stroke="#f97316"/>
      <path d="M32 118 A58 58 0 0 1 148 118" pathLength="1" stroke="#facc15"/>
      <path d="M42 118 A48 48 0 0 1 138 118" pathLength="1" stroke="#22c55e"/>
      <path d="M52 118 A38 38 0 0 1 128 118" pathLength="1" stroke="#38bdf8"/>
      <path d="M62 118 A28 28 0 0 1 118 118" pathLength="1" stroke="#a855f7"/>
    </svg>
    <span class="xur-sparkle xur-sparkle-one">✦</span>
    <span class="xur-sparkle xur-sparkle-two">✧</span>
    <span class="xur-sparkle xur-sparkle-three">✦</span>
    <span class="xur-sparkle xur-sparkle-four">✧</span>
  `;
  unicorn.appendChild(effect);
  window.setTimeout(() => effect.remove(), 1700);
}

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
  const scenePenguinRef = useRef(null);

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

    // ── Scene penguin click — only for special user ──
    const handleScenePenguinClick = () => {
      let currentUserId = null;
      try {
        const stored = localStorage.getItem('tf_user') || localStorage.getItem('user');
        currentUserId = stored ? JSON.parse(stored)?.id : null;
      } catch { /* ignore */ }
      if (currentUserId !== PENGUIN_USER_ID) return;
      showScenePenguinMessage();
    };
    if (scenePenguinRef.current) {
      scenePenguinRef.current.addEventListener('click', handleScenePenguinClick);
    }

    // ── Mark special user so penguin+unicorn CSS shows in the scene ──
    let specialUserClass = false;
    try {
      const stored = localStorage.getItem('tf_user') || localStorage.getItem('user');
      const uid = stored ? JSON.parse(stored)?.id : null;
      if (uid === PENGUIN_USER_ID) {
        document.body.classList.add('xmas-special-user');
        specialUserClass = true;
      }
    } catch { /* ignore */ }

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

    // ── Inject penguin above the My-tasks filter panel — special user only ──
    const injectFilterPenguin = () => {
      let currentUserId = null;
      try {
        const stored = localStorage.getItem('tf_user') || localStorage.getItem('user');
        currentUserId = stored ? JSON.parse(stored)?.id : null;
      } catch { /* ignore */ }
      if (currentUserId !== PENGUIN_USER_ID) return;

      // Find #view-my regardless of whether it is hidden right now
      const viewMy = document.getElementById('view-my');
      if (!viewMy || viewMy.querySelector('.xmas-filter-penguin-wrap')) return;
      const filterPanel = viewMy.querySelector('#myTasksFilterPanel');
      if (!filterPanel) return;

      const wrap = document.createElement('div');
      wrap.className = 'xmas-filter-penguin-wrap';
      wrap.setAttribute('aria-hidden', 'true');

      const img = document.createElement('img');
      img.src = xmasPenguin;
      img.alt = '';
      img.draggable = false;
      img.className = 'xmas-filter-penguin';

      const bubble = document.createElement('img');
      bubble.src = xmasWoohoo;
      bubble.alt = 'Woohoo!!!';
      bubble.className = 'xmas-filter-penguin-bubble';

      wrap.appendChild(bubble);
      wrap.appendChild(img);
      // Insert INSIDE the filter panel, anchored to its right edge
      filterPanel.style.position = 'relative';
      filterPanel.appendChild(wrap);
    };
    injectFilterPenguin();

    // Also inject when user navigates to My tasks
    const onViewAllOpen = () => injectFilterPenguin();
    window.addEventListener('tf-view-my-open', onViewAllOpen);

    // ── Cap injection: poll briefly to catch tables that render after mount ──
    // No MutationObserver — avoids layout thrashing on dashboard render
    injectCaps(xmasCap);
    const capTimers = [
      window.setTimeout(() => injectCaps(xmasCap), 800),
      window.setTimeout(() => injectCaps(xmasCap), 2000),
      window.setTimeout(() => injectCaps(xmasCap), 4000),
    ];

    // Re-inject when user navigates to a new view (custom event from mountTaskflowApp)
    const onViewChange = () => {
      window.setTimeout(() => {
        injectCaps(xmasCap);
        injectFilterPenguin();
      }, 200);
    };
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
      sparkle.className = specialUserClass
        ? 'christmas-sparkle christmas-butterfly-sparkle'
        : 'christmas-sparkle';
      sparkle.textContent = specialUserClass ? '🦋' : '❄';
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
      window.removeEventListener('tf-view-my-open', onViewAllOpen);
      if (scenePenguinRef.current) {
        scenePenguinRef.current.removeEventListener('click', handleScenePenguinClick);
      }
      document.getElementById('xmas-penguin-msg-popup')?.remove();
      if (specialUserClass) document.body.classList.remove('xmas-special-user');
      document.querySelectorAll('.xmas-cap-badge').forEach((el) => el.remove());
      document.querySelectorAll('.christmas-topbar-flakes').forEach((el) => el.remove());
      document.querySelectorAll('.xmas-topbar-candy').forEach((el) => el.remove());
      document.querySelectorAll('.xmas-topbar-penguin').forEach((el) => el.remove());
      document.querySelectorAll('.xmas-topbar-penguin-gap').forEach((el) => el.remove());
      document.querySelectorAll('.xmas-filter-penguin-wrap').forEach((el) => el.remove());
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
    <div className="christmas-scene">
      <svg className="christmas-snow-ground" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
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
      <div
        className="christmas-img-unicorn-wrap"
        role="button"
        tabIndex={0}
        aria-label="Show a sparkling rainbow"
        onClick={(event) => showUnicornRainbow(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            showUnicornRainbow(event.currentTarget);
          }
        }}
      >
        <img className="christmas-img-unicorn" src={xmasUnicorn} alt="" draggable="false" />
      </div>
      <div className="christmas-img-scene-penguin-wrap">
        <span className="xsp-sparkle xsp-s1" aria-hidden="true">✦</span>
        <span className="xsp-sparkle xsp-s2" aria-hidden="true">★</span>
        <span className="xsp-sparkle xsp-s3" aria-hidden="true">✦</span>
        <span className="xsp-sparkle xsp-s4" aria-hidden="true">⭐</span>
        <span className="xsp-sparkle xsp-s5" aria-hidden="true">✦</span>
        <img
          ref={scenePenguinRef}
          className="christmas-img-scene-penguin"
          src={xmasScenePenguin}
          alt=""
          aria-label="Show a daily penguin message"
          draggable="false"
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.currentTarget.click();
            }
          }}
        />
      </div>
      <img className="christmas-img-snowman" src={xmasSnowman} alt="" draggable="false" />
    </div>
  );
}

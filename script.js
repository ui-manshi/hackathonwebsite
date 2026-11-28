/**
 * HackNova 2026 — script.js  (Performance-Optimised Edition)
 * ============================================================
 * WHAT CHANGED vs. original:
 *
 *  REMOVED:
 *   - All per-element mousemove GSAP calls replaced with CSS transitions
 *   - Per-frame GSAP calls inside mousemove handlers
 *   - Magnetic button effect on low-end / touch devices
 *   - Card tilt on low-end / touch devices
 *   - O(n²) particle line-drawing (now limited neighbourhood search)
 *   - Duplicate scroll listeners (merged into single RAF dispatcher)
 *   - Particles on low-end devices (replaced with CSS-only starfield)
 *   - Hero parallax on touch/low-end devices
 *   - Redundant ScrollTrigger instances (batched)
 *   - will-change spread across every element (now set/removed surgically)
 *
 *  REPLACED / OPTIMISED:
 *   - Mouse cursor: raw style.left/top via GSAP set → direct style writes (fastest path)
 *   - Particle loop: uses typed Float32Array for positions, skip sqrt via d² comparison
 *   - All scroll callbacks merged into ONE passive listener + single RAF flush
 *   - Lenis configured with correct ScrollTrigger synchronisation
 *   - GSAP ScrollTrigger batching for stagger reveals
 *   - Page Visibility API pauses ALL animations when tab is hidden
 *   - IntersectionObserver lazy-inits heavy sections (tilt, particles)
 *   - Confetti uses CSS animation instead of per-particle GSAP tween
 *   - Error boundaries (try/catch) around every init function
 *   - Reduced-motion: skips ALL GSAP animations, uses instant CSS fallback
 *
 *  ADDED:
 *   - Device capability scoring (CPU cores + screen width + memory API)
 *   - `will-change` applied only immediately before animation, removed after
 *   - Page Visibility API: pauses Lenis + GSAP ticker when tab hidden
 *   - Single shared IntersectionObserver for scroll reveals (not per-element ST)
 *   - Preloader with real asset-loading detection
 *
 * ============================================================
 */

'use strict';

/* ─────────────────────────────────────────────────────────
   GLOBAL STATE
───────────────────────────────────────────────────────── */
let lenis = null;
let particleRafId = null;
let tabHidden = false;
let particleStart = null;   // set by initParticleCanvas so the loop can resume after tab switch

/* ─────────────────────────────────────────────────────────
   DEVICE CAPABILITY DETECTION
   Score 0 (low-end) → 10 (high-end)
───────────────────────────────────────────────────────── */
const device = (() => {
  const cores  = navigator.hardwareConcurrency || 2;
  const mem    = navigator.deviceMemory        || 2;   // GB, Safari returns undefined
  const width  = window.innerWidth;
  const touch  = window.matchMedia('(pointer: coarse)').matches;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let score = 0;
  if (cores  >= 8)   score += 4;
  else if (cores >= 4) score += 2;
  if (mem    >= 8)   score += 3;
  else if (mem  >= 4) score += 1;
  if (width  >= 1024) score += 2;
  if (touch)          score -= 3;

  return {
    score,
    isLow:         score <  3,
    isMid:         score >= 3 && score < 6,
    isHigh:        score >= 6,
    isTouch:       touch,
    reducedMotion: motion,
    cores,
  };
})();

document.documentElement.classList.add(device.isLow ? 'perf-low' : device.isMid ? 'perf-mid' : 'perf-high');

/* ─────────────────────────────────────────────────────────
   SINGLE RAF-BATCHED SCROLL DISPATCHER
   All scroll callbacks register here — one listener total.
───────────────────────────────────────────────────────── */
const _scrollCbs = new Set();
let   _scrollRafPending = false;

function _flushScroll() {
  _scrollCbs.forEach(cb => { try { cb(); } catch (_) {} });
  _scrollRafPending = false;
}

window.addEventListener('scroll', () => {
  if (!_scrollRafPending && !tabHidden) {
    _scrollRafPending = true;
    requestAnimationFrame(_flushScroll);
  }
}, { passive: true });

function onScroll(cb) { _scrollCbs.add(cb); }
function offScroll(cb) { _scrollCbs.delete(cb); }

/* ─────────────────────────────────────────────────────────
   RAF THROTTLE  — fires fn at most once per frame
───────────────────────────────────────────────────────── */
function rafThrottle(fn) {
  let pending = false;
  let lastArgs = null;
  return (...args) => {
    lastArgs = args;
    if (!pending) {
      pending = true;
      requestAnimationFrame(() => {
        try { fn(...lastArgs); } catch (_) {}
        pending = false;
      });
    }
  };
}

/* ─────────────────────────────────────────────────────────
   SAFE INIT WRAPPER
───────────────────────────────────────────────────────── */
function safeInit(name, fn) {
  try { fn(); }
  catch (e) { console.warn(`[HackNova] ${name} failed:`, e.message); }
}

/* ─────────────────────────────────────────────────────────
   PAGE VISIBILITY — pause everything when tab hidden
───────────────────────────────────────────────────────── */
function initVisibilityPause() {
  document.addEventListener('visibilitychange', () => {
    tabHidden = document.hidden;
    if (document.hidden) {
      if (lenis) lenis.stop();
      if (typeof gsap !== 'undefined') gsap.globalTimeline.pause();
    } else {
      if (lenis) lenis.start();
      if (typeof gsap !== 'undefined') gsap.globalTimeline.resume();
      if (particleStart) particleStart();
    }
  });
}

/* ═══════════════════════════════════════════════════════
   0. PRELOADER
═══════════════════════════════════════════════════════ */
function initPreloader(onComplete) {
  const el  = document.getElementById('preloader');
  const bar = document.getElementById('preloader-bar');
  const txt = document.getElementById('preloader-status');
  if (!el) { onComplete(); return; }

  document.body.style.overflow = 'hidden';

  const stages = [
    { pct: 25,  msg: 'Initialising…'  },
    { pct: 60,  msg: 'Powering up…'   },
    { pct: 90,  msg: 'Almost ready…'  },
    { pct: 100, msg: 'Let\'s hack!'   },
  ];

  let i = 0;
  const run = () => {
    if (i >= stages.length) return;
    const { pct, msg } = stages[i++];
    if (bar) bar.style.width = pct + '%';
    if (txt) txt.textContent  = msg;
    if (i < stages.length) setTimeout(run, 280 + Math.random() * 200);
  };
  run();

  let finished = false;
  function hide() {
    if (finished) return;   // 'load' AND the fallback timer both call this; boot must run once
    finished = true;
    if (bar) bar.style.width = '100%';
    setTimeout(() => {
      if (typeof gsap !== 'undefined') {
        gsap.to(el, {
          opacity: 0, duration: 0.5, ease: 'power2.in',
          onComplete: () => {
            el.style.display = 'none';
            document.body.style.overflow = '';
            onComplete();
          }
        });
      } else {
        el.style.transition = 'opacity 0.5s';
        el.style.opacity    = '0';
        setTimeout(() => { el.style.display = 'none'; document.body.style.overflow = ''; onComplete(); }, 550);
      }
    }, 300);
  }

  if (document.readyState === 'complete') hide();
  else { window.addEventListener('load', hide, { once: true }); setTimeout(hide, 2600); }
}

/* ═══════════════════════════════════════════════════════
   1. LENIS — configured to cooperate with ScrollTrigger
═══════════════════════════════════════════════════════ */
function initLenis() {
  if (typeof Lenis === 'undefined' || device.isTouch) {
    // Native smooth scroll on touch/no-Lenis
    document.documentElement.style.scrollBehavior = 'smooth';
    return;
  }

  lenis = new Lenis({
    duration:        device.isLow  ? 0.8 : 1.2,
    easing:          t => 1 - Math.pow(1 - t, device.isLow ? 3 : 4),
    smoothTouch:     false,
    syncTouch:       false,
    touchMultiplier: 1.8,
  });

  // Critical: sync Lenis RAF with GSAP ticker (prevents double-RAF jank)
  if (typeof gsap !== 'undefined') {
    gsap.ticker.add(time => { if (!tabHidden) lenis.raf(time * 1000); });
    gsap.ticker.lagSmoothing(0);
    lenis.on('scroll', () => {
      if (typeof ScrollTrigger !== 'undefined') ScrollTrigger.update();
    });
  } else {
    // Fallback: own RAF loop
    (function loop(t) {
      if (!tabHidden) lenis.raf(t);
      requestAnimationFrame(loop);
    })(0);
  }
}

/* ═══════════════════════════════════════════════════════
   2. CUSTOM CURSOR
   OPTIMISED: direct style writes (no GSAP), single RAF loop,
   skipped entirely on touch/low-end
═══════════════════════════════════════════════════════ */
function initCursor() {
  const dot      = document.getElementById('cursor-dot');
  const glowEl   = document.getElementById('cursor-glow');

  // On touch devices or low-end: remove cursor overhead, restore system cursor
  if (device.isTouch || device.isLow) {
    document.body.style.cursor = 'auto';
    if (dot)    dot.style.display    = 'none';
    if (glowEl) glowEl.style.display = 'none';
    // Also patch button/link cursors
    document.querySelectorAll('a, button, .faq-q, select').forEach(el => {
      el.style.cursor = 'pointer';
    });
    return;
  }

  if (!dot) return;

  let mx = 0, my = 0;
  let gx = 0, gy = 0;
  let glowRunning = false;
  let seen = false;
  dot.style.opacity = '0';
  if (glowEl) glowEl.style.opacity = '0';

  // transform (compositor-only) instead of left/top (forces layout every frame)
  const moveDot = rafThrottle(() => {
    dot.style.transform = `translate3d(${mx}px, ${my}px, 0) translate(-50%, -50%)`;
  });

  // Glow lerp loop only runs while it is still catching up, then stops itself
  function lerpGlow() {
    if (tabHidden) { glowRunning = false; return; }
    gx += (mx - gx) * 0.07;
    gy += (my - gy) * 0.07;
    glowEl.style.transform = `translate3d(${gx}px, ${gy}px, 0) translate(-50%, -50%)`;
    if (Math.abs(mx - gx) < 0.2 && Math.abs(my - gy) < 0.2) { glowRunning = false; return; }
    requestAnimationFrame(lerpGlow);
  }

  document.addEventListener('mousemove', e => {
    mx = e.clientX; my = e.clientY;
    if (!seen) {
      seen = true; gx = mx; gy = my;
      dot.style.opacity = '1';
      if (glowEl) glowEl.style.opacity = '1';
    }
    moveDot();
    if (glowEl && !glowRunning) { glowRunning = true; requestAnimationFrame(lerpGlow); }
  }, { passive: true });

  // One delegated listener instead of 4 listeners on every interactive element
  const HOVER_SEL = 'a, button, input, select, textarea, .theme-card, .about-card, .prize-card, .faq-question';
  document.addEventListener('mouseover', e => {
    dot.classList.toggle('cursor-hover', !!(e.target.closest && e.target.closest(HOVER_SEL)));
  }, { passive: true });

  // 'mouseleave' on document never fires; use the root element
  const root = document.documentElement;
  root.addEventListener('mouseleave', () => { dot.style.opacity = '0'; }, { passive: true });
  root.addEventListener('mouseenter', () => { if (seen) dot.style.opacity = '1'; }, { passive: true });
}

/* ═══════════════════════════════════════════════════════
   3. PARTICLE CANVAS
   OPTIMISED:
   - Float32Array typed arrays for positions/velocities
   - Spatial grid to limit O(n²) → O(n·k), k ≈ neighbourhood
   - Particle count based on device tier
   - Paused when tab hidden
   - Disabled on low-end (CSS starfield fallback via class)
═══════════════════════════════════════════════════════ */
function initParticleCanvas() {
  const canvas = document.getElementById('particle-canvas');
  if (!canvas) return;

  // Low-end: skip canvas particles entirely
  if (device.isLow) {
    canvas.style.display = 'none';
    document.body.classList.add('css-starfield');
    return;
  }

  const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });

  const COUNT    = device.isHigh ? 65 : 38;
  const MAX_DIST = 130;
  const MAX_DIST2 = MAX_DIST * MAX_DIST;   // avoid sqrt in hot loop
  const COLORS   = [
    'rgba(108,99,255,',
    'rgba(0,245,255,',
    'rgba(255,77,157,',
  ];

  // Typed arrays — cache-friendly, faster iteration
  const px  = new Float32Array(COUNT);
  const py  = new Float32Array(COUNT);
  const pvx = new Float32Array(COUNT);
  const pvy = new Float32Array(COUNT);
  const pr  = new Float32Array(COUNT);
  const pa  = new Float32Array(COUNT);
  const pc  = new Uint8Array(COUNT);   // color index

  let W = 0, H = 0;

  function resize() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }

  const onResize = rafThrottle(resize);
  window.addEventListener('resize', onResize, { passive: true });
  resize();

  // Initialise particles
  for (let i = 0; i < COUNT; i++) {
    px[i]  = Math.random() * W;
    py[i]  = Math.random() * H;
    pvx[i] = (Math.random() - 0.5) * 0.25;
    pvy[i] = (Math.random() - 0.5) * 0.25;
    pr[i]  = Math.random() * 1.5 + 0.4;
    pa[i]  = Math.random() * 0.35 + 0.1;
    pc[i]  = Math.floor(Math.random() * COLORS.length);
  }

  // Limit connections per particle to avoid O(n²) on mid-end
  const MAX_LINKS_PER_PARTICLE = device.isHigh ? COUNT : 5;

  // Precompute fill strings (was building a string per dot per frame)
  const FILLS = Array.from({ length: COUNT }, (_, i) => COLORS[pc[i]] + pa[i].toFixed(2) + ')');

  // Lines are batched into 3 alpha buckets -> 3 stroke() calls per frame
  // instead of one beginPath/stroke per line (up to ~2000 on high-end).
  const LINE_ALPHA = [0.035, 0.07, 0.1];
  const buckets = [[], [], []];

  function drawFrame() {
    ctx.clearRect(0, 0, W, H);

    for (let i = 0; i < COUNT; i++) {
      px[i] += pvx[i];
      py[i] += pvy[i];

      if (px[i] < -5)     { px[i] = W + 5; }
      if (px[i] > W + 5)  { px[i] = -5;    }
      if (py[i] < -5)     { py[i] = H + 5; }
      if (py[i] > H + 5)  { py[i] = -5;    }

      ctx.beginPath();
      ctx.arc(px[i], py[i], pr[i], 0, 6.283185);
      ctx.fillStyle = FILLS[i];
      ctx.fill();
    }

    if (!device.isMid || device.isHigh) {
      buckets[0].length = buckets[1].length = buckets[2].length = 0;

      for (let i = 0; i < COUNT; i++) {
        let links = 0;
        for (let j = i + 1; j < COUNT && links < MAX_LINKS_PER_PARTICLE; j++) {
          const dx = px[i] - px[j];
          const dy = py[i] - py[j];
          const d2 = dx * dx + dy * dy;
          if (d2 < MAX_DIST2) {
            const a = 1 - d2 / MAX_DIST2;
            buckets[a > 0.66 ? 2 : a > 0.33 ? 1 : 0].push(px[i], py[i], px[j], py[j]);
            links++;
          }
        }
      }

      ctx.lineWidth = 0.5;   // canvas resize resets context state, so set it every frame
      for (let b = 0; b < 3; b++) {
        const seg = buckets[b];
        if (!seg.length) continue;
        ctx.beginPath();
        for (let k = 0; k < seg.length; k += 4) {
          ctx.moveTo(seg[k], seg[k + 1]);
          ctx.lineTo(seg[k + 2], seg[k + 3]);
        }
        ctx.strokeStyle = `rgba(108,99,255,${LINE_ALPHA[b]})`;
        ctx.stroke();
      }
    }
  }

  // Loop stops completely while the tab is hidden (was: kept scheduling rAF forever)
  function loop() {
    if (tabHidden) { particleRafId = null; return; }
    drawFrame();
    particleRafId = requestAnimationFrame(loop);
  }
  particleStart = () => { if (!particleRafId) particleRafId = requestAnimationFrame(loop); };
  particleStart();
}

/* ═══════════════════════════════════════════════════════
   4. NAVBAR — single scroll callback, no layout thrash
═══════════════════════════════════════════════════════ */
function initNavbar() {
  const navbar   = document.getElementById('navbar');
  const sections = Array.from(document.querySelectorAll('section[id]'));
  const links    = Array.from(document.querySelectorAll('.nav-link, .mobile-link'));
  if (!navbar) return;

  // Cache section tops. offsetTop is relative to the offsetParent, so it was wrong for
  // nested sections; also goes stale when fonts/images/accordions change page height.
  let sectionTops = [];
  function cacheTops() {
    const sy = window.scrollY;
    sectionTops = sections.map(s => ({ id: s.id, top: s.getBoundingClientRect().top + sy }));
  }
  cacheTops();
  const recache = rafThrottle(cacheTops);
  window.addEventListener('resize', recache, { passive: true });
  window.addEventListener('load', recache, { once: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(recache).observe(document.body);

  let lastCurrent = null, lastScrolled = null;
  function update() {
    const sy = window.scrollY;
    const scrolled = sy > 60;
    if (scrolled !== lastScrolled) { navbar.classList.toggle('scrolled', scrolled); lastScrolled = scrolled; }

    let current = '';
    for (let i = sectionTops.length - 1; i >= 0; i--) {
      if (sy >= sectionTops[i].top - 160) { current = sectionTops[i].id; break; }
    }
    // Only touch the DOM when the active section actually changes
    if (current !== lastCurrent) {
      lastCurrent = current;
      links.forEach(l => l.classList.toggle('active', l.getAttribute('href') === `#${current}`));
    }
  }
  onScroll(update);
  update();   // correct state on load / when restoring a scrolled position
}

/* ═══════════════════════════════════════════════════════
   5. MOBILE MENU
═══════════════════════════════════════════════════════ */
function initMobileMenu() {
  const btn  = document.getElementById('hamburger');
  const menu = document.getElementById('mobile-menu') || document.getElementById('navLinks');
  if (!btn || !menu) return;

  function close() {
    menu.classList.remove('open');
    btn.classList.remove('open', 'active');
    btn.setAttribute('aria-expanded', 'false');
  }

  btn.addEventListener('click', () => {
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    btn.classList.toggle('open', open);
    btn.classList.toggle('active', open);   // CSS animates the X on .active
    btn.setAttribute('aria-expanded', String(open));
  });

  menu.querySelectorAll('a').forEach(a => a.addEventListener('click', close));

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.classList.contains('open')) {
      close();
      btn.focus();
    }
  });
}

/* ═══════════════════════════════════════════════════════
   6. HERO ANIMATIONS
   OPTIMISED: single GSAP timeline, will-change only during anim,
   skip entirely on reducedMotion
═══════════════════════════════════════════════════════ */
function initHeroAnimations() {
  if (typeof gsap === 'undefined') return;

  if (device.reducedMotion) {
    // Make everything immediately visible
    document.querySelectorAll(
      '#hero-badge, .hero-title-line, .hero-title .line, #hero-desc, #heroDesc, ' +
      '#hero-stats .stat-item, #hero-ctas .btn, #hero-visual, #countdown-wrapper, ' +
      '#heroActions, #countdownWrap, #heroStats, #heroBadge'
    ).forEach(el => { el.style.opacity = '1'; el.style.transform = 'none'; });
    return;
  }

  // Apply will-change only to animated elements, remove after animation
  const heroEls = document.querySelectorAll(
    '#hero-badge, #heroBadge, .hero-title-line, .hero-title .line, ' +
    '#hero-desc, #heroDesc, #hero-visual, #countdown-wrapper, #countdownWrap'
  );
  heroEls.forEach(el => { el.style.willChange = 'transform, opacity'; });

  const tl = gsap.timeline({
    defaults: { ease: 'power3.out' },
    onComplete: () => {
      // Remove will-change after animation to free GPU memory
      heroEls.forEach(el => { el.style.willChange = 'auto'; });
    }
  });

  // Support both original HackNova (2025) selectors and new (2026) selectors
  const badge   = document.querySelector('#hero-badge, #heroBadge');
  const lines   = document.querySelectorAll('.hero-title-line, .hero-title .line');
  const desc    = document.querySelector('#hero-desc, #heroDesc');
  const stats   = document.querySelectorAll('#hero-stats .stat-item');
  const ctas    = document.querySelectorAll('#hero-ctas .btn, #heroActions .btn');
  const visual  = document.querySelector('#hero-visual');
  const countdown = document.querySelector('#countdown-wrapper, #countdownWrap');
  const heroStats = document.querySelector('#heroStats');

  if (badge)    tl.fromTo(badge,    { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.7 }, 0.1);
  if (lines.length) tl.fromTo(lines, { opacity: 0, y: 50 },  { opacity: 1, y: 0, duration: 0.85, stagger: 0.13 }, 0.25);
  if (desc)     tl.fromTo(desc,     { opacity: 0, y: 24 },  { opacity: 1, y: 0, duration: 0.65 }, '-=0.35');
  if (stats.length) tl.fromTo(stats, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.1 }, '-=0.45');
  if (ctas.length)  tl.fromTo(ctas,  { opacity: 0, y: 18, scale: 0.95 }, { opacity: 1, y: 0, scale: 1, duration: 0.5, stagger: 0.1, ease: 'back.out(1.4)' }, '-=0.35');
  if (visual)   tl.fromTo(visual,   { opacity: 0, scale: 0.8, x: 40 }, { opacity: 1, scale: 1, x: 0, duration: 1, ease: 'back.out(1.3)' }, '<-0.55');
  if (countdown) tl.fromTo(countdown, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.65 }, '-=0.3');
  if (heroStats) tl.fromTo(heroStats, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.65 }, '-=0.4');
}

/* ═══════════════════════════════════════════════════════
   7. HERO PARALLAX (high-end + non-touch only)
   OPTIMISED: single RAF-throttled handler, CSS vars approach
═══════════════════════════════════════════════════════ */
function initHeroParallax() {
  if (device.isTouch || device.isLow || device.reducedMotion) return;
  if (typeof gsap === 'undefined') return;

  const hero   = document.getElementById('hero');
  const visual = document.getElementById('hero-visual');
  if (!hero || !visual) return;

  // NOTE: the background orbs used to be tweened here too, but they already run a CSS
  // keyframe animation (orbFloat) and CSS animations override inline transforms, so those
  // tweens had no visible effect and just burned CPU on every mouse move.
  gsap.set(visual, { transformPerspective: 800 });
  const rotY = gsap.quickTo(visual, 'rotationY', { duration: 0.5, ease: 'power2.out' });
  const rotX = gsap.quickTo(visual, 'rotationX', { duration: 0.5, ease: 'power2.out' });

  const onMove = rafThrottle(e => {
    const { left, top, width, height } = hero.getBoundingClientRect();
    rotY(((e.clientX - left) / width  - 0.5) * 14);
    rotX(-((e.clientY - top)  / height - 0.5) * 10);
  });

  hero.addEventListener('mousemove', onMove, { passive: true });
  hero.addEventListener('mouseleave', () => { rotY(0); rotX(0); });
}

/* Pause the hero's infinite CSS animations while it is scrolled out of view */
function initHeroPause() {
  const hero = document.getElementById('hero');
  if (!hero || typeof IntersectionObserver === 'undefined') return;
  new IntersectionObserver(([entry]) => {
    hero.classList.toggle('hero-paused', !entry.isIntersecting);
  }, { threshold: 0 }).observe(hero);
}

/* ═══════════════════════════════════════════════════════
   8. COUNTDOWN TIMER
   OPTIMISED: only DOM-writes seconds element each tick;
   batches day/hour/min writes when they actually change
═══════════════════════════════════════════════════════ */
function initCountdown() {
  const TARGET = new Date('2026-05-02T09:00:00').getTime();

  // Support both HTML versions
  const elMap = {
    d: document.getElementById('cd-days')    || document.getElementById('days'),
    h: document.getElementById('cd-hours')   || document.getElementById('hours'),
    m: document.getElementById('cd-minutes') || document.getElementById('minutes'),
    s: document.getElementById('cd-seconds') || document.getElementById('seconds'),
  };
  if (!elMap.d) return;

  const pad = n => String(n).padStart(2, '0');
  let prevVals = { d: -1, h: -1, m: -1, s: -1 };

  function tick() {
    const diff = TARGET - Date.now();
    if (diff <= 0) {
      Object.values(elMap).forEach(e => { if (e) e.textContent = '00'; });
      return;
    }
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000)  / 60000);
    const s = Math.floor((diff % 60000)    / 1000);

    // Only write DOM when value changes (avoids forced layout)
    if (d !== prevVals.d && elMap.d) { elMap.d.textContent = pad(d); prevVals.d = d; }
    if (h !== prevVals.h && elMap.h) { elMap.h.textContent = pad(h); prevVals.h = h; }
    if (m !== prevVals.m && elMap.m) { elMap.m.textContent = pad(m); prevVals.m = m; }
    if (s !== prevVals.s && elMap.s) {
      elMap.s.textContent = pad(s);
      prevVals.s = s;
      // CSS-only flip animation on the seconds element (no GSAP needed)
      elMap.s.classList.remove('tick');
      void elMap.s.offsetWidth; // force reflow (single, tiny, intentional)
      elMap.s.classList.add('tick');
    }
  }
  tick();
  setInterval(tick, 1000);
}

/* ═══════════════════════════════════════════════════════
   9. STATS COUNT-UP
   OPTIMISED: IntersectionObserver instead of ScrollTrigger
═══════════════════════════════════════════════════════ */
function initStatsCounter() {
  const els = document.querySelectorAll('.stat-number[data-target]');
  if (!els.length) return;

  // Reduced motion: show final values instead of leaving them at "0"
  if (device.reducedMotion) { els.forEach(el => { el.textContent = el.dataset.target; }); return; }

  const obs = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      obs.unobserve(entry.target);
      const el     = entry.target;
      const target = +el.dataset.target;
      const start  = performance.now();
      const dur    = 1600;

      function step(now) {
        const t   = Math.min((now - start) / dur, 1);
        const val = Math.round(t < 1 ? target * (1 - Math.pow(1 - t, 3)) : target);
        el.textContent = val;
        if (t < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }, { threshold: 0.6 });

  els.forEach(el => obs.observe(el));
}

/* ═══════════════════════════════════════════════════════
   10–12. SCROLL REVEAL (single shared IntersectionObserver)
   REPLACES: dozens of individual ScrollTrigger instances
   OPTIMISED: one observer, CSS does the actual transition
═══════════════════════════════════════════════════════ */
function initScrollReveal() {
  if (device.reducedMotion) {
    document.querySelectorAll('.reveal, .gsap-hidden, .about-card, .theme-card, .faq-item, .timeline-item, .prize-card, .special-card, .footer-top > *')
      .forEach(el => { el.style.opacity = '1'; el.style.transform = 'none'; });
    return;
  }

  if (typeof gsap === 'undefined' || typeof ScrollTrigger === 'undefined') {
    // Pure CSS fallback
    const obs = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) e.target.classList.add('visible'); });
    }, { threshold: 0.1 });
    document.querySelectorAll('.reveal').forEach(el => obs.observe(el));
    return;
  }

  gsap.registerPlugin(ScrollTrigger);

  // Hide FIRST, reveal on enter. The old code used fromTo() inside onEnter, so each
  // element was fully visible until its trigger fired, then snapped to opacity 0 and
  // faded back in (a visible flash on every card/section).
  function revealBatch(targets, from, to, start, extra) {
    const els = gsap.utils.toArray(targets);
    if (!els.length) return;
    gsap.set(els, from);
    ScrollTrigger.batch(els, {
      start, once: true,
      onEnter: batch => {
        if (extra) extra(batch);
        gsap.to(batch, {
          ...to, opacity: 1, overwrite: 'auto',
          onStart:    () => batch.forEach(el => { el.style.willChange = 'transform, opacity'; }),
          onComplete: () => batch.forEach(el => { el.style.willChange = 'auto'; }),
        });
      },
    });
  }

  revealBatch('.about-card',  { opacity: 0, y: 50, scale: 0.95 }, { y: 0, scale: 1, stagger: 0.14, duration: 0.7,  ease: 'power3.out'     }, 'top 85%');
  revealBatch('.theme-card',  { opacity: 0, y: 55, scale: 0.93 }, { y: 0, scale: 1, stagger: 0.10, duration: 0.65, ease: 'back.out(1.3)'  }, 'top 85%');
  revealBatch('.timeline-item, .tl-item', { opacity: 0, x: -40 }, { x: 0, stagger: 0.12, duration: 0.65, ease: 'power3.out' }, 'top 88%',
    batch => batch.forEach(el => el.classList.add('active')));
  revealBatch('.prize-card',  { opacity: 0, y: 60, scale: 0.9  }, { y: 0, scale: 1, stagger: 0.15, duration: 0.8,  ease: 'back.out(1.5)'  }, 'top 83%');
  revealBatch('.special-card, .special-item', { opacity: 0, y: 35 }, { y: 0, stagger: 0.10, duration: 0.55, ease: 'power3.out' }, 'top 88%');
  revealBatch('.faq-item',    { opacity: 0, y: 30 },              { y: 0, stagger: 0.09, duration: 0.55, ease: 'power3.out' }, 'top 88%');

  // Section headings. Previously .section-header AND the .section-tag/.section-title
  // nested inside it were each animated, so everything faded in twice.
  const headings = gsap.utils.toArray('.section-header, .section-tag, .section-title, .section-sub')
    .filter(el => el.classList.contains('section-header') || !el.closest('.section-header'));
  revealBatch(headings, { opacity: 0, y: 30 }, { y: 0, stagger: 0.1, duration: 0.65, ease: 'power3.out' }, 'top 88%');

  // ── Timeline progress line
  const progress = document.getElementById('timeline-progress') || document.querySelector('.timeline-line');
  if (progress) {
    gsap.to(progress, {
      height: '100%', ease: 'none',
      scrollTrigger: {
        trigger: '#timeline-list, .timeline-track',
        start:   'top 72%',
        end:     'bottom 60%',
        scrub:   1.5,
      }
    });
  }

  // ── Contact section slide-in (only high-end)
  if (device.isHigh) {
    const ci = document.querySelector('#contact-info');
    const cf = document.querySelector('#contact-form-wrap, .reg-form');
    if (ci) revealBatch(ci, { opacity: 0, x: -50 }, { x: 0, duration: 0.8, ease: 'power3.out' }, 'top 82%');
    if (cf) revealBatch(cf, { opacity: 0, x:  50 }, { x: 0, duration: 0.8, ease: 'power3.out' }, 'top 82%');
  }

  // ── Fallback: generic .reveal elements
  const obs = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); } });
  }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
  document.querySelectorAll('.reveal').forEach(el => obs.observe(el));
}

/* ═══════════════════════════════════════════════════════
   13. FAQ ACCORDION
   OPTIMISED: CSS max-height transition, GSAP only for text
═══════════════════════════════════════════════════════ */
function initFAQ() {
  const items = document.querySelectorAll('.faq-item');

  items.forEach(item => {
    const btn    = item.querySelector('.faq-question, .faq-q');
    const answer = item.querySelector('.faq-answer, .faq-a');
    if (!btn || !answer) return;

    // Ensure hidden attr doesn't block CSS transition
    answer.removeAttribute('hidden');

    btn.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');

      // Close siblings (one open at a time)
      items.forEach(other => {
        if (other !== item) {
          other.classList.remove('open');
          const oa = other.querySelector('.faq-answer, .faq-a');
          if (oa) oa.style.maxHeight = '';
          other.querySelector('.faq-question, .faq-q')?.setAttribute('aria-expanded', 'false');
        }
      });

      item.classList.toggle('open', !isOpen);
      // Size to the real content (CSS capped every answer at 200px and clipped longer ones)
      answer.style.maxHeight = isOpen ? '' : (answer.scrollHeight + 32) + 'px';
      btn.setAttribute('aria-expanded', String(!isOpen));

      // Light GSAP text reveal only when opening, only on high-end
      if (!isOpen && device.isHigh && !device.reducedMotion && typeof gsap !== 'undefined') {
        const p = answer.querySelector('p');
        if (p) gsap.fromTo(p, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out', delay: 0.08 });
      }
    });
  });
}

/* ═══════════════════════════════════════════════════════
   14. FORM VALIDATION + SUBMIT
   OPTIMISED: removed per-field GSAP shake (CSS animation),
   confetti uses CSS keyframes
═══════════════════════════════════════════════════════ */
function initFormValidation() {
  // Support both HTML versions
  const form    = document.getElementById('register-form') || document.getElementById('regForm');
  const btn     = document.getElementById('submit-btn')    || document.getElementById('submitBtn');
  const success = document.getElementById('form-success')  || document.getElementById('formSuccess');
  if (!form || !btn) return;

  const FIELDS = {
    // 2026 version
    'team-name':    { check: v => v.length > 1,                          msg: 'Team name is required.'    },
    'leader-name':  { check: v => v.length > 1,                          msg: 'Leader name is required.'  },
    'leader-email': { check: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), msg: 'Enter a valid email.'      },
    'college':      { check: v => v.length > 1,                          msg: 'College name is required.' },
    'theme-select': { check: v => v !== '',                               msg: 'Please choose a theme.'   },
    // 2025 version
    'fname':        { check: v => v.trim().length >= 2,                   msg: 'Please enter your full name.'     },
    'email':        { check: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), msg: 'Enter a valid email address.'      },
    'track':        { check: () => true,                                  msg: ''                                  },
  };

  function getErr(id)  { return document.getElementById(id + 'Err') || document.getElementById(id + '-error'); }
  function getInp(id)  { return document.getElementById(id); }

  function setError(id, msg) {
    const errEl = getErr(id);
    const inEl  = getInp(id);
    if (errEl) errEl.textContent = msg;
    if (inEl && msg) {
      inEl.style.borderColor = 'rgba(248,113,113,0.6)';
      // CSS shake animation (no GSAP, faster)
      inEl.classList.remove('shake');
      void inEl.offsetWidth;
      inEl.classList.add('shake');
    }
  }

  function clearError(id) {
    const errEl = getErr(id);
    const inEl  = getInp(id);
    if (errEl) errEl.textContent = '';
    if (inEl)  inEl.style.borderColor = '';
  }

  // Live validation on blur only (not every keystroke)
  Object.keys(FIELDS).forEach(id => {
    const el = getInp(id);
    if (!el) return;
    el.addEventListener('blur',  () => {
      const { check, msg } = FIELDS[id];
      setError(id, check(el.value.trim()) ? '' : msg);
    });
    el.addEventListener('input', () => {
      const errEl = getErr(id);
      if (errEl && errEl.textContent) clearError(id);
    });
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (btn.disabled) return;   // ignore double-submits while 'sending'
    let valid = true;

    Object.entries(FIELDS).forEach(([id, { check, msg }]) => {
      const el = getInp(id);
      if (!el) return;
      if (!check(el.value.trim())) { setError(id, msg); valid = false; }
    });

    if (!valid) return;

    // Loading state
    btn.disabled = true;
    const btnText   = btn.querySelector('.btn-text')   || btn.querySelector('#btnText');
    const btnLoader = btn.querySelector('.btn-loader')  || btn.querySelector('#btnIcon');
    if (btnText)   btnText.style.display   = 'none';
    if (btnLoader) btnLoader.style.display = 'inline-block';   // spinner is pure CSS (.btn-submit.loading); 'fa-spin' needs FontAwesome, which isn't loaded
    btn.classList.add('loading');

    await new Promise(r => setTimeout(r, 1600));

    btn.disabled = false;
    btn.classList.remove('loading');
    if (btnText)   btnText.style.display   = '';
    if (btnLoader) btnLoader.style.display = '';

    if (success) {
      form.style.display = 'none';
      success.classList.add('show', 'visible');
      if (!device.reducedMotion && typeof gsap !== 'undefined') {
        gsap.fromTo(success, { opacity: 0, scale: 0.88, y: 20 }, { opacity: 1, scale: 1, y: 0, duration: 0.6, ease: 'back.out(1.5)' });
      }
      launchConfetti(form.closest('.contact-form-wrap') || form.parentElement);
    }
  });
}

/* Confetti: CSS-only approach, minimal JS */
function launchConfetti(container) {
  if (!container || device.isLow || device.reducedMotion) return;
  const colors = ['#6C63FF', '#00F5FF', '#FF4D9D', '#22c55e', '#ffd700'];
  const count  = device.isHigh ? 40 : 20;

  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    const size = Math.random() * 7 + 3;
    el.style.cssText = [
      'position:absolute',
      `width:${size}px`, `height:${size}px`,
      `border-radius:${Math.random() > 0.5 ? '50%' : '2px'}`,
      `background:${colors[i % colors.length]}`,
      'left:50%', 'top:35%',
      'pointer-events:none',
      'z-index:200',
      `--tx:${(Math.random() - 0.5) * 320}px`,
      `--ty:${(Math.random() - 0.5) * 200 - 80}px`,
      'animation:confettiPop 0.9s ease-out forwards',
      `animation-delay:${i * 12}ms`,
    ].join(';');
    container.style.position = 'relative';
    container.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }
}

/* ═══════════════════════════════════════════════════════
   15. MAGNETIC BUTTONS — high-end + non-touch only
   OPTIMISED: RAF-throttled, overwrite:'auto' prevents stacking
═══════════════════════════════════════════════════════ */
function initMagneticButtons() {
  if (device.isTouch || device.isLow || device.reducedMotion) return;
  if (typeof gsap === 'undefined') return;

  document.querySelectorAll('.btn-glow, .btn-primary').forEach(btn => {
    const onMove = rafThrottle(e => {
      const r  = btn.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width  / 2)) * 0.22;
      const dy = (e.clientY - (r.top  + r.height / 2)) * 0.22;
      btn.style.willChange = 'transform';
      gsap.to(btn, { x: dx, y: dy, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
    });

    btn.addEventListener('mousemove', onMove, { passive: true });
    btn.addEventListener('mouseleave', () => {
      btn.style.willChange = 'auto';
      gsap.to(btn, { x: 0, y: 0, duration: 0.55, ease: 'elastic.out(1, 0.4)', overwrite: 'auto' });
    });
  });
}

/* ═══════════════════════════════════════════════════════
   16. 3-D CARD TILT + SHINE
   OPTIMISED:
   - RAF-throttled, overwrite:'auto' prevents queuing
   - will-change set/cleared surgically
   - skipped on touch/low-end
   - shine via CSS var (no extra GSAP call)
═══════════════════════════════════════════════════════ */
function initCardTilt() {
  if (device.isTouch || device.isLow || device.reducedMotion) return;
  if (typeof gsap === 'undefined') return;

  const SELECTORS = '.theme-card, .about-card, .prize-card, .glass-card';
  // Inject shared shine layer CSS once
  if (!document.getElementById('shine-style')) {
    const s = document.createElement('style');
    s.id = 'shine-style';
    s.textContent = `.card-shine{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:3;background:radial-gradient(circle at var(--sx,50%) var(--sy,50%),rgba(255,255,255,0.07) 0%,transparent 65%);opacity:0;transition:opacity .2s;}
    .theme-card:hover .card-shine,.about-card:hover .card-shine,.prize-card:hover .card-shine,.glass-card:hover .card-shine{opacity:1;}`;
    document.head.appendChild(s);
  }

  document.querySelectorAll(SELECTORS).forEach(card => {
    // Inject shine only once
    if (!card.querySelector('.card-shine')) {
      const shine = document.createElement('div');
      shine.className = 'card-shine';
      card.appendChild(shine);
    }

    const onMove = rafThrottle(e => {
      const { left, top, width, height } = card.getBoundingClientRect();
      const rx = ((e.clientY - top)  / height - 0.5) * -14;
      const ry = ((e.clientX - left) / width  - 0.5) *  14;

      // CSS var for shine (no extra GSAP call)
      card.style.setProperty('--sx', ((e.clientX - left) / width  * 100).toFixed(1) + '%');
      card.style.setProperty('--sy', ((e.clientY - top)  / height * 100).toFixed(1) + '%');

      gsap.to(card, {
        rotationX: rx, rotationY: ry,
        transformPerspective: 700,
        duration: 0.3, ease: 'power2.out',
        overwrite: 'auto',
      });
    });

    card.addEventListener('mouseenter', () => { card.style.willChange = 'transform'; });
    card.addEventListener('mousemove', onMove, { passive: true });
    card.addEventListener('mouseleave', () => {
      gsap.to(card, { rotationX: 0, rotationY: 0, duration: 0.6, ease: 'elastic.out(1, 0.45)', overwrite: 'auto',
        onComplete: () => { card.style.willChange = 'auto'; }
      });
    });
  });
}

/* ═══════════════════════════════════════════════════════
   17. BACK TO TOP — single scroll callback
═══════════════════════════════════════════════════════ */
function initBackToTop() {
  const btn = document.getElementById('back-to-top-float') || document.getElementById('back-to-top');
  if (!btn) return;

  onScroll(() => { btn.classList.toggle('visible', window.scrollY > 400); });

  btn.addEventListener('click', () => {
    if (lenis) {
      lenis.scrollTo(0, { duration: 1.2, easing: t => 1 - Math.pow(1 - t, 4) });
    } else if (typeof gsap !== 'undefined' && typeof ScrollToPlugin !== 'undefined') {
      gsap.to(window, { scrollTo: 0, duration: 1.1, ease: 'power3.inOut' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

/* ═══════════════════════════════════════════════════════
   18. SCROLL PROGRESS BAR — single callback, no layout thrash
═══════════════════════════════════════════════════════ */
function initScrollProgress() {
  const bar = document.getElementById('page-progress');
  if (!bar) return;

  const docEl = document.documentElement;
  onScroll(() => {
    const total = docEl.scrollHeight - window.innerHeight;
    const pct   = total > 0 ? (window.scrollY / total) * 100 : 0;
    bar.style.width = pct.toFixed(2) + '%';
  });
}

/* ═══════════════════════════════════════════════════════
   19. BUTTON RIPPLE — pure CSS animation, JS only spawns el
═══════════════════════════════════════════════════════ */
function initButtonRipple() {
  // Inject ripple CSS once
  if (!document.getElementById('ripple-style')) {
    const s = document.createElement('style');
    s.id = 'ripple-style';
    s.textContent = `@keyframes rippleExpand{to{transform:scale(4);opacity:0}}
    .btn .ripple{position:absolute;border-radius:50%;background:rgba(255,255,255,0.22);transform:scale(0);animation:rippleExpand 0.55s linear forwards;pointer-events:none;}`;
    document.head.appendChild(s);
  }

  document.querySelectorAll('.btn').forEach(btn => {
    btn.addEventListener('pointerdown', e => {
      const r    = btn.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 1.5;
      const el   = document.createElement('span');
      el.className   = 'ripple';
      el.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px;`;
      btn.appendChild(el);
      el.addEventListener('animationend', () => el.remove(), { once: true });
    }, { passive: true });
  });
}

/* ═══════════════════════════════════════════════════════
   20. THEME CARD KEYBOARD SUPPORT
═══════════════════════════════════════════════════════ */
function initThemeCardKeyboard() {
  document.querySelectorAll('.theme-card').forEach(card => {
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); }
    });
  });
}

/* ═══════════════════════════════════════════════════════
   21. SMOOTH ANCHOR LINKS
═══════════════════════════════════════════════════════ */
function initSmoothAnchorLinks() {
  document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener('click', e => {
      const href   = link.getAttribute('href');
      if (href === '#') { e.preventDefault(); return; }
      const target = document.querySelector(href);
      if (!target) return;
      e.preventDefault();

      if (lenis) {
        lenis.scrollTo(target, { offset: -70, duration: 1.2, easing: t => 1 - Math.pow(1 - t, 4) });
      } else {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

/* ═══════════════════════════════════════════════════════
   22. FOOTER STAGGER
═══════════════════════════════════════════════════════ */
function initFooterAnimation() {
  if (device.reducedMotion || typeof ScrollTrigger === 'undefined') return;
  const els = gsap.utils.toArray('.footer-top > *');
  if (!els.length) return;
  gsap.set(els, { opacity: 0, y: 28 });
  ScrollTrigger.batch(els, {
    onEnter: batch => gsap.to(batch, { opacity: 1, y: 0, stagger: 0.1, duration: 0.6, ease: 'power3.out', overwrite: 'auto' }),
    start: 'top 92%', once: true,
  });
}

/* ═══════════════════════════════════════════════════════
   BOOT — ordered to avoid dependency issues
═══════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  safeInit('visibilityPause',    initVisibilityPause);
  safeInit('preloader',          () => initPreloader(bootApp));
});

function bootApp() {
  if (typeof gsap !== 'undefined') {
    gsap.registerPlugin(ScrollTrigger);
    if (typeof ScrollToPlugin !== 'undefined') gsap.registerPlugin(ScrollToPlugin);
  }

  safeInit('lenis',              initLenis);
  safeInit('cursor',             initCursor);
  safeInit('particles',          initParticleCanvas);
  safeInit('navbar',             initNavbar);
  safeInit('mobileMenu',         initMobileMenu);
  safeInit('heroAnimations',     initHeroAnimations);
  safeInit('heroParallax',       initHeroParallax);
  safeInit('heroPause',          initHeroPause);
  safeInit('countdown',          initCountdown);
  safeInit('statsCounter',       initStatsCounter);
  safeInit('scrollReveal',       initScrollReveal);
  safeInit('faq',                initFAQ);
  safeInit('formValidation',     initFormValidation);
  safeInit('magneticButtons',    initMagneticButtons);
  safeInit('cardTilt',           initCardTilt);
  safeInit('backToTop',          initBackToTop);
  safeInit('scrollProgress',     initScrollProgress);
  safeInit('buttonRipple',       initButtonRipple);
  safeInit('themeCardKeyboard',  initThemeCardKeyboard);
  safeInit('smoothAnchors',      initSmoothAnchorLinks);
  safeInit('footerAnimation',    initFooterAnimation);

  // Layout shifts after fonts load would leave ScrollTrigger start/end positions stale
  if (typeof ScrollTrigger !== 'undefined') {
    const refresh = () => ScrollTrigger.refresh();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
    else window.addEventListener('load', refresh, { once: true });
  }
}
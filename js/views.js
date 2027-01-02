/* ==================== CLOCK (Asia/Bangkok) ==================== */
function updateClock() {
  if ((typeof document !== 'undefined' && document.hidden) || !_appUnlocked) return;
  const now = new Date();
  const bkkIso = BKK_DATE_FMT.format(now);
  const [y, mo, d] = bkkIso.split('-').map(Number);
  const wdEn = BKK_WEEKDAY_FMT.format(now);
  const wdTh = BKK_WEEKDAY_TH[wdEn] || '';
  document.getElementById('live-date').textContent = `📅 ${wdTh} ${d} ${THAI_MONTHS_SHORT[mo - 1]} ${y + 543}`;
  document.getElementById('live-time').textContent = `🕒 ${BKK_TIME_FMT.format(now)} น. • สุโขทัย`;
  if (DB.metadata) renderSyncStatus();
}

/* ==================== VIEW MODE ==================== */
function applyViewMode(persist = false) {
  const wasMobile = document.body.classList.contains('mode-mobile');
  if (persist) {
    try { localStorage.setItem('sb_view_mode', viewMode); } catch (e) {}
  }
  const btn = document.getElementById('view-btn');
  const isDesk = viewMode === 'desktop' || (viewMode === 'auto' && window.innerWidth >= 768);
  const newMode = isDesk ? 'desktop' : 'mobile';
  const modeChanged = wasMobile === isDesk || (renderedMode !== null && renderedMode !== newMode);
  if (modeChanged) {
    abortActiveDrag();
    finishActiveTransition();
  }
  document.body.classList.toggle('mode-desktop', isDesk);
  document.body.classList.toggle('mode-mobile', !isDesk);
  if (btn) btn.textContent = viewMode === 'auto' ? '⚡ Auto' : (viewMode === 'desktop' ? '🖥️ Desktop' : '📱 Mobile');
  if (modeChanged && renderedMode !== null) {
    TAB_ORDER.forEach(t => dirtyTabs.add(t));
    renderedMode = newMode;
    ensureTabRendered(activeTab);
    scheduleIdleTabPrewarm();
  }
  requestAnimationFrame(() => {
    if (!swipeDragActive && !tabTransition) {
      positionTabIndicator(activeTab, { instant: true, scroll: false });
    }
  });
}

function cycleViewMode() {
  viewMode = viewMode === 'auto' ? 'desktop' : (viewMode === 'desktop' ? 'mobile' : 'auto');
  applyViewMode(true);
}

let _resizeRaf = 0;
window.addEventListener('resize', () => {
  if (viewMode !== 'auto') return;
  if (_resizeRaf) return;
  _resizeRaf = requestAnimationFrame(() => {
    _resizeRaf = 0;
    applyViewMode(false);
  });
});

function resolveDesktopShortcut(e, ctx = {}) {
  if (!e || !ctx.unlocked) return null;
  const key = String(e.key || '');
  const code = String(e.code || '');
  const hasCtrlOrMeta = Boolean(e.ctrlKey || e.metaKey);
  const hasAlt = Boolean(e.altKey);
  const hasShift = Boolean(e.shiftKey);

  // Ctrl+K / Cmd+K (works on EN & Thai layouts via e.code === 'KeyK')
  if (hasCtrlOrMeta && !hasAlt && (code === 'KeyK' || key.toLowerCase() === 'k')) {
    return { type: 'cmd_toggle' };
  }

  if (ctx.anyDialogOpen) return null;

  // Tab switching via Digit1..Digit7 BEFORE bare '/' (fixes Thai Kedmanee where Digit2 emits key === '/')
  const cm = code.match(/^Digit([1-7])$/);
  const km = !cm ? key.match(/^([1-7])$/) : null;
  const digit = cm ? Number(cm[1]) : (km ? Number(km[1]) : 0);
  if (digit >= 1 && digit <= TAB_ORDER.length && !hasShift) {
    const isAltTab = hasAlt && !hasCtrlOrMeta;
    const isCtrlTab = hasCtrlOrMeta && !hasAlt;
    const isBareTab = !hasCtrlOrMeta && !hasAlt && !ctx.isEditable;
    if (isAltTab || isCtrlTab || isBareTab) {
      return { type: 'tab', tab: TAB_ORDER[digit - 1] };
    }
  }

  // Bare '/' opens command palette
  if (key === '/' && !hasCtrlOrMeta && !hasAlt && !ctx.isEditable) {
    return { type: 'cmd_open' };
  }

  // Alt+R: Sync Now
  if (hasAlt && !hasCtrlOrMeta && !hasShift && (code === 'KeyR' || key.toLowerCase() === 'r')) {
    return { type: 'sync_now' };
  }

  return null;
}

document.addEventListener('keydown', e => {
  const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
  const isEditable = tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(e.target && e.target.isContentEditable);
  const cmdDlg = document.getElementById('cmd-dialog');
  const anyDialogOpen = Boolean(document.querySelector('dialog[open]'));
  const act = resolveDesktopShortcut(e, {
    unlocked: _appUnlocked,
    isEditable,
    anyDialogOpen,
    cmdOpen: Boolean(cmdDlg && cmdDlg.open)
  });
  if (!act) return;
  e.preventDefault();
  if (act.type === 'cmd_toggle') {
    if (cmdDlg && cmdDlg.open) closeCmdPalette();
    else openCmdPalette();
  } else if (act.type === 'cmd_open') {
    openCmdPalette();
  } else if (act.type === 'tab') {
    closeMascotPopup({ skipHistoryBack: true });
    closePagePicker({ skipHistoryBack: true });
    switchTab(act.tab);
  } else if (act.type === 'sync_now') {
    closeMascotPopup({ skipHistoryBack: true });
    closePagePicker({ skipHistoryBack: true });
    syncData(false);
  }
});

function isMobileMode() {
  return document.body.classList.contains('mode-mobile');
}

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function getMobileTabBtn(tabId) {
  return document.querySelector('#mobile-nav-tabs .tab-btn[data-tab="' + tabId + '"]');
}

function getStickyNavBottom() {
  const wrap = document.querySelector('.mobile-nav-wrap');
  if (!wrap) return 0;
  if (getComputedStyle(wrap).display === 'none') return 0;
  return wrap.getBoundingClientRect().bottom;
}

function clearTabPillPreview() {
  document.querySelectorAll('#mobile-nav-tabs .tab-btn').forEach(b => {
    b.classList.remove('pill-lit', 'pill-dim');
  });
}

function setIndicatorRect(left, top, width, height, instant) {
  const nav = document.getElementById('mobile-nav-tabs');
  const ind = document.getElementById('nav-tab-indicator');
  if (!nav || !ind) return;
  if (instant) {
    nav.classList.add('indicator-instant');
  } else {
    nav.classList.remove('indicator-instant');
  }
  ind.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
  ind.style.width = `${width.toFixed(2)}px`;
  ind.style.height = `${height.toFixed(2)}px`;
  if (instant && !swipeDragActive) {
    void ind.offsetWidth;
    nav.classList.remove('indicator-instant');
  }
}

function getTargetNavScrollLeft(nav, btn) {
  const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
  const desired = btn.offsetLeft - (nav.clientWidth - btn.offsetWidth) / 2;
  return Math.max(0, Math.min(maxScroll, desired));
}

function scrollTabChipIntoView(btn, instant) {
  const nav = document.getElementById('mobile-nav-tabs');
  if (!nav || !btn) return;
  const targetLeft = getTargetNavScrollLeft(nav, btn);
  if (Math.abs(nav.scrollLeft - targetLeft) < 1) return;
  if (typeof nav.scrollTo === 'function') {
    nav.scrollTo({ left: targetLeft, behavior: instant ? 'auto' : 'smooth' });
  } else {
    nav.scrollLeft = targetLeft;
  }
}

function positionTabIndicator(tabId, opts = {}) {
  const instant = !!opts.instant || prefersReducedMotion();
  const shouldScroll = opts.scroll !== false;
  const nav = document.getElementById('mobile-nav-tabs');
  const ind = document.getElementById('nav-tab-indicator');
  const btn = getMobileTabBtn(tabId);
  if (!nav || !ind || !btn) return;
  if (btn.offsetWidth === 0 || btn.offsetHeight === 0) return;
  nav.classList.add('has-indicator');
  setIndicatorRect(btn.offsetLeft, btn.offsetTop, btn.offsetWidth, btn.offsetHeight, instant);
  if (shouldScroll) {
    scrollTabChipIntoView(btn, instant);
  }
}

function initTabIndicator() {
  const nav = document.getElementById('mobile-nav-tabs');
  if (!nav) return;
  const realign = () => {
    if (swipeDragActive || tabTransition) return;
    positionTabIndicator(activeTab, { instant: true, scroll: false });
  };
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(realign);
    ro.observe(nav);
  } else {
    window.addEventListener('resize', realign);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(realign).catch(() => {});
  }
}

let lastThemedTab = activeTab;
function syncTabControls(tabId, animate = true) {
  const fromIdx = TAB_ORDER.indexOf(lastThemedTab);
  const toIdx = TAB_ORDER.indexOf(tabId);
  const dir = (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) ? (toIdx > fromIdx ? 1 : -1) : 0;
  lastThemedTab = tabId;
  document.querySelectorAll('[data-tab]').forEach(b => {
    const isSel = b.getAttribute('data-tab') === tabId;
    b.classList.toggle('active', isSel);
    if (b.hasAttribute('aria-selected')) {
      b.setAttribute('aria-selected', isSel ? 'true' : 'false');
      b.setAttribute('tabindex', isSel ? '0' : '-1');
    }
    if (b.classList.contains('side-btn')) {
      if (isSel) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
  });
  closeMascotPopup({ skipHistoryBack: true });
  closePagePicker({ skipHistoryBack: true });
  applyTabTheme(tabId, dir, animate && dir !== 0);
  if (tabId === 'mail' && _appUnlocked && isCaptureConfigured() && navigator.onLine && !_gmailSyncAuthMissing && (Date.now() - _lastGmailPullAt >= 15000)) {
    syncGmailReadStatus({ silent: true });
  }
}

function clearPanelInlineStyles(panel) {
  if (!panel) return;
  panel.style.position = '';
  panel.style.top = '';
  panel.style.left = '';
  panel.style.width = '';
  panel.style.transform = '';
  panel.style.opacity = '';
  panel.style.transition = '';
}

function finishActiveTransition() {
  if (!tabTransition) return;
  const t = tabTransition;
  tabTransition = null;
  clearTimeout(t.timer);
  if (t.onEnd && t.toPanel) {
    t.toPanel.removeEventListener('transitionend', t.onEnd);
  }
  const { fromPanel, toPanel, toTab, tabStage, scrolledPast, fromSlide } = t;
  // Capture target scroll position BEFORE collapsing fromPanel or clearing minHeight to prevent scroll-jump to 0
  const targetY = scrolledPast > 0 ? Math.max(0, Math.round(window.scrollY - scrolledPast)) : null;

  if (fromPanel) {
    fromPanel.classList.remove('active', 'swipe-peer');
    clearPanelInlineStyles(fromPanel);
  }
  if (toPanel) {
    toPanel.classList.remove('swipe-peer');
    toPanel.classList.add('active');
    clearPanelInlineStyles(toPanel);
  }
  if (tabStage) {
    tabStage.classList.remove('is-animating');
    tabStage.style.minHeight = '';
  }
  document.body.classList.remove('is-swiping');
  clearTabPillPreview();
  setBgCurrent(toTab || activeTab);
  if (toTab) {
    activeTab = toTab;
    syncTabControls(toTab, !fromSlide);
  }
  if (targetY !== null) {
    window.scrollTo({ top: targetY, left: 0, behavior: 'auto' });
  }
}

function startTransitionGuard({ fromPanel, toPanel, toTab, tabStage, scrolledPast, durationMs, fromSlide }) {
  const onEnd = e => {
    if (e.target === toPanel && e.propertyName === 'transform') {
      finishActiveTransition();
    }
  };
  toPanel.addEventListener('transitionend', onEnd);
  const timer = setTimeout(finishActiveTransition, durationMs + 70);
  tabTransition = { fromPanel, toPanel, toTab, tabStage, scrolledPast, onEnd, timer, fromSlide: !!fromSlide };
}

function runPanelSlideTransition({ fromPanel, toPanel, toTab, dir, stageWidth, fromHeight, toHeight, scrolledPast, durationMs }) {
  const tabStage = document.getElementById('tab-stage');
  if (tabStage) {
    tabStage.classList.add('is-animating');
    const fH = typeof fromHeight === 'number' ? fromHeight : fromPanel.offsetHeight;
    const tH = typeof toHeight === 'number' ? toHeight : toPanel.offsetHeight;
    const minH = Math.max(fH, scrolledPast + Math.min(tH, window.innerHeight));
    tabStage.style.minHeight = minH + 'px';
  }
  document.body.classList.add('is-swiping');
  fromPanel.style.transition = `transform ${durationMs}ms ${SWIPE_EASE}`;
  fromPanel.style.transform = `translate3d(${(-dir * (stageWidth + SWIPE_GAP)).toFixed(2)}px, 0, 0)`;

  toPanel.style.transition = `transform ${durationMs}ms ${SWIPE_EASE}`;
  toPanel.style.transform = 'translate3d(0, 0, 0)';

  animateBgSlide(dir, durationMs, true);

  activeTab = toTab;
  recordTabHistory(toTab);
  previewHeaderForTab(toTab);
  closeMascotPopup({ skipHistoryBack: true });
  closePagePicker({ skipHistoryBack: true });
  clearTabPillPreview();
  const nav = document.getElementById('mobile-nav-tabs');
  if (nav && nav.offsetParent !== null) {
    nav.classList.remove('indicator-instant');
    positionTabIndicator(toTab, { instant: false, scroll: true });
  }

  startTransitionGuard({ fromPanel, toPanel, toTab, tabStage, scrolledPast, durationMs, fromSlide: true });
}

function recordTabHistory(tabId, opts = {}) {
  if (opts.fromHistory) return;
  try {
    if (!window.history) return;
    if (opts.replaceHistory) {
      window.history.replaceState({ tab: tabId, overlay: null }, '', '#' + tabId);
    } else if (window.location.hash !== '#' + tabId || (window.history.state && window.history.state.overlay)) {
      window.history.pushState({ tab: tabId, overlay: null }, '', '#' + tabId);
    }
  } catch (e) {}
}

function switchTab(tabId, opts = {}) {
  if (!TAB_ORDER.includes(tabId)) return;
  finishActiveTransition();
  ensureTabRendered(tabId);

  if (tabId === activeTab) {
    positionTabIndicator(tabId, { instant: !!opts.instant, scroll: true });
    return;
  }

  const fromTab = activeTab;
  const fromPanel = document.getElementById('tab-' + fromTab);
  const toPanel = document.getElementById('tab-' + tabId);
  const fromIdx = TAB_ORDER.indexOf(fromTab);
  const toIdx = TAB_ORDER.indexOf(tabId);
  const dir = toIdx > fromIdx ? 1 : -1;

  recordTabHistory(tabId, opts);
  clearTabPillPreview();

  if (!isMobileMode() || opts.instant || prefersReducedMotion() || !fromPanel || !toPanel) {
    document.querySelectorAll('.tab-panel').forEach(p => {
      p.classList.remove('active', 'swipe-peer');
      clearPanelInlineStyles(p);
    });
    if (toPanel) toPanel.classList.add('active');
    setBgCurrent(tabId);
    activeTab = tabId;
    syncTabControls(tabId);
    positionTabIndicator(tabId, { instant: !!opts.instant || prefersReducedMotion(), scroll: true });
    return;
  }

  const tabStage = document.getElementById('tab-stage');
  const stageWidth = tabStage ? (tabStage.clientWidth || window.innerWidth) : window.innerWidth;
  const fromHeight = fromPanel.offsetHeight;
  const wrap = document.querySelector('.mobile-nav-wrap');
  const navVisible = !!(wrap && wrap.offsetParent !== null);
  const navGap = navVisible ? (parseFloat(getComputedStyle(wrap).marginBottom) || 10) : 10;
  const stageRect = tabStage ? tabStage.getBoundingClientRect() : { top: 0 };
  const scrolledPast = Math.max(0, Math.round(((navVisible ? getStickyNavBottom() : 0) + navGap) - stageRect.top));

  document.body.classList.add('is-swiping');
  if (tabStage) tabStage.classList.add('is-animating');
  fromPanel.style.transition = 'none';
  fromPanel.style.transform = 'translate3d(0, 0, 0)';

  toPanel.classList.add('swipe-peer');
  toPanel.style.position = 'absolute';
  toPanel.style.top = scrolledPast + 'px';
  toPanel.style.left = '0';
  toPanel.style.width = '100%';
  toPanel.style.transition = 'none';
  toPanel.style.transform = `translate3d(${(dir * (stageWidth + SWIPE_GAP)).toFixed(2)}px, 0, 0)`;

  const toHeight = toPanel.offsetHeight;
  primeBgSlide(fromTab, tabId, dir);
  void toPanel.offsetWidth;

  runPanelSlideTransition({ fromPanel, toPanel, toTab: tabId, dir, stageWidth, fromHeight, toHeight, scrolledPast, durationMs: 260 });
}

function shouldIgnoreSwipeStart(target, touchX) {
  if (!isMobileMode()) return true;
  if (touchX < 12 || touchX > window.innerWidth - 12) return true;
  if (target && target.closest('.nav-tabs, .mobile-nav-wrap, dialog, #mascot-popup, .page-picker-menu')) {
    return true;
  }
  const activeEl = document.activeElement;
  if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') && target === activeEl) {
    return true;
  }
  const scrollable = target && target.closest('.table-wrap, .chip-row, .heatmap-scroll, .kanban-board');
  if (scrollable && scrollable.scrollWidth > scrollable.clientWidth + 2) return true;
  return false;
}

/* Zero-reflow 60/120fps compositor-only swipe renderer */
function renderDragFrame() {
  if (!drag || drag.axis !== 'h') return;
  drag.rafId = 0;
  const tabStage = drag.stageEl;
  const activePanel = drag.activePanel;
  const nav = drag.navEl;
  const ind = drag.indEl;
  if (!activePanel || !tabStage) return;

  const dx = drag.lastX - drag.startX;
  const dir = dx < 0 ? 1 : -1;
  const targetIdx = drag.activeIdx + dir;
  const stageWidth = drag.stageWidth || window.innerWidth || 1;

  if (dx === 0 || targetIdx < 0 || targetIdx >= TAB_ORDER.length) {
    if (drag.peerPanel) {
      drag.peerPanel.classList.remove('swipe-peer');
      clearPanelInlineStyles(drag.peerPanel);
      drag.peerPanel = null;
      drag.peerTab = null;
      drag.peerHeight = 0;
      drag.peerBtnRect = null;
    }
    if (drag.navVisible) clearTabPillPreview();
    if (drag.navVisible && ind && drag.activeBtnRect) {
      ind.style.transform = `translate3d(${drag.activeBtnRect.left.toFixed(2)}px, ${drag.activeBtnRect.top.toFixed(2)}px, 0)`;
      ind.style.width = `${drag.activeBtnRect.width.toFixed(2)}px`;
      ind.style.height = `${drag.activeBtnRect.height.toFixed(2)}px`;
    }
    const rubberX = dx === 0 ? 0 : Math.sign(dx) * Math.min(48, Math.abs(dx) * 0.24);
    drag.dir = 0; drag.clampedDx = 0; drag.progress = 0; drag.rubberX = rubberX;
    if (!drag.edgeHeightSet) {
      tabStage.style.minHeight = drag.activePanelHeight + 'px';
      drag.edgeHeightSet = true;
    }
    activePanel.style.transition = 'none';
    activePanel.style.transform = `translate3d(${rubberX.toFixed(2)}px, 0, 0)`;
    resetBgEdge();
    return;
  }

  drag.rubberX = 0;
  drag.edgeHeightSet = false;
  const targetTab = TAB_ORDER[targetIdx];
  const peerPanel = document.getElementById('tab-' + targetTab);
  if (!peerPanel) return;

  if (drag.peerPanel && drag.peerPanel !== peerPanel) {
    drag.peerPanel.classList.remove('swipe-peer');
    clearPanelInlineStyles(drag.peerPanel);
  }

  const isNewPeer = drag.peerPanel !== peerPanel;
  drag.peerTab = targetTab;
  drag.peerPanel = peerPanel;
  drag.dir = dir;

  if (isNewPeer) {
    ensureTabRendered(targetTab);
    peerPanel.classList.add('swipe-peer');
    peerPanel.style.position = 'absolute';
    peerPanel.style.top = drag.scrolledPast + 'px';
    peerPanel.style.left = '0';
    peerPanel.style.width = '100%';
    peerPanel.style.transition = 'none';
    drag.peerHeight = peerPanel.offsetHeight;
    const minH = Math.max(
      drag.activePanelHeight,
      drag.scrolledPast + Math.min(drag.peerHeight, drag.vh)
    );
    tabStage.style.minHeight = minH + 'px';
    if (drag.navVisible) {
      const toBtn = getMobileTabBtn(targetTab);
      if (toBtn && toBtn.offsetWidth > 0) {
        drag.peerBtnRect = { left: toBtn.offsetLeft, top: toBtn.offsetTop, width: toBtn.offsetWidth, height: toBtn.offsetHeight };
        const desired = toBtn.offsetLeft - (drag.navClientWidth - toBtn.offsetWidth) / 2;
        drag.targetNavScroll = Math.max(0, Math.min(drag.navMaxScroll, desired));
        drag.toBtnEl = toBtn;
      } else {
        drag.peerBtnRect = null;
        drag.toBtnEl = null;
      }
    }
  }

  const clampedDx = Math.max(-stageWidth, Math.min(stageWidth, dx));
  const progress = Math.min(1, Math.abs(clampedDx) / stageWidth);
  drag.clampedDx = clampedDx;
  drag.progress = progress;

  updateBgDrag(clampedDx, stageWidth, dir, targetTab, drag.vw);

  const peerOffset = clampedDx + dir * (stageWidth + SWIPE_GAP);
  activePanel.style.transition = 'none';
  activePanel.style.transform = `translate3d(${clampedDx.toFixed(2)}px, 0, 0)`;

  peerPanel.style.transition = 'none';
  peerPanel.style.transform = `translate3d(${peerOffset.toFixed(2)}px, 0, 0)`;

  if (drag.navVisible && ind && nav && drag.activeBtnRect && drag.peerBtnRect) {
    const a = drag.activeBtnRect, b = drag.peerBtnRect;
    const p = Math.max(0, Math.min(1, progress));
    const left = a.left + (b.left - a.left) * p;
    const top = a.top + (b.top - a.top) * p;
    const width = a.width + (b.width - a.width) * p;
    const height = a.height + (b.height - a.height) * p;
    ind.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
    ind.style.width = `${width.toFixed(2)}px`;
    ind.style.height = `${height.toFixed(2)}px`;
    nav.scrollLeft = drag.startNavScroll + (drag.targetNavScroll - drag.startNavScroll) * p;
    const lit = p >= 0.5;
    if (drag.fromBtnEl && drag.toBtnEl && drag.lastLit !== lit) {
      drag.lastLit = lit;
      drag.fromBtnEl.classList.toggle('pill-dim', lit);
      drag.fromBtnEl.classList.remove('pill-lit');
      drag.toBtnEl.classList.toggle('pill-lit', lit);
      drag.toBtnEl.classList.remove('pill-dim');
    }
  }
}

function finishDragOrSnap(d, isCancel) {
  const tabStage = d.stageEl || document.getElementById('tab-stage');
  const activePanel = d.activePanel;
  const stageWidth = d.stageWidth || window.innerWidth;
  if (d.navEl) d.navEl.classList.remove('indicator-instant');

  if (!d.peerPanel) {
    setBgCurrent(activeTab);
    if (!activePanel || Math.abs(d.rubberX) < 0.5 || prefersReducedMotion()) {
      clearPanelInlineStyles(activePanel);
      if (tabStage) { tabStage.classList.remove('is-animating'); tabStage.style.minHeight = ''; }
      document.body.classList.remove('is-swiping');
      return;
    }
    const dur = 210;
    activePanel.style.transition = `transform ${dur}ms ${SWIPE_EASE}`;
    activePanel.style.transform = 'translate3d(0, 0, 0)';
    startTransitionGuard({ fromPanel: null, toPanel: activePanel, toTab: activeTab, tabStage, scrolledPast: 0, durationMs: dur, fromSlide: true });
    return;
  }

  let vx = 0;
  const now = performance.now();
  const pts = d.history.filter(p => now - p.t <= 100);
  if (pts.length >= 2) {
    const dt = pts[pts.length - 1].t - pts[0].t;
    if (dt >= 8) vx = (pts[pts.length - 1].x - pts[0].x) / dt;
  }

  const commitDist = Math.min(stageWidth * 0.24, 96);
  const shouldCommit = !isCancel && (
    Math.abs(d.clampedDx) >= commitDist ||
    (Math.abs(vx) >= 0.35 && Math.abs(d.clampedDx) >= 24 && Math.sign(vx) === Math.sign(d.clampedDx))
  );

  if (shouldCommit) {
    const dur = prefersReducedMotion() ? 0 : Math.round(Math.max(180, Math.min(265, (1 - d.progress) * 280)));
    if (dur === 0) {
      const targetY = d.scrolledPast > 0 ? Math.max(0, Math.round(window.scrollY - d.scrolledPast)) : null;
      d.peerPanel.classList.remove('swipe-peer');
      d.peerPanel.classList.add('active');
      clearPanelInlineStyles(d.peerPanel);
      activePanel.classList.remove('active');
      clearPanelInlineStyles(activePanel);
      if (tabStage) { tabStage.classList.remove('is-animating'); tabStage.style.minHeight = ''; }
      document.body.classList.remove('is-swiping');
      clearTabPillPreview();
      setBgCurrent(d.peerTab);
      activeTab = d.peerTab;
      syncTabControls(d.peerTab);
      if (typeof recordTabHistory === 'function') recordTabHistory(d.peerTab);
      if (d.navVisible) positionTabIndicator(d.peerTab, { instant: true, scroll: true });
      if (targetY !== null) window.scrollTo({ top: targetY, left: 0, behavior: 'auto' });
      return;
    }
    runPanelSlideTransition({
      fromPanel: activePanel,
      toPanel: d.peerPanel,
      toTab: d.peerTab,
      dir: d.dir,
      stageWidth,
      fromHeight: d.activePanelHeight,
      toHeight: d.peerHeight,
      scrolledPast: d.scrolledPast,
      durationMs: dur
    });
  } else {
    const dur = prefersReducedMotion() ? 0 : 210;
    if (d.navVisible) {
      clearTabPillPreview();
      positionTabIndicator(activeTab, { instant: dur === 0, scroll: true });
    }
    if (dur === 0 || Math.abs(d.clampedDx) < 0.5) {
      setBgCurrent(activeTab);
      d.peerPanel.classList.remove('swipe-peer');
      clearPanelInlineStyles(d.peerPanel);
      clearPanelInlineStyles(activePanel);
      if (tabStage) { tabStage.classList.remove('is-animating'); tabStage.style.minHeight = ''; }
      document.body.classList.remove('is-swiping');
      return;
    }
    activePanel.style.transition = `transform ${dur}ms ${SWIPE_EASE}`;
    activePanel.style.transform = 'translate3d(0, 0, 0)';
    d.peerPanel.style.transition = `transform ${dur}ms ${SWIPE_EASE}`;
    d.peerPanel.style.transform = `translate3d(${(d.dir * (stageWidth + SWIPE_GAP)).toFixed(2)}px, 0, 0)`;
    animateBgSlide(d.dir, dur, false);
    startTransitionGuard({ fromPanel: d.peerPanel, toPanel: activePanel, toTab: activeTab, tabStage, scrolledPast: 0, durationMs: dur, fromSlide: true });
  }
}

function abortActiveDrag() {
  if (!drag) return;
  if (drag.rafId) { cancelAnimationFrame(drag.rafId); drag.rafId = 0; }
  const d = drag;
  drag = null;
  swipeDragActive = false;
  if (d.axis === 'h') finishDragOrSnap(d, true);
}

function initMobileSwipe() {
  const stage = document.getElementById('tab-stage');
  if (!stage) return;

  stage.addEventListener('touchstart', e => {
    if (!isMobileMode()) return;
    if (e.touches.length !== 1) { abortActiveDrag(); return; }
    const t = e.touches[0];
    if (shouldIgnoreSwipeStart(e.target, t.clientX)) { drag = null; return; }
    drag = {
      startX: t.clientX, startY: t.clientY, lastX: t.clientX, lastY: t.clientY,
      axis: null, history: [{ x: t.clientX, t: performance.now() }], rafId: 0,
      stageEl: stage, activeIdx: -1, activePanel: null, activePanelHeight: 0,
      peerTab: null, peerPanel: null, peerHeight: 0,
      navVisible: false, navEl: null, indEl: null, fromBtnEl: null, toBtnEl: null,
      activeBtnRect: null, peerBtnRect: null, navClientWidth: 0, navMaxScroll: 0,
      targetNavScroll: 0, lastLit: null, edgeHeightSet: false,
      dir: 0, clampedDx: 0, progress: 0, stageWidth: 0, vw: 0, scrolledPast: 0, startNavScroll: 0, rubberX: 0
    };
  }, { passive: true });

  stage.addEventListener('touchmove', e => {
    if (!drag) return;
    if (e.touches.length !== 1) { abortActiveDrag(); return; }
    const t = e.touches[0];
    const dx = t.clientX - drag.startX;
    const dy = t.clientY - drag.startY;
    drag.lastX = t.clientX;
    drag.lastY = t.clientY;

    if (!drag.axis) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      if (Math.abs(dy) >= Math.abs(dx) / 1.15) { drag.axis = 'v'; drag = null; return; }
      drag.axis = 'h';
      drag.startX = t.clientX;
      swipeDragActive = true;
      finishActiveTransition();

      drag.activeIdx = TAB_ORDER.indexOf(activeTab);
      drag.activePanel = document.getElementById('tab-' + activeTab);
      drag.activePanelHeight = drag.activePanel ? drag.activePanel.offsetHeight : 0;
      drag.stageWidth = stage.clientWidth || window.innerWidth;
      drag.vw = window.innerWidth || drag.stageWidth || 1;
      const stageRect = stage.getBoundingClientRect();

      const wrap = document.querySelector('.mobile-nav-wrap');
      drag.navVisible = !!(wrap && wrap.offsetParent !== null);
      if (drag.navVisible) {
        const navGap = parseFloat(getComputedStyle(wrap).marginBottom) || 10;
        drag.scrolledPast = Math.max(0, Math.round((getStickyNavBottom() + navGap) - stageRect.top));
        const nav = document.getElementById('mobile-nav-tabs');
        const ind = document.getElementById('nav-tab-indicator');
        drag.navEl = nav;
        drag.indEl = ind;
        drag.fromBtnEl = getMobileTabBtn(activeTab);
        if (nav) {
          nav.classList.add('has-indicator', 'indicator-instant');
          drag.startNavScroll = nav.scrollLeft;
          drag.navClientWidth = nav.clientWidth;
          drag.navMaxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
        }
        if (drag.fromBtnEl && drag.fromBtnEl.offsetWidth > 0) {
          drag.activeBtnRect = {
            left: drag.fromBtnEl.offsetLeft, top: drag.fromBtnEl.offsetTop,
            width: drag.fromBtnEl.offsetWidth, height: drag.fromBtnEl.offsetHeight
          };
        }
      } else {
        drag.scrolledPast = Math.max(0, Math.round(10 - stageRect.top));
      }
      document.body.classList.add('is-swiping');
      stage.classList.add('is-animating');
    }

    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    drag.history.push({ x: t.clientX, t: now });
    while (drag.history.length > 2 && now - drag.history[0].t > 120) drag.history.shift();
    if (!drag.rafId) drag.rafId = requestAnimationFrame(renderDragFrame);
  }, { passive: false });

  const onEnd = e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    swipeDragActive = false;
    if (d.axis !== 'h') return;
    if (d.rafId) {
      cancelAnimationFrame(d.rafId);
      d.rafId = 0;
      const savedDrag = drag;
      drag = d;
      renderDragFrame();
      drag = savedDrag;
    }
    finishDragOrSnap(d, e.type === 'touchcancel');
  };

  stage.addEventListener('touchend', onEnd, { passive: true });
  stage.addEventListener('touchcancel', onEnd, { passive: true });
}

/* ==================== FILTERING, SORTING & EVENT DELEGATION ==================== */
const DEFAULT_SORTS = {
  clinic: 'date:desc',
  system: 'proj_id:asc',
  stock: 'date_reviewed:desc',
  mail: 'time:desc',
  watchlist: 'score:desc',
  note: 'captured:desc'
};

function toggleFilterDrawer(tab, forceOpen, opts = {}) {
  const drawer = document.getElementById(tab + '-filter-drawer');
  const btn = document.getElementById(tab + '-filter-btn');
  if (!drawer) return;
  const wasOpen = drawer.classList.contains('is-open');
  const open = (typeof forceOpen === 'boolean') ? forceOpen : !wasOpen;
  drawer.classList.toggle('is-open', open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (isMobileMode() && open !== wasOpen) {
    if (open) pushOverlayHistory('drawer:' + tab);
    else clearOverlayHistory('drawer:' + tab, opts);
  }
  syncFilterDrawerUi(tab);
}

function syncFilterDrawerUi(tab) {
  const btn = document.getElementById(tab + '-filter-btn');
  const drawer = document.getElementById(tab + '-filter-drawer');
  const strip = document.getElementById(tab + '-active-strip');
  const st = state[tab];
  if (!st) return;
  const q = (document.getElementById(tab + '-search')?.value || '').trim();
  const chip = st.chip || '';
  const tag = (tab === 'stock' && st.tag) ? st.tag : '';
  const dest = (tab === 'note' && st.dest) ? st.dest : '';
  const noteSrc = (tab === 'note' && st.source) ? st.source : '';
  const sortVal = st.sortKey + ':' + st.sortDir;
  const sortChanged = !!(DEFAULT_SORTS[tab] && sortVal !== DEFAULT_SORTS[tab]);
  const isActive = !!(q || chip || tag || dest || noteSrc || sortChanged);
  if (btn) btn.classList.toggle('has-active', isActive);
  if (!strip) return;
  const isOpen = !!(drawer && drawer.classList.contains('is-open'));
  if (isOpen || (!q && !chip && !tag && !dest && !noteSrc)) {
    strip.innerHTML = '';
    strip.classList.remove('has-items');
    return;
  }
  const pills = [];
  if (q) {
    pills.push(`<button type="button" class="af-chip" onclick="clearSearch('${tab}')">🔍 "${esc(q.slice(0, 18))}" ✕</button>`);
  }
  if (noteSrc) {
    pills.push(`<button type="button" class="af-chip" onclick="setNoteSource('')">${noteSrc === 'notion' ? '📓 Notion' : '📂 Drive'} ✕</button>`);
  }
  if (chip) {
    const labelMap = {
      '__HW__': 'Home Ward',
      '__PAL__': 'Palliative',
      '__OT__': 'มี OT',
      '__PINNED__': '⭐ ปักหมุด',
      '__NBLM__': '🧠 รอเข้า NotebookLM',
      '__TODAY__': '📅 วันนี้',
      '__UNREAD__': '⚡ ยังไม่จัดการ',
      '__DONE__': '✓ จัดการแล้ว',
      '__ENTRY__': '🎯 ใน Entry Zone'
    };
    const label = labelMap[chip] || chip.replace(/^[vm]:/, '');
    pills.push(`<button type="button" class="af-chip" onclick="setChip('${tab}','')">🏷️ ${esc(label)} ✕</button>`);
  }
  if (tag) {
    pills.push(`<button type="button" class="af-chip" onclick="setStockTag('')">🏷️ ${esc(tag)} ✕</button>`);
  }
  if (dest) {
    pills.push(`<button type="button" class="af-chip" onclick="setNoteDest('')">📁 ${esc(dest)} ✕</button>`);
  }
  strip.innerHTML = pills.join('');
  strip.classList.add('has-items');
}

function onFilterInput(tab) {
  const inp = document.getElementById(tab + '-search');
  const clr = document.getElementById(tab + '-clear');
  const val = inp ? inp.value : '';
  if (clr) clr.style.display = val ? 'inline-flex' : 'none';
  syncFilterDrawerUi(tab);
  clearTimeout(filterTimers[tab]);
  filterTimers[tab] = setTimeout(() => {
    if (state[tab].page) state[tab].page = 1;
    renderTabList(tab);
    triggerListRefreshAnim(tab);
  }, 120);
}

function clearSearch(tab) {
  const inp = document.getElementById(tab + '-search');
  if (inp) inp.value = '';
  const clr = document.getElementById(tab + '-clear');
  if (clr) clr.style.display = 'none';
  clearTimeout(filterTimers[tab]);
  if (state[tab].page) state[tab].page = 1;
  syncFilterDrawerUi(tab);
  renderTabList(tab);
  triggerListRefreshAnim(tab);
}

function setChip(tab, val) {
  state[tab].chip = (state[tab].chip === val) ? '' : val;
  if (state[tab].page) state[tab].page = 1;
  syncFilterDrawerUi(tab);
  renderTabChips(tab);
  renderTabList(tab);
  triggerListRefreshAnim(tab);
}

function resetFilters(tab) {
  const inp = document.getElementById(tab + '-search');
  if (inp) inp.value = '';
  const clr = document.getElementById(tab + '-clear');
  if (clr) clr.style.display = 'none';
  clearTimeout(filterTimers[tab]);
  state[tab].chip = '';
  if (tab === 'stock') {
    state.stock.tag = '';
    const sel = document.getElementById('stock-tag');
    if (sel) sel.value = '';
    if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('stock-tag');
  }
  if (tab === 'note') {
    state.note.source = '';
    state.note.collection = '';
    state.note.medCat = '';
    state.note.dest = '';
    const sel = document.getElementById('note-dest');
    if (sel) sel.value = '';
    if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('note-dest');
  }
  if (state[tab].page) state[tab].page = 1;
  if (DEFAULT_SORTS[tab]) {
    const [defKey, defDir] = DEFAULT_SORTS[tab].split(':');
    state[tab].sortKey = defKey;
    state[tab].sortDir = defDir || 'desc';
    const sortSel = document.getElementById(tab + '-sort');
    if (sortSel) sortSel.value = DEFAULT_SORTS[tab];
    if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect(tab + '-sort');
  }
  syncFilterDrawerUi(tab);
  renderTabChips(tab);
  renderTabList(tab);
  triggerListRefreshAnim(tab);
}

function onSortSelect(tab) {
  const sel = document.getElementById(tab + '-sort');
  if (!sel) return;
  const [key, dir] = sel.value.split(':');
  state[tab].sortKey = key;
  state[tab].sortDir = dir || 'asc';
  if (state[tab].page) state[tab].page = 1;
  syncFilterDrawerUi(tab);
  renderTabList(tab);
  triggerListRefreshAnim(tab);
}

function clickSortHeader(tab, key) {
  const st = state[tab];
  if (st.sortKey === key) {
    st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    st.sortKey = key;
    st.sortDir = (key === 'date' || key === 'captured' || key === 'date_reviewed' || key === 'date_screened' || key === 'score' || key === 'total' || key === 'time') ? 'desc' : 'asc';
  }
  const sel = document.getElementById(tab + '-sort');
  if (sel) {
    const optVal = st.sortKey + ':' + st.sortDir;
    if ([...sel.options].some(o => o.value === optVal)) sel.value = optVal;
    if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect(sel);
  }
  if (st.page) st.page = 1;
  syncFilterDrawerUi(tab);
  renderTabList(tab);
  triggerListRefreshAnim(tab);
}

function renderSortableThead(tab, cols) {
  const thead = document.getElementById(tab + '-thead');
  if (!thead) return;
  const st = state[tab];
  thead.innerHTML = '<tr>' + cols.map(c => {
    if (!c.key) return `<th scope="col" class="static-th">${esc(c.label)}</th>`;
    const isSorted = st.sortKey === c.key;
    const ariaSort = isSorted ? (st.sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
    const ind = isSorted ? (st.sortDir === 'asc' ? '▲' : '▼') : '⇅';
    return `<th scope="col" class="${isSorted ? 'sorted' : ''}" aria-sort="${ariaSort}"><button type="button" class="th-sort-btn" data-sort-tab="${tab}" data-sort-key="${c.key}">${esc(c.label)} <span class="sort-ind" aria-hidden="true">${ind}</span></button></th>`;
  }).join('') + '</tr>';
}

/* Empty and '-' values always sort LAST regardless of ascending/descending direction */
function sortRows(rows, key, dir, customGetter) {
  const mult = dir === 'asc' ? 1 : -1;
  const isBlank = v => v === null || v === undefined || String(v).trim() === '' || String(v).trim() === '-';
  return rows.slice().sort((a, b) => {
    const va = customGetter ? customGetter(a, key) : a[key];
    const vb = customGetter ? customGetter(b, key) : b[key];
    const aBlank = isBlank(va);
    const bBlank = isBlank(vb);
    if (aBlank && bBlank) return 0;
    if (aBlank) return 1;
    if (bBlank) return -1;
    const na = Number(String(va).replace(/,/g, ''));
    const nb = Number(String(vb).replace(/,/g, ''));
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      return (na - nb) * mult;
    }
    return TH_COLLATOR.compare(String(va), String(vb)) * mult;
  });
}

function renderChips(tab, items) {
  const el = document.getElementById(tab + '-chips');
  if (!el) return;
  el.innerHTML = items.map(c =>
    `<button type="button" class="chip ${state[tab].chip === c.val ? 'active' : ''}" aria-pressed="${state[tab].chip === c.val ? 'true' : 'false'}" data-chip-tab="${tab}" data-chip="${esc(c.val)}">${esc(c.label)}</button>`
  ).join('');
}

function updateFilterCount(tab, shown, total) {
  const el = document.getElementById(tab + '-count');
  if (!el) return;
  const nextText = shown === total ? `${total.toLocaleString()} รายการ` : `แสดง ${shown.toLocaleString()} / ${total.toLocaleString()} รายการ`;
  const changed = el.textContent && el.textContent !== nextText;
  el.textContent = nextText;
  if (changed && !prefersReducedMotion()) {
    el.classList.remove('is-bumped');
    void el.offsetWidth;
    el.classList.add('is-bumped');
    clearTimeout(el._bumpTimer);
    el._bumpTimer = setTimeout(() => el.classList.remove('is-bumped'), 280);
  }
}

function triggerListRefreshAnim(tab) {
  if (prefersReducedMotion() || swipeDragActive || tabTransition) return;
  const el = document.getElementById(isMobileMode() ? tab + '-mobile' : tab + '-tbody');
  if (!el) return;
  el.classList.remove('list-refresh-anim');
  void el.offsetWidth;
  el.classList.add('list-refresh-anim');
  clearTimeout(el._refreshAnimTimer);
  el._refreshAnimTimer = setTimeout(() => el.classList.remove('list-refresh-anim'), 320);
}

function animateKpiContainer(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  if (prefersReducedMotion() || swipeDragActive || tabTransition) return;
  const values = container.querySelectorAll('.kpi-card .value');
  values.forEach(el => {
    if (el._countRaf) {
      cancelAnimationFrame(el._countRaf);
      el._countRaf = null;
    }
    const finalStr = el.textContent || '';
    const tokens = [];
    const re = /\d[\d,]*(?:\.\d+)?/g;
    let m;
    while ((m = re.exec(finalStr)) !== null) {
      const raw = m[0];
      const target = parseFloat(raw.replace(/,/g, ''));
      const dotIdx = raw.indexOf('.');
      const decimals = dotIdx >= 0 ? (raw.length - dotIdx - 1) : 0;
      const hasComma = raw.indexOf(',') >= 0;
      if (Number.isFinite(target) && target > 0) {
        tokens.push({ index: m.index, length: raw.length, target, decimals, hasComma });
      }
    }
    if (!tokens.length) return;
    const startTime = performance.now();
    const duration = 460;
    const formatToken = (val, tk) => {
      if (tk.decimals > 0) {
        const fixed = val.toFixed(tk.decimals);
        if (!tk.hasComma) return fixed;
        const parts = fixed.split('.');
        parts[0] = Number(parts[0]).toLocaleString('en-US');
        return parts.join('.');
      }
      const rounded = Math.round(val);
      return tk.hasComma ? rounded.toLocaleString('en-US') : String(rounded);
    };
    const step = now => {
      const t = Math.min(1, (now - startTime) / duration);
      if (t >= 1) {
        el.textContent = finalStr;
        el._countRaf = null;
        return;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      let out = '';
      let pos = 0;
      for (let i = 0; i < tokens.length; i++) {
        const tk = tokens[i];
        out += finalStr.slice(pos, tk.index);
        out += formatToken(tk.target * eased, tk);
        pos = tk.index + tk.length;
      }
      out += finalStr.slice(pos);
      el.textContent = out;
      el._countRaf = requestAnimationFrame(step);
    };
    el._countRaf = requestAnimationFrame(step);
  });
}

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (!s || s === '-' || s === 'ไม่มี') return 0;
  const n = Number(s);
  if (Number.isFinite(n)) return n;
  const m = s.match(/(-?\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

function svgBars(color) {
  return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none" aria-hidden="true"><rect class="kpi-bar-rise" style="--bar-i:0" x="2" y="16" width="6" height="12" rx="2" fill="${color}" opacity=".35"/><rect class="kpi-bar-rise" style="--bar-i:1" x="12" y="10" width="6" height="18" rx="2" fill="${color}" opacity=".55"/><rect class="kpi-bar-rise" style="--bar-i:2" x="22" y="13" width="6" height="15" rx="2" fill="${color}" opacity=".7"/><rect class="kpi-bar-rise" style="--bar-i:3" x="32" y="4" width="6" height="24" rx="2" fill="${color}"/></svg>`;
}
function svgWave(color) {
  return `<svg width="52" height="28" viewBox="0 0 52 28" fill="none" aria-hidden="true"><path pathLength="100" class="kpi-line-draw" d="M2 22 C10 10, 18 24, 26 12 C34 2, 42 18, 50 6" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/></svg>`;
}
function svgSparkline(values, color) {
  if (!values || values.length < 2) return svgWave(color);
  const w = 56, h = 26, pad = 2;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1, max - min);
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" aria-hidden="true"><polyline pathLength="100" class="kpi-line-draw" points="${pts.join(' ')}" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function getGmailUrl(m) {
  const u = safeGmailUrl(m.gmail_url || m.url || m.link);
  if (u) return u;
  const tid = String(m.thread_id || m.threadId || m.id || '').trim();
  if (tid && tid !== '-') return 'https://mail.google.com/mail/u/0/#all/' + encodeURIComponent(tid);
  return 'https://mail.google.com/mail/u/0/#inbox';
}

function findMailKeyFrom(db) {
  const candidates = ['email_digest_log', 'email_digest', 'email_log', 'emails', 'mail_log', 'mail_digest', 'mail', 'mails'];
  for (const k of candidates) {
    if (Array.isArray(db[k])) return k;
  }
  for (const k of Object.keys(db)) {
    const v = db[k];
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') {
      if ('thread_id' in v[0] || 'gmail_url' in v[0] || ('sender' in v[0] && 'subject' in v[0])) return k;
    }
  }
  return null;
}

function findMailListFrom(db) {
  const k = findMailKeyFrom(db);
  if (k && Array.isArray(db[k])) return db[k];
  for (const ck of ['email_digest_log', 'email_digest', 'email_log', 'emails']) {
    const v = db[ck];
    if (v && typeof v === 'object') {
      for (const sub of ['items', 'emails', 'logs', 'list', 'data', 'rows']) {
        if (Array.isArray(v[sub])) return v[sub];
      }
    }
  }
  return [];
}

function findMailList() {
  return findMailListFrom(DB);
}

function findWeeklySchedule() {
  if (Array.isArray(DB.weekly_living_schedule) && DB.weekly_living_schedule.length) return DB.weekly_living_schedule;
  if (Array.isArray(DB.weekly_schedule) && DB.weekly_schedule.length) return DB.weekly_schedule;
  const key = Object.keys(DB).find(k => /living_schedule|weekly_schedule|w\d+_living/i.test(k) && Array.isArray(DB[k]));
  return key ? DB[key] : [];
}

function findWeekly3x3() {
  if (DB.weekly_summary_3x3 && typeof DB.weekly_summary_3x3 === 'object') return DB.weekly_summary_3x3;
  if (DB.weekly_3x3 && typeof DB.weekly_3x3 === 'object') return DB.weekly_3x3;
  const key = Object.keys(DB).find(k => /3x3/i.test(k) && DB[k] && typeof DB[k] === 'object');
  if (key) return DB[key];
  if (DB.weekly_summary && typeof DB.weekly_summary === 'object') return DB.weekly_summary;
  return null;
}

function resolveWeeklyRow(r, briefMap) {
  const b = (r && r.date && briefMap[r.date]) ? briefMap[r.date] : {};
  const amVol = num(firstVal(r.am_volume, r.am_vol, b.am_volume, b.am_vol));
  const pmVol = num(firstVal(r.pm_volume, r.pm_vol, b.pm_volume, b.pm_vol));
  const otVol = num(firstVal(r.ot_volume, r.ot_vol, b.ot_volume, b.ot_vol));
  const rawTotal = num(firstVal(r.total));
  const total = rawTotal || (amVol + pmVol + otVol);
  const amWork = firstVal(r.am_work, b.am_work) || '-';
  const pmWork = firstVal(r.pm_work, b.pm_work) || '-';
  const overtime = firstVal(r.overtime, b.overtime) || 'ไม่มี';
  const rawIssue = hasMeaningfulVal(r.issue_action) ? String(r.issue_action).trim() : '';
  const note = rawIssue || [b.issue, b.action].filter(hasMeaningfulVal).join(' • ') || '-';
  const hw = String(firstVal(r.home_ward, b.home_ward)).toUpperCase() === 'Y';
  const pal = String(firstVal(r.palliative, b.palliative)).toUpperCase() === 'Y';
  return { amVol, pmVol, otVol, total, amWork, pmWork, overtime, note, hw, pal };
}

function syncWeeklyToggleAllBtn() {
  const btn = document.getElementById('toggle-all-btn');
  if (!btn) return;
  const bodies = document.querySelectorAll('#weekly-mobile .acc-body');
  if (bodies.length) {
    expandAllWeekly = Array.prototype.every.call(bodies, b => b.classList.contains('open'));
  }
  btn.textContent = expandAllWeekly ? '⚡ ย่อกระชับ' : '📖 ขยายทั้งหมด';
  btn.setAttribute('aria-expanded', expandAllWeekly ? 'true' : 'false');
}

function toggleAccordionTrigger(trigger) {
  const id = trigger.getAttribute('data-acc-target');
  const body = document.getElementById(id);
  if (!body) return;
  const isOpen = body.classList.toggle('open');
  trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  trigger.classList.toggle('is-expanded', isOpen);
  if (trigger.closest && trigger.closest('#weekly-mobile')) {
    syncWeeklyToggleAllBtn();
  }
}

function toggleAllWeekly() {
  const btn = document.getElementById('toggle-all-btn');
  expandAllWeekly = !expandAllWeekly;
  if (isMobileMode()) {
    const bodies = document.querySelectorAll('#weekly-mobile .acc-body');
    if (bodies.length) {
      bodies.forEach(body => body.classList.toggle('open', expandAllWeekly));
      document.querySelectorAll('#weekly-mobile [data-acc-target]').forEach(el => {
        el.setAttribute('aria-expanded', expandAllWeekly ? 'true' : 'false');
        el.classList.toggle('is-expanded', expandAllWeekly);
      });
      syncWeeklyToggleAllBtn();
      return;
    }
  }
  if (btn) {
    btn.textContent = expandAllWeekly ? '⚡ ย่อกระชับ' : '📖 ขยายทั้งหมด';
    btn.setAttribute('aria-expanded', expandAllWeekly ? 'true' : 'false');
  }
  renderWeekly();
}

function renderDocLink(url, label) {
  const u = safeUrl(url);
  return u ? `<a class="btn-sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : '';
}

function renderSkeletons() {
  const kpi = document.getElementById('kpi-clinic');
  if (kpi) kpi.innerHTML = '<div class="skeleton-shimmer"></div><div class="skeleton-shimmer"></div><div class="skeleton-shimmer"></div><div class="skeleton-shimmer"></div>';
  const wm = document.getElementById('weekly-mobile');
  if (wm) wm.innerHTML = '<div class="skeleton-shimmer"></div><div class="skeleton-shimmer"></div>';
}

/* ==================== RENDER CLINIC ==================== */
let weeklyMobileView = 'chart';
let selectedWeeklyIdx = null;
let weeklyDayInitialized = false;

function syncWeeklyViewControls() {
  const chart = document.getElementById('weekly-chart');
  const mob = document.getElementById('weekly-mobile');
  const viewBtn = document.getElementById('weekly-view-btn');
  const toggleBtn = document.getElementById('toggle-all-btn');
  const desk = !isMobileMode();
  if (desk) {
    if (chart) chart.classList.remove('is-hidden');
    if (viewBtn) viewBtn.style.display = 'none';
    if (toggleBtn) toggleBtn.style.display = 'none';
    return;
  }
  const showChart = weeklyMobileView === 'chart';
  if (chart) chart.classList.toggle('is-hidden', !showChart);
  if (mob) mob.classList.toggle('is-hidden', showChart);
  if (viewBtn) {
    viewBtn.style.display = 'inline-flex';
    viewBtn.textContent = showChart ? '📋 รายการ' : '📊 กราฟ';
  }
  if (toggleBtn) {
    toggleBtn.style.display = showChart ? 'none' : 'inline-flex';
  }
}

function toggleWeeklyView() {
  weeklyMobileView = weeklyMobileView === 'chart' ? 'list' : 'chart';
  syncWeeklyViewControls();
  renderWeekly();
}

function selectWeeklyChartDay(idx) {
  if (!isMobileMode()) {
    selectedWeeklyIdx = idx;
    document.querySelectorAll('#weekly-chart .wk-bar-col').forEach(btn => {
      const active = Number(btn.getAttribute('data-wk-idx')) === idx;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const tr = document.querySelector(`#weekly-tbody tr[data-wk-row="${idx}"]`);
    if (tr) {
      if (typeof tr.scrollIntoView === 'function') {
        tr.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      }
      tr.classList.remove('jump-highlight');
      void tr.offsetWidth;
      tr.classList.add('jump-highlight');
      clearTimeout(tr._jumpClearTimer);
      tr._jumpClearTimer = setTimeout(() => tr.classList.remove('jump-highlight'), 1400);
    }
    return;
  }
  selectedWeeklyIdx = (selectedWeeklyIdx === idx) ? null : idx;
  const sched = findWeeklySchedule();
  const briefMap = {};
  (DB.brief_log || []).forEach(b => { if (b.date) briefMap[b.date] = b; });
  renderWeeklyChart(sched, briefMap, getTodayBangkokIso());
}

function shortThaiWeekday(label, isoDate) {
  const s = String(label || '');
  if (/จันทร์|\bจ\./.test(s)) return 'จ.';
  if (/อังคาร|\bอ\./.test(s)) return 'อ.';
  if (/พุธ|\bพ\./.test(s)) return 'พ.';
  if (/พฤหัส|\bพฤ\./.test(s)) return 'พฤ.';
  if (/ศุกร์|\bศ\./.test(s)) return 'ศ.';
  if (/เสาร์|\bส\./.test(s)) return 'ส.';
  if (/อาทิตย์|\bอา\./.test(s)) return 'อา.';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) {
    const dt = new Date(isoDate + 'T12:00:00+07:00');
    const en = BKK_WEEKDAY_FMT.format(dt);
    return BKK_WEEKDAY_TH[en] || '';
  }
  return s.slice(0, 2);
}

function renderWeeklyChart(sched, briefMap, todayIso) {
  const chart = document.getElementById('weekly-chart');
  if (!chart) return;
  if (!sched.length) {
    chart.innerHTML = '<div style="text-align:center;color:var(--muted);font-size:0.76rem;padding:10px 0;">ยังไม่มีข้อมูลกราฟสัปดาห์นี้</div>';
    return;
  }
  const rows = sched.map((r, idx) => ({ r, idx, x: resolveWeeklyRow(r, briefMap), isToday: r.date === todayIso }));
  const maxTotal = Math.max(1, ...rows.map(o => o.x.total));
  let sumOt = 0;
  rows.forEach(o => { sumOt += o.x.otVol; });

  if (!weeklyDayInitialized && isMobileMode()) {
    const todayIdx = rows.findIndex(o => o.isToday);
    let lastPosIdx = -1;
    rows.forEach((o, i) => { if (o.x.total > 0) lastPosIdx = i; });
    selectedWeeklyIdx = todayIdx >= 0 ? todayIdx : (lastPosIdx >= 0 ? lastPosIdx : 0);
    weeklyDayInitialized = true;
  }
  if (selectedWeeklyIdx !== null && (selectedWeeklyIdx < 0 || selectedWeeklyIdx >= rows.length)) {
    selectedWeeklyIdx = null;
  }

  const maxBarPx = isMobileMode() ? 72 : 62;
  const colsHtml = rows.map(o => {
    const { r, idx, x, isToday } = o;
    const isSel = selectedWeeklyIdx === idx;
    const wd = shortThaiWeekday(r.day_label, r.date);
    const dayNum = /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')) ? Number(r.date.slice(8, 10)) : '';
    let barInner = '<div class="wk-bar-zero"></div>';
    if (x.total > 0) {
      const amH = x.amVol > 0 ? Math.max(4, Math.round((x.amVol / maxTotal) * maxBarPx)) : 0;
      const pmH = x.pmVol > 0 ? Math.max(4, Math.round((x.pmVol / maxTotal) * maxBarPx)) : 0;
      const otH = x.otVol > 0 ? Math.max(4, Math.round((x.otVol / maxTotal) * maxBarPx)) : 0;
      barInner = `<div class="wk-bar-stack" style="--bi:${idx}">` +
        (amH ? `<div class="wk-seg am" style="height:${amH}px"></div>` : '') +
        (pmH ? `<div class="wk-seg pm" style="height:${pmH}px"></div>` : '') +
        (otH ? `<div class="wk-seg ot" style="height:${otH}px"></div>` : '') +
        `</div>`;
    }
    const dots = (x.hw || x.pal)
      ? `${x.hw ? '<span class="wk-dot hw" title="Home Ward"></span>' : ''}${x.pal ? '<span class="wk-dot pal" title="Palliative"></span>' : ''}`
      : '';
    return `<button type="button" class="wk-bar-col${isToday ? ' is-today' : ''}${isSel ? ' is-selected' : ''}" data-wk-idx="${idx}" aria-pressed="${isSel ? 'true' : 'false'}" aria-label="${esc(formatDayLabel(r.day_label || r.date))} รวม ${x.total} ราย" onclick="selectWeeklyChartDay(${idx})">
      <span class="wk-bar-val${x.total === 0 ? ' is-zero' : ''}">${x.total}</span>
      <div class="wk-bar-track">${barInner}</div>
      <span class="wk-bar-day">${esc(wd)}</span>
      <span class="wk-bar-date">${dayNum || '&nbsp;'}</span>
      <span class="wk-dots">${dots}</span>
    </button>`;
  }).join('');

  let detailHtml = '';
  if (isMobileMode() && selectedWeeklyIdx !== null && rows[selectedWeeklyIdx]) {
    const sel = rows[selectedWeeklyIdx];
    const sx = sel.x;
    detailHtml = `<div class="wk-chart-detail" id="weekly-chart-detail">
      <div class="wk-detail-head">
        <span>${esc(formatDayLabel(sel.r.day_label || sel.r.date))}${sel.isToday ? '<span class="today-badge">วันนี้</span>' : ''}</span>
        <div style="display:flex;gap:5px;align-items:center;"><span class="vol-badge total">รวม ${sx.total} ราย</span><button type="button" class="btn-sm" data-edit-type="clinic" data-edit-key="${esc(sel.r.date)}" title="แก้ไขข้อมูลวันนี้">✏️ แก้ไข</button></div>
      </div>
      <div class="m-row" style="border-top:none;padding:2px 0;"><span>🌅 เช้า: <b>${esc(sx.amWork)}</b></span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(sel.r.date)}" data-edit-focus="am_volume" title="แก้ไขยอดเช้า">${sx.amVol} ราย</button></div>
      <div class="m-row" style="padding:2px 0;"><span>🌇 บ่าย: <b>${esc(sx.pmWork)}</b></span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(sel.r.date)}" data-edit-focus="pm_volume" title="แก้ไขยอดบ่าย">${sx.pmVol} ราย</button></div>
      ${(sx.otVol > 0 || (sx.overtime !== 'ไม่มี' && sx.overtime !== '-')) ? `<div class="m-row" style="padding:2px 0;"><span>🌙 นอกเวลา: <b>${esc(sx.overtime)}</b></span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(sel.r.date)}" data-edit-focus="ot_volume" title="แก้ไขยอด OT">${sx.otVol} ราย</button></div>` : ''}
      ${sx.hw || sx.pal ? `<div class="m-meta" style="margin-top:2px;">${sx.hw ? '<span class="tag tag-green">🏠 Home Ward</span> ' : ''}${sx.pal ? '<span class="tag tag-blue">🕊️ Palliative</span>' : ''}</div>` : ''}
      <div class="wk-detail-note"><div class="acc-note-label">💡 สรุปประเด็น & การดำเนินการ</div>${esc(sx.note)}</div>
    </div>`;
  }

  chart.innerHTML = `<div class="wk-chart-legend">
    <span class="wk-legend-items">
      <span><i class="wk-leg-dot am"></i>เช้า</span>
      <span><i class="wk-leg-dot pm"></i>บ่าย</span>
      ${sumOt > 0 ? '<span><i class="wk-leg-dot ot"></i>OT</span>' : ''}
    </span>
    <span>แตะแท่งเพื่อดูรายละเอียด</span>
  </div>
  <div class="wk-chart-grid">${colsHtml}</div>
  ${detailHtml}`;
}

function renderWeekly() {
  const sched = findWeeklySchedule();
  const briefMap = {};
  (DB.brief_log || []).forEach(b => { if (b.date) briefMap[b.date] = b; });
  const todayIso = getTodayBangkokIso();

  const meta = DB.metadata || {};
  const wmeta = DB.weekly_meta || {};
  const w3 = findWeekly3x3() || {};
  const wk = meta.current_week || wmeta.week_code || w3.week_code || w3.week || 'ปัจจุบัน';
  const wkRange = meta.current_week_range || wmeta.date_range_short || w3.date_range || '';
  const wkDocUrl = safeUrl(meta.current_week_doc_url || wmeta.doc_url || DB.weekly_doc_url || '');
  document.getElementById('weekly-title').textContent = `📅 ตารางงานสัปดาห์ ${wk}${wkRange ? ' (' + wkRange + ')' : ''}`;
  const wkLink = document.getElementById('weekly-doc-link');
  if (wkLink) {
    if (wkDocUrl) { wkLink.href = wkDocUrl; wkLink.classList.remove('is-hidden'); }
    else if (!DB?.metadata?.links?.weekly_folder) { wkLink.classList.add('is-hidden'); }
  }

  const isDesk = !isMobileMode();
  const tbody = document.getElementById('weekly-tbody');
  const mob = document.getElementById('weekly-mobile');
  if (!sched.length) {
    renderWeeklyChart([], briefMap, todayIso);
    if (isDesk) tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);">ยังไม่มีข้อมูลตารางสัปดาห์ปัจจุบัน</td></tr>';
    else mob.innerHTML = '<div class="m-card" style="color:var(--muted);text-align:center;">ยังไม่มีข้อมูลตารางสัปดาห์ปัจจุบัน</div>';
    syncWeeklyViewControls();
    return;
  }

  renderWeeklyChart(sched, briefMap, todayIso);

  if (isDesk) {
    tbody.innerHTML = sched.map((r, idx) => {
      const x = resolveWeeklyRow(r, briefMap);
      const isToday = r.date === todayIso;
      return `<tr data-wk-row="${idx}" class="${isToday ? 'today-row' : ''}">
        <td style="white-space:nowrap;font-weight:700;">${esc(formatDayLabel(r.day_label || r.date))}${isToday ? '<span class="today-badge">วันนี้</span>' : ''}</td>
        <td>${esc(x.amWork)}</td>
        <td><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="am_volume" title="แก้ไขยอดเช้า">${x.amVol}</button></td>
        <td>${esc(x.pmWork)}</td>
        <td><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="pm_volume" title="แก้ไขยอดบ่าย">${x.pmVol}</button></td>
        <td>${(() => {
          const otStr = String(x.overtime || '');
          const hasVol = /\(\s*\d+\s*(?:ราย|เคส)\s*\)/.test(otStr) || (x.otVol && otStr.includes(`(${x.otVol})`));
          return `${esc(otStr)}${x.otVol && !hasVol ? ` (${esc(x.otVol)})` : ''}`;
        })()}</td>
        <td><span class="vol-badge total">${x.total}</span></td>
        <td style="max-width:340px;"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;"><span>${esc(x.note)}</span><button type="button" class="btn-sm" data-edit-type="clinic" data-edit-key="${esc(r.date)}" title="แก้ไขข้อมูลวันนี้" style="flex-shrink:0;">✏️</button></div></td>
      </tr>`;
    }).join('');
  } else {
    mob.innerHTML = sched.map((r, idx) => {
      const x = resolveWeeklyRow(r, briefMap);
      const isToday = r.date === todayIso;
      const accId = 'w-acc-' + idx;
      const isOpen = expandAllWeekly;
      return `<div class="m-card m-card-expandable${isToday ? ' is-today' : ''}${isOpen ? ' is-expanded' : ''}" role="button" tabindex="0" data-acc-target="${accId}" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="${accId}">
        <div class="m-card-top">
          <div class="m-card-title">${esc(formatDayLabel(r.day_label || r.date))}${isToday ? '<span class="today-badge">วันนี้</span>' : ''}</div>
          <div class="m-card-top-right">
            <button type="button" class="btn-sm" data-edit-type="clinic" data-edit-key="${esc(r.date)}" aria-label="แก้ไขข้อมูลวันนี้" title="แก้ไข" style="padding:3px 7px;">✏️</button>
            <span class="vol-badge total">รวม ${x.total} ราย</span>
            <span class="card-chev" aria-hidden="true">▾</span>
          </div>
        </div>
        <div class="m-row"><span>🌅 เช้า: <b>${esc(x.amWork)}</b></span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="am_volume" title="แก้ไขยอดเช้า">${x.amVol} ราย</button></div>
        <div class="m-row"><span>🌇 บ่าย: <b>${esc(x.pmWork)}</b></span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="pm_volume" title="แก้ไขยอดบ่าย">${x.pmVol} ราย</button></div>
        ${(x.otVol > 0 || (x.overtime !== 'ไม่มี' && x.overtime !== '-')) ? `<div class="m-row"><span>🌙 นอกเวลา: <b>${esc(x.overtime)}</b></span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="ot_volume" title="แก้ไขยอด OT">${x.otVol} ราย</button></div>` : ''}
        ${x.hw || x.pal ? `<div class="m-meta">${x.hw ? '<span class="tag tag-green">🏠 Home Ward</span> ' : ''}${x.pal ? '<span class="tag tag-blue">🕊️ Palliative</span>' : ''}</div>` : ''}
        <div class="acc-body ${isOpen ? 'open' : ''}" id="${accId}"><div class="acc-inner"><div class="acc-content"><div class="acc-note-label">💡 สรุปประเด็น & การดำเนินการ</div>${esc(x.note)}</div></div></div>
      </div>`;
    }).join('');
    syncWeeklyToggleAllBtn();
  }
  syncWeeklyViewControls();
}

function renderWeekly3x3() {
  const w3 = findWeekly3x3();
  const card = document.getElementById('weekly-3x3-card');
  const body = document.getElementById('weekly-3x3-body');
  const sub = document.getElementById('w3x3-sub');
  const emptyBadge = document.getElementById('w3x3-empty-badge');
  if (!w3) {
    card.classList.add('compact-3x3');
    sub.textContent = 'ยังไม่มีข้อมูลสรุป 3x3 ในไฟล์ JSON รอบนี้';
    emptyBadge.style.display = 'inline-block';
    body.style.display = 'none';
    body.innerHTML = '';
    return;
  }
  const bottlenecks = w3.bottlenecks || w3['3_bottlenecks'] || w3.Bottlenecks || [];
  const wins = w3.systems_wins || w3.wins || w3['3_systems_wins'] || w3['Systems Wins'] || [];
  const actions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
  const w3Week = w3.week || w3.week_code || DB.weekly_meta?.week_code || DB.metadata?.current_week || '';
  const w3Range = w3.date_range || DB.weekly_meta?.date_range_short || DB.metadata?.current_week_range || '';
  sub.textContent = `สัปดาห์ ${w3Week} ${w3Range ? '(' + w3Range + ')' : ''}`.trim();

  const totalItems = (Array.isArray(bottlenecks) ? bottlenecks.length : 0) +
    (Array.isArray(wins) ? wins.length : 0) +
    (Array.isArray(actions) ? actions.length : 0);

  if (totalItems === 0) {
    card.classList.add('compact-3x3');
    emptyBadge.style.display = 'inline-block';
    body.style.display = 'none';
    body.innerHTML = '';
    return;
  }

  card.classList.remove('compact-3x3');
  emptyBadge.style.display = 'none';
  body.style.display = '';
  const renderList = (arr, emptyText) => (!Array.isArray(arr) || !arr.length) ? `<p style="font-size:0.78rem;color:var(--muted);">${emptyText}</p>` : `<ol>${arr.map(i => `<li>${format3x3Item(i)}</li>`).join('')}</ol>`;
  const renderActionsList = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return '<p style="font-size:0.78rem;color:var(--muted);">ยังไม่มีรายการ</p>';
    return `<ul class="act-3x3-list">${arr.map((i, idx) => {
      const dKey = get3x3DoneKey(w3Week, i, idx);
      const done = isDone(dKey);
      const plainLabel = typeof i === 'string' ? i : (i?.title || i?.desc || '');
      return `<li class="act-3x3-item${done ? ' is-done' : ''}">
        <button type="button" class="done-btn" data-done-key="${esc(dKey)}" data-done-label="${esc(plainLabel)}" aria-pressed="${done ? 'true' : 'false'}" aria-label="${done ? 'ยกเลิกเสร็จสิ้น' : 'ทำเครื่องหมายเสร็จสิ้น'}">✓</button>
        <span class="act-3x3-text is-editable-3x3" role="button" tabindex="0" data-edit-type="3x3" data-edit-focus="edit-3x3-a${idx}" title="แตะเพื่อแก้ไขรายการนี้">${format3x3Item(i)}</span>
      </li>`;
    }).join('')}</ul>`;
  };
  body.innerHTML = `
    <div class="box-3x3 bottleneck"><h3>🔴 3 Bottlenecks (ปัญหาคอขวด)</h3>${renderList(bottlenecks, 'ยังไม่มีรายการ')}</div>
    <div class="box-3x3 wins"><h3>🟢 3 Systems Wins (ความก้าวหน้า)</h3>${renderList(wins, 'ยังไม่มีรายการ')}</div>
    <div class="box-3x3 actions"><h3>🔵 3 Next Actions (ก้าวถัดไป)</h3>${renderActionsList(actions)}</div>
  `;
}

function renderClinicChrome() {
  const logs = DB.brief_log || [];
  const sortedDate = logs.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const totalDays = logs.length;
  const totalVol = logs.reduce((s, r) => s + num(r.am_volume ?? r.am_vol) + num(r.pm_volume ?? r.pm_vol) + num(r.ot_volume ?? r.ot_vol), 0);
  const hwDays = logs.filter(r => String(r.home_ward).toUpperCase() === 'Y').length;
  const palDays = logs.filter(r => String(r.palliative).toUpperCase() === 'Y').length;
  const hwPct = totalDays ? Math.round(hwDays * 100 / totalDays) : 0;

  const recent14 = sortedDate.slice(0, 14).reverse().map(r => num(r.am_volume ?? r.am_vol) + num(r.pm_volume ?? r.pm_vol) + num(r.ot_volume ?? r.ot_vol));

  const briefMap = {};
  logs.forEach(b => { if (b.date) briefMap[b.date] = b; });
  const sched = findWeeklySchedule();
  let wVol = 0, wAm = 0, wPm = 0, wOt = 0;
  sched.forEach(r => {
    const x = resolveWeeklyRow(r, briefMap);
    wAm += x.amVol; wPm += x.pmVol; wOt += x.otVol; wVol += x.total;
  });
  const currentWeekCode = DB.weekly_meta?.week_code || DB.metadata?.current_week || findWeekly3x3()?.week_code || findWeekly3x3()?.week || 'ปัจจุบัน';
  const wkBreakdown = wOt > 0 ? `เช้า ${wAm} • บ่าย ${wPm} • OT ${wOt}` : `เช้า ${wAm} • บ่าย ${wPm}`;

  document.getElementById('kpi-clinic').innerHTML = `
    <div class="kpi-card blue">
      <div class="kpi-left"><div class="label">วันทำงานสะสม</div><div class="value">${totalDays} วัน</div><div class="sub">รวม ${totalVol.toLocaleString()} ราย</div></div>
      <div class="kpi-viz">${svgBars('#0369a1')}</div>
    </div>
    <div class="kpi-card teal">
      <div class="kpi-left"><div class="label">สัปดาห์นี้ (${esc(currentWeekCode)})</div><div class="value">${wVol.toLocaleString()} ราย</div><div class="sub">${wkBreakdown}</div></div>
      <div class="kpi-viz">${svgBars('#0d9488')}</div>
    </div>
    <div class="kpi-card amber">
      <div class="kpi-left"><div class="label">เฉลี่ยต่อวัน</div><div class="value">${totalDays ? (totalVol / totalDays).toFixed(1) : '0'} ราย</div><div class="sub">ล่าสุด: ${esc(sortedDate[0]?.date || '-')}</div></div>
      <div class="kpi-viz">${svgSparkline(recent14, '#d97706')}</div>
    </div>
    <div class="kpi-card teal">
      <div class="kpi-left">
        <div class="label">Home Ward / Pal</div>
        <div class="value">${hwDays} / ${palDays} วัน</div>
        <div class="prog-bar" aria-hidden="true"><div class="prog-fill is-entering" style="width:${hwPct}%"></div></div>
      </div>
    </div>
  `;

  renderWeekly();
  renderWeekly3x3();
  renderClinicAnalytics();
  renderClinicChips();
  animateKpiContainer('kpi-clinic');
}

/* ==================== CLINIC WORKLOAD ANALYTICS, CSV & PRINT ==================== */
function setClinicAnalyticsView(view) {
  clinicAnalyticsView = view === 'trends' ? 'trends' : 'heatmap';
  document.querySelectorAll('#clinic-analytics-card [data-analytics-view]').forEach(b => {
    const act = b.getAttribute('data-analytics-view') === clinicAnalyticsView;
    b.classList.toggle('active', act);
    b.setAttribute('aria-pressed', act ? 'true' : 'false');
  });
  renderClinicAnalytics();
}

function selectHeatmapDay(isoDate) {
  selectedHeatmapDate = isoDate || '';
  renderClinicAnalytics();
}

function computeClinicWellness(logs) {
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  const active = logs.map(r => ({
    date: String(r.date || '').trim(),
    vol: num(r.am_volume ?? r.am_vol) + num(r.pm_volume ?? r.pm_vol) + num(r.ot_volume ?? r.ot_vol)
  })).filter(x => isoRe.test(x.date) && x.vol > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (!active.length) return { avg: 0, streak: 0, high: false, threshold: 35 };
  const avg = active.reduce((s, x) => s + x.vol, 0) / active.length;
  const threshold = Math.max(35, avg * 1.2);
  let streak = 0;
  let prevMs = null;
  for (let i = active.length - 1; i >= 0; i--) {
    const curMs = Date.parse(active[i].date + 'T00:00:00Z');
    if (prevMs !== null && Number.isFinite(curMs) && (prevMs - curMs) > 86400000) break;
    if (active[i].vol >= threshold) {
      streak++;
      prevMs = curMs;
    } else {
      break;
    }
  }
  return { avg, streak, high: streak >= 3, threshold };
}

function renderClinicHeatmap(logs) {
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  const todayIso = getTodayBangkokIso();
  const byDate = {};
  logs.forEach(r => {
    const dStr = String(r.date || '').trim();
    if (!isoRe.test(dStr)) return;
    const am = num(r.am_volume ?? r.am_vol);
    const pm = num(r.pm_volume ?? r.pm_vol);
    const ot = num(r.ot_volume ?? r.ot_vol);
    byDate[dStr] = {
      row: r,
      am, pm, ot,
      total: am + pm + ot,
      hasOt: ot > 0 || (r.overtime && r.overtime !== 'ไม่มี' && r.overtime !== '-'),
      hasHw: String(r.home_ward).toUpperCase() === 'Y'
    };
  });
  const loggedDates = Object.keys(byDate).sort();
  if (!loggedDates.length) {
    return '<div style="font-size:0.8rem;color:var(--muted);">ยังไม่มีข้อมูลเพียงพอสำหรับ Heatmap</div>';
  }

  // Span up to 20 Monday-aligned weeks ending at the week containing max(todayIso, latest logged date)
  const latestDate = loggedDates[loggedDates.length - 1] > todayIso ? loggedDates[loggedDates.length - 1] : todayIso;
  const endDt = new Date(latestDate + 'T00:00:00Z');
  const endDow = (endDt.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  const endSun = new Date(endDt.getTime() + (6 - endDow) * 86400000);
  const firstDt = new Date(loggedDates[0] + 'T00:00:00Z');
  const firstDow = (firstDt.getUTCDay() + 6) % 7;
  const firstMon = new Date(firstDt.getTime() - firstDow * 86400000);
  const maxStart = new Date(endSun.getTime() - (20 * 7 - 1) * 86400000);
  const startMon = firstMon > maxStart ? firstMon : maxStart;

  const isoOf = dt => dt.toISOString().slice(0, 10);
  const startIso = isoOf(startMon);
  if (!selectedHeatmapDate || !isoRe.test(selectedHeatmapDate) || selectedHeatmapDate < startIso || selectedHeatmapDate > todayIso) {
    selectedHeatmapDate = loggedDates[loggedDates.length - 1];
  }
  const weeks = Math.max(1, Math.round((endSun.getTime() - startMon.getTime()) / 86400000 + 1) / 7);
  const cells = [];
  const monthLabels = [];
  let lastMonth = -1;
  let lastLabelWeek = -99;

  for (let w = 0; w < weeks; w++) {
    const monDt = new Date(startMon.getTime() + w * 7 * 86400000);
    const mo = monDt.getUTCMonth();
    if (mo !== lastMonth) {
      if (w === 1 && lastLabelWeek === 0) {
        monthLabels[0] = '';
        monthLabels.push(THAI_MONTHS_SHORT[mo]);
        lastLabelWeek = 1;
      } else if (lastLabelWeek < 0 || (w - lastLabelWeek) >= 2) {
        monthLabels.push(THAI_MONTHS_SHORT[mo]);
        lastLabelWeek = w;
      } else {
        monthLabels.push('');
      }
      lastMonth = mo;
    } else {
      monthLabels.push('');
    }
    for (let d = 0; d < 7; d++) {
      const dt = new Date(monDt.getTime() + d * 86400000);
      const iso = isoOf(dt);
      const isFuture = iso > todayIso;
      const info = byDate[iso];
      let lvl = 0;
      if (info) {
        if (info.total >= 45) lvl = 4;
        else if (info.total >= 30) lvl = 3;
        else if (info.total >= 15) lvl = 2;
        else if (info.total > 0) lvl = 1;
      }
      const cls = [
        'hm-cell',
        lvl ? 'lvl-' + lvl : '',
        isFuture ? 'is-future' : '',
        info?.hasOt ? 'has-ot' : '',
        info?.hasHw ? 'has-hw' : '',
        iso === selectedHeatmapDate ? 'is-selected' : ''
      ].filter(Boolean).join(' ');
      const title = info ? `${iso}: ${info.total} ราย (${info.row.am_work || '-'})` : (isFuture ? iso : `${iso}: ไม่มีบันทึก`);
      cells.push(`<button type="button" class="${cls}" ${isFuture ? 'disabled' : `data-hm-date="${iso}"`} title="${esc(title)}" aria-label="${esc(title)}"></button>`);
    }
  }

  const sel = byDate[selectedHeatmapDate];
  const detailHtml = sel ? `<div class="hm-detail" id="hm-detail">
    <div style="min-width:0;">
      <b>📅 ${esc(selectedHeatmapDate)}</b> — รวม <b>${sel.total} ราย</b>
      <span style="color:var(--muted);"> (เช้า ${esc(sel.row.am_work || '-')} ${sel.am} • บ่าย ${esc(sel.row.pm_work || '-')} ${sel.pm}${sel.ot ? ' • OT ' + sel.ot : ''})</span>
      ${sel.hasHw ? ' <span class="tag tag-green">🏠 HW</span>' : ''}${String(sel.row.palliative).toUpperCase() === 'Y' ? ' <span class="tag tag-blue">🕊️ Pal</span>' : ''}
    </div>
    <button type="button" class="btn-sm" data-jump-tab="clinic" data-jump-q="${esc(selectedHeatmapDate)}" data-jump-key="clinic:${esc(selectedHeatmapDate)}">🔍 ดูใน Log</button>
  </div>` : `<div class="hm-detail" id="hm-detail"><span style="color:var(--muted);">📅 ${esc(selectedHeatmapDate)}: ไม่มีบันทึกภาระงานในวันนี้</span></div>`;

  return `
    <div class="heatmap-scroll">
      <div class="hm-wrap">
        <div class="hm-months">${monthLabels.map(m => `<span>${esc(m)}</span>`).join('')}</div>
        <div class="hm-body">
          <div class="hm-weekdays"><span>จ</span><span></span><span>พ</span><span></span><span>ศ</span><span></span><span>อา</span></div>
          <div class="hm-grid">${cells.join('')}</div>
        </div>
      </div>
    </div>
    <div class="hm-legend">
      <span class="hm-legend-group">น้อย <span class="hm-swatch" style="background:var(--hm-0);"></span><span class="hm-swatch" style="background:var(--hm-1);"></span><span class="hm-swatch" style="background:var(--hm-2);"></span><span class="hm-swatch" style="background:var(--hm-3);"></span><span class="hm-swatch" style="background:var(--hm-4);"></span> มาก</span>
      <span class="hm-legend-group"><span>● <span style="color:#f59e0b;">ส้ม</span> OT</span> • <span>● <span style="color:#10b981;">เขียว</span> Home Ward</span></span>
    </div>
    ${detailHtml}
  `;
}

const NON_CLINIC_ROOM_RE = /^(?:วันหยุด|ลา|ประชุม|อบรม|พักผ่อน|พัฒนางานระบบ|งานระบบ|ไม่มีเวรตรวจ|ไม่มีออกตรวจ|เดินทาง|academic|conference|สอบสวน|gym|yoga|tennis|สรุปปิดสัปดาห์|ภารกิจช่วงบ่าย|คลินิกช่วงบ่าย|-|$)/i;

function splitSlashOutsideParens(raw) {
  const s = String(raw || '');
  const parts = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === '/' && depth === 0) {
      if (buf.trim()) parts.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function normalizeClinicRoom(raw) {
  if (!raw) return '';
  const parts = splitSlashOutsideParens(raw);
  for (const p of parts) {
    const clean = p.replace(/\s*\((?:[^)]*(?:\d{1,2}[:.]\d{2}|น\.|เวรวันหยุด)[^)]*)\)\s*$/g, '').trim();
    if (!clean || NON_CLINIC_ROOM_RE.test(clean)) continue;
    const low = clean.toLowerCase();
    if (/^home\s*ward$/i.test(clean)) return 'Home Ward';
    if (/^(?:ราวน์\s*)?ipd\s*palliative$/i.test(clean)) return 'IPD Palliative';
    if (/^opd\s*ตรวจสุขภาพ$/i.test(clean)) return 'ตรวจสุขภาพ';
    if (low === 'lifestyle clinic') return 'Lifestyle Clinic';
    return clean;
  }
  return '';
}

function renderClinicTrends(logs) {
  const byMonth = {};
  const byLoc = {};
  logs.forEach(r => {
    if (!r.date) return;
    const ym = String(r.date).slice(0, 7);
    const am = num(r.am_volume ?? r.am_vol);
    const pm = num(r.pm_volume ?? r.pm_vol);
    const ot = num(r.ot_volume ?? r.ot_vol);
    const total = am + pm + ot;
    if (!byMonth[ym]) byMonth[ym] = { total: 0, days: 0 };
    byMonth[ym].total += total;
    if (total > 0) byMonth[ym].days++;
    [[r.am_work, am, 'am'], [r.pm_work, pm, 'pm']].forEach(([work, slotVol, slot]) => {
      const loc = normalizeClinicRoom(work);
      if (!loc) return;
      if (!byLoc[loc]) byLoc[loc] = { sessions: 0, am: 0, pm: 0, vol: 0 };
      byLoc[loc].sessions++;
      byLoc[loc][slot]++;
      byLoc[loc].vol += slotVol;
    });
  });
  const months = Object.entries(byMonth).sort((a, b) => a[0].localeCompare(b[0]));
  const maxMonth = Math.max(1, ...months.map(m => m[1].total));
  const locs = Object.entries(byLoc)
    .sort((a, b) => (b[1].vol - a[1].vol) || (b[1].sessions - a[1].sessions))
    .slice(0, 8);
  const maxVol = Math.max(1, ...locs.map(l => l[1].vol));

  const formatYm = ym => {
    const [y, m] = ym.split('-').map(Number);
    return (THAI_MONTHS_SHORT[(m || 1) - 1] || ym) + ' ' + String((y || 2026) + 543).slice(-2);
  };

  return `<div class="trends-grid">
    <div>
      <div class="trend-block-title">📅 ยอดผู้ป่วยรวมรายเดือน (Monthly Volume)</div>
      <div class="trend-list">${months.map(([ym, v]) => {
        const pct = Math.max(4, Math.round(v.total * 100 / maxMonth));
        const avg = v.days ? (v.total / v.days).toFixed(1) : '0';
        return `<div class="trend-row">
          <span class="trend-label">${esc(formatYm(ym))}</span>
          <div class="trend-bar-track"><div class="trend-bar-fill" style="width:${pct}%"></div></div>
          <span class="trend-val">${v.total.toLocaleString()} (${avg}/ว.)</span>
        </div>`;
      }).join('') || '<span style="font-size:0.78rem;color:var(--muted);">ไม่มีข้อมูล</span>'}</div>
    </div>
    <div>
      <div class="trend-block-title">📍 ห้องตรวจภาระงานสูงสุด เช้า–บ่าย (แตะเพื่อกรอง)</div>
      <div class="trend-list">${locs.map(([loc, v]) => {
        const pct = Math.max(4, Math.round(v.vol * 100 / maxVol));
        const avg = v.sessions ? (v.vol / v.sessions).toFixed(1) : '0';
        const tip = `กรอง ${loc} (เช้า ${v.am} • บ่าย ${v.pm} คาบ • เฉลี่ย ${avg} ราย/คาบ)`;
        return `<div class="trend-row trend-row-room">
          <button type="button" class="trend-label" data-clinic-loc="${esc(loc)}" title="${esc(tip)}">${esc(loc)}</button>
          <div class="trend-bar-track"><div class="trend-bar-fill is-teal" style="width:${pct}%"></div></div>
          <span class="trend-val" title="${esc(tip)}">${v.vol.toLocaleString()} ราย (${v.sessions} คาบ)</span>
        </div>`;
      }).join('') || '<span style="font-size:0.78rem;color:var(--muted);">ไม่มีข้อมูล</span>'}</div>
    </div>
  </div>`;
}

function getPeriodClinicLogs() {
  const logs = DB.brief_log || [];
  if (!clinicPeriod || clinicPeriod === 'all') return logs;
  return logs.filter(r => isDateInClinicPeriod(r.date, clinicPeriod));
}

function setClinicPeriod(val) {
  const allowed = ['all', 'month', 'quarter', 'fy'];
  clinicPeriod = allowed.includes(String(val)) ? String(val) : 'all';
  state.clinic.page = 1;
  selectedHeatmapDate = '';
  const sel = document.getElementById('clinic-period-select');
  if (sel) sel.value = clinicPeriod;
  if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('clinic-period-select');
  renderClinicChrome();
  renderClinicList();
}

function renderClinicAnalytics() {
  const body = document.getElementById('clinic-analytics-body');
  const badge = document.getElementById('clinic-load-badge');
  const subEl = document.getElementById('clinic-analytics-sub');
  const selEl = document.getElementById('clinic-period-select');
  if (selEl && selEl.value !== clinicPeriod) selEl.value = clinicPeriod;
  if (!body) return;
  const logs = getPeriodClinicLogs();
  if (subEl) {
    subEl.textContent = clinicPeriod === 'all'
      ? 'Heatmap & แนวโน้มจากบันทึกคลินิกทั้งหมด'
      : `ช่วงเวลา: ${clinicPeriodLabel(clinicPeriod)} (${logs.length} วัน)`;
  }
  const w = computeClinicWellness(logs);
  if (badge) {
    badge.className = 'load-badge ' + (w.high ? 'is-high' : 'is-ok');
    badge.textContent = w.high
      ? `🔥 งานหนักต่อเนื่อง ${w.streak} วัน`
      : `💚 ภาระงานสมดุล (เฉลี่ย ${w.avg.toFixed(1)} ราย/วัน)`;
  }
  body.innerHTML = clinicAnalyticsView === 'trends' ? renderClinicTrends(logs) : renderClinicHeatmap(logs);
}

function getFilteredClinicLogs() {
  const logs = getPeriodClinicLogs();
  const q = (document.getElementById('clinic-search')?.value || '').trim().toLowerCase();
  const chip = state.clinic.chip;
  let filtered = logs.filter(r => {
    if (chip === '__HW__' && String(r.home_ward).toUpperCase() !== 'Y') return false;
    if (chip === '__PAL__' && String(r.palliative).toUpperCase() !== 'Y') return false;
    if (chip === '__OT__' && !num(r.ot_volume ?? r.ot_vol) && (!r.overtime || r.overtime === 'ไม่มี' || r.overtime === '-')) return false;
    if (chip && !chip.startsWith('__')) {
      const amRoom = normalizeClinicRoom(r.am_work);
      const pmRoom = normalizeClinicRoom(r.pm_work);
      if (amRoom !== chip && pmRoom !== chip && r.am_work !== chip && r.pm_work !== chip) return false;
    }
    if (q && !(r._q || '').includes(q)) return false;
    return true;
  });
  filtered = sortRows(filtered, state.clinic.sortKey, state.clinic.sortDir, (r, k) => {
    if (k === 'total') return num(r.am_volume ?? r.am_vol) + num(r.pm_volume ?? r.pm_vol) + num(r.ot_volume ?? r.ot_vol);
    if (k === 'am_volume') return num(r.am_volume ?? r.am_vol);
    if (k === 'pm_volume') return num(r.pm_volume ?? r.pm_vol);
    return r[k];
  });
  return { logs, filtered };
}

function exportClinicCsv() {
  const { filtered } = getFilteredClinicLogs();
  if (!filtered.length) {
    showToast('ไม่มีข้อมูลสำหรับส่งออก CSV', 2200);
    return;
  }
  const csvCell = v => {
    let s = String(v ?? '').replace(/\r?\n/g, ' ');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = ['date', 'am_work', 'am_volume', 'pm_work', 'pm_volume', 'overtime', 'ot_volume', 'total', 'home_ward', 'palliative', 'issue', 'action', 'link_proj'];
  const lines = [header.map(csvCell).join(',')];
  filtered.forEach(r => {
    const am = num(r.am_volume ?? r.am_vol);
    const pm = num(r.pm_volume ?? r.pm_vol);
    const ot = num(r.ot_volume ?? r.ot_vol);
    lines.push([r.date, r.am_work, am, r.pm_work, pm, r.overtime || 'ไม่มี', ot, am + pm + ot, r.home_ward, r.palliative, r.issue, r.action, r.link_proj].map(csvCell).join(','));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const periodSuffix = clinicPeriod && clinicPeriod !== 'all' ? `-${clinicPeriod}` : '';
  a.href = url;
  a.download = `second-brain-clinic${periodSuffix}-${getTodayBangkokIso()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`📊 ส่งออก CSV แล้ว (${filtered.length} วัน)`, 2400);
}

function printClinicReport() {
  ensureTabRendered('clinic');
  window.print();
}

function renderClinicChips() {
  const logs = getPeriodClinicLogs();
  const stats = {};
  logs.forEach(r => {
    [[r.am_work, num(r.am_volume ?? r.am_vol)], [r.pm_work, num(r.pm_volume ?? r.pm_vol)]].forEach(([work, v]) => {
      const room = normalizeClinicRoom(work);
      if (!room) return;
      if (!stats[room]) stats[room] = { vol: 0, sessions: 0 };
      stats[room].vol += v;
      stats[room].sessions++;
    });
  });
  const topPlaces = Object.entries(stats)
    .sort((a, b) => (b[1].vol - a[1].vol) || (b[1].sessions - a[1].sessions))
    .slice(0, 6)
    .map(e => e[0]);
  const activeChip = state.clinic.chip;
  if (activeChip && !activeChip.startsWith('__') && !topPlaces.includes(activeChip)) {
    topPlaces.unshift(activeChip);
  }
  renderChips('clinic', [
    { val: '', label: `ทั้งหมด (${logs.length})` },
    { val: '__HW__', label: '🏠 Home Ward' },
    { val: '__PAL__', label: '🕊️ Palliative' },
    { val: '__OT__', label: '🌙 มี OT' },
    ...topPlaces.map(p => ({ val: p, label: p }))
  ]);
}

function renderClinicList() {
  const { logs, filtered } = getFilteredClinicLogs();
  updateFilterCount('clinic', filtered.length, logs.length);

  const ps = state.clinic.pageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / ps));
  const pg = Math.min(Math.max(1, state.clinic.page), totalPages);
  state.clinic.page = pg;
  const slice = filtered.slice((pg - 1) * ps, pg * ps);

  if (!isMobileMode()) {
    renderSortableThead('clinic', [
      { key: 'date', label: 'วันที่' }, { key: 'am_work', label: 'งานเช้า' }, { key: 'am_volume', label: 'ยอดเช้า' },
      { key: 'pm_work', label: 'งานบ่าย' }, { key: 'pm_volume', label: 'ยอดบ่าย' }, { key: 'overtime', label: 'OT' },
      { key: 'total', label: 'รวม' }, { key: '', label: 'ปัญหา & การแก้ไข' }, { key: 'link_proj', label: 'โปรเจกต์' }
    ]);
    document.getElementById('clinic-tbody').innerHTML = slice.map(r => {
      const am = num(r.am_volume ?? r.am_vol), pm = num(r.pm_volume ?? r.pm_vol), ot = num(r.ot_volume ?? r.ot_vol);
      return `<tr class="is-clickable" data-row-key="clinic:${esc(r.date)}" data-card-detail-type="clinic" data-card-detail-key="${esc(r.date)}">
        <td style="white-space:nowrap;font-weight:700;">${esc(r.date)}</td>
        <td>${esc(r.am_work)}</td><td><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="am_volume" title="แก้ไขยอดเช้า">${am}</button></td>
        <td>${esc(r.pm_work)}</td><td><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="pm_volume" title="แก้ไขยอดบ่าย">${pm}</button></td>
        <td>${esc(r.overtime || 'ไม่มี')}${ot ? ` (${ot})` : ''}</td>
        <td><span class="vol-badge total">${am + pm + ot}</span></td>
        <td style="max-width:300px;">${esc([r.issue, r.action].filter(Boolean).join(' • '))}</td>
        <td>${r.link_proj ? renderProjTags(r.link_proj) : '<span style="color:var(--muted);">-</span>'}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="9" style="text-align:center;color:var(--muted);">ไม่พบข้อมูล</td></tr>';
  } else {
    document.getElementById('clinic-mobile').innerHTML = slice.map(r => {
      const am = num(r.am_volume ?? r.am_vol), pm = num(r.pm_volume ?? r.pm_vol), ot = num(r.ot_volume ?? r.ot_vol);
      const isHW = String(r.home_ward).toUpperCase() === 'Y';
      const isPal = String(r.palliative).toUpperCase() === 'Y';
      const projHtml = renderProjTags(r.link_proj);
      return `<div class="m-card is-clickable" role="button" tabindex="0" data-row-key="clinic:${esc(r.date)}" data-card-detail-type="clinic" data-card-detail-key="${esc(r.date)}">
        <div class="m-card-top"><div class="m-card-title">📅 ${esc(r.date)}</div><span class="vol-badge total">${am + pm + ot} ราย</span></div>
        <div class="m-row"><span>🌅 ${esc(r.am_work || '-')}</span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="am_volume" title="แก้ไขยอดเช้า">${am}</button></div>
        <div class="m-row"><span>🌇 ${esc(r.pm_work || '-')}</span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="pm_volume" title="แก้ไขยอดบ่าย">${pm}</button></div>
        ${ot || (r.overtime && r.overtime !== 'ไม่มี' && r.overtime !== '-') ? `<div class="m-row"><span>🌙 ${esc(r.overtime || 'OT')}</span><button type="button" class="vol-badge is-editable" data-edit-type="clinic" data-edit-key="${esc(r.date)}" data-edit-focus="ot_volume" title="แก้ไขยอด OT">${ot}</button></div>` : ''}
        ${isHW || isPal ? `<div class="m-meta">${isHW ? '<span class="tag tag-green">🏠 Home Ward</span> ' : ''}${isPal ? '<span class="tag tag-blue">🕊️ Palliative</span>' : ''}</div>` : ''}
        <div class="m-meta">${esc([r.issue, r.action].filter(Boolean).join(' • '))}</div>
        ${projHtml ? `<div class="m-actions">${projHtml}</div>` : ''}
      </div>`;
    }).join('') || '<div class="m-card" style="text-align:center;color:var(--muted);">ไม่พบข้อมูล</div>';
  }

  document.getElementById('clinic-pag').innerHTML = `
    <span>แสดง ${(pg - 1) * ps + (slice.length ? 1 : 0)}–${(pg - 1) * ps + slice.length} จาก ${filtered.length} วัน</span>
    <div class="pag-controls">
      <button type="button" class="btn-sm" ${pg <= 1 ? 'disabled' : ''} data-page-tab="clinic" data-page-dir="-1">◀ ก่อนหน้า</button>
      <span class="pag-page">หน้า ${pg} / ${totalPages}</span>
      <button type="button" class="btn-sm" ${pg >= totalPages ? 'disabled' : ''} data-page-tab="clinic" data-page-dir="1">ถัดไป ▶</button>
    </div>
  `;
}

function renderClinic() { renderClinicChrome(); renderClinicList(); }

/* ==================== RENDER SYSTEM ==================== */
function renderSystemChrome() {
  const projs = DB.project_board || [];
  const doneCnt = projs.filter(p => /done|complete/i.test(p.phase)).length;
  const activeCnt = projs.filter(p => !/done|complete|drop|cancel/i.test(p.phase)).length;
  const highCnt = projs.filter(p => /high/i.test(p.impact)).length;
  const blockerCnt = projs.filter(p => !/done|complete|drop|cancel/i.test(p.phase) && !isEmptyPlaceholder(p.blocker)).length;
  const donePct = projs.length ? Math.round(doneCnt * 100 / projs.length) : 0;

  document.getElementById('kpi-system').innerHTML = `
    <div class="kpi-card blue"><div class="kpi-left"><div class="label">โครงการทั้งหมด</div><div class="value">${projs.length} โครงการ</div><div class="sub">${[...new Set(projs.map(p => p.domain).filter(Boolean))].length} Domain</div></div><div class="kpi-viz">${svgBars('#0369a1')}</div></div>
    <div class="kpi-card amber"><div class="kpi-left"><div class="label">กำลังดำเนินการ</div><div class="value">${activeCnt} โครงการ</div><div class="sub">Active / In-Progress</div></div><div class="kpi-viz">${svgWave('#d97706')}</div></div>
    <div class="kpi-card teal"><div class="kpi-left"><div class="label">เสร็จสิ้นแล้ว</div><div class="value">${doneCnt} โครงการ</div><div class="prog-bar" aria-hidden="true"><div class="prog-fill is-entering" style="width:${donePct}%"></div></div></div></div>
    <div class="kpi-card red"><div class="kpi-left"><div class="label">High Impact / Blocker</div><div class="value">${highCnt} / ${blockerCnt}</div><div class="sub">Impact สูง ${highCnt} • ติดขัด ${blockerCnt}</div></div></div>
  `;
  renderSystemChips();
  animateKpiContainer('kpi-system');
}

function renderSystemChips() {
  const projs = DB.project_board || [];
  const phases = [...new Set(projs.map(p => p.phase).filter(Boolean))];
  const pinCnt = countPinnedIn('system', projs);
  const items = [{ val: '', label: `ทั้งหมด (${projs.length})` }];
  if (pinCnt > 0 || state.system.chip === '__PINNED__') items.push({ val: '__PINNED__', label: `⭐ ปักหมุด (${pinCnt})` });
  renderChips('system', [...items, ...phases.map(ph => ({ val: ph, label: ph }))]);
}

function formatDueCountdown(dueStr, phase, todayIso) {
  if (/done|complete|drop|cancel/i.test(phase || '')) {
    return { text: 'เสร็จแล้ว', cls: 'is-done' };
  }
  const s = String(dueStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d1 = new Date(todayIso + 'T00:00:00+07:00');
  const d2 = new Date(s + 'T00:00:00+07:00');
  const diffDays = Math.round((d2.getTime() - d1.getTime()) / 86400000);
  if (diffDays < 0) return { text: `เลยมา ${Math.abs(diffDays)} วัน`, cls: 'is-overdue' };
  if (diffDays === 0) return { text: 'ครบกำหนดวันนี้', cls: 'is-soon' };
  if (diffDays <= 7) return { text: `เหลือ ${diffDays} วัน`, cls: 'is-soon' };
  return { text: `เหลือ ${diffDays} วัน`, cls: 'is-ok' };
}

function getProjectBacklinks(proj) {
  if (!proj || !proj.proj_id) return { logs: [], notes: [] };
  if (!projectBacklinksCache) projectBacklinksCache = {};
  const pid = String(proj.proj_id).trim();
  if (projectBacklinksCache[pid]) return projectBacklinksCache[pid];

  const pidLow = pid.toLowerCase();
  const logs = (DB.brief_log || []).filter(r => {
    const parts = String(r.link_proj || '').split(/[,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    return parts.includes(pidLow);
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const stopWords = new Set(['flow', 'protocol', 'webapp', 'smart', 'special', 'medical', 'center', 'service', 'plan', 'google', 'studio', 'display', 'app', 'pct', 'spa', 'sys']);
  const kws = [...new Set(
    (String(proj.name || '').match(/[A-Za-z][A-Za-z0-9-]{2,}/g) || [])
      .map(w => w.toLowerCase())
      .filter(w => !stopWords.has(w))
  )];
  const kwRegexes = kws.map(k => new RegExp('(?<![a-z0-9])' + escapeRegex(k) + '(?![a-z0-9])', 'i'));
  const notes = getUnifiedNotes().filter(n => {
    const hay = [n.title, n.topic, n.category, ...(n.tags || [])].join(' ');
    if (hay.toLowerCase().includes(pidLow)) return true;
    return kwRegexes.some(re => re.test(hay));
  }).slice(0, 12);

  const result = { logs, notes };
  projectBacklinksCache[pid] = result;
  return result;
}

function initBacklinkDialog() {
  initDialogDismiss(document.getElementById('backlink-dialog'), opts => closeBacklinkDialog(opts));
}

function closeBacklinkDialog(opts = {}) {
  return closeAnimatedDialog(document.getElementById('backlink-dialog'), 'backlink', opts);
}

function openBacklinkDialog(projId) {
  const proj = (DB.project_board || []).find(p => String(p.proj_id) === String(projId));
  const dlg = document.getElementById('backlink-dialog');
  const title = document.getElementById('backlink-dialog-title');
  const body = document.getElementById('backlink-dialog-body');
  if (!proj || !dlg || !body) return;
  const bl = getProjectBacklinks(proj);
  if (title) title.textContent = `🔗 เชื่อมโยง: ${proj.proj_id}`;

  const logsHtml = bl.logs.length
    ? `<div class="bl-list">${bl.logs.map(r => `<div class="bl-row">
        <div class="bl-row-body">
          <div class="bl-row-title">📅 ${esc(r.date)} — ${esc(r.am_work || '-')}</div>
          <div class="bl-row-sub">${esc([r.issue, r.action].filter(Boolean).join(' • ') || 'บ่าย: ' + (r.pm_work || '-'))}</div>
        </div>
        <button type="button" class="btn-sm" data-bl-jump-tab="clinic" data-bl-jump-q="${esc(r.date)}" data-bl-jump-key="clinic:${esc(r.date)}">ดู</button>
      </div>`).join('')}</div>`
    : `<p style="font-size:0.78rem;color:var(--muted);margin-bottom:10px;">ยังไม่มีการอ้างถึงใน Brief Log</p>`;

  const notesHtml = bl.notes.length
    ? `<div class="bl-list">${bl.notes.map(n => {
        const isNotion = n._src === 'notion';
        const docBtn = renderDocLink(n.url, isNotion ? '📓 Notion' : '📄 เปิด');
        const pKey = n.pinKey || getPinKey('note', n);
        return `<div class="bl-row">
          <div class="bl-row-body">
            <div class="bl-row-title">${isNotion ? '📓' : '📥'} ${esc(n.title || 'Note')}</div>
            <div class="bl-row-sub">${esc(isNotion ? `${n.collection} • ${n.category || '-'}` : `${n.origin || '-'} • ${n.captured || ''} — ${n.topic || '-'}`)}</div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0;">
            ${docBtn || `<button type="button" class="btn-sm" data-bl-jump-tab="note" data-bl-jump-q="${esc(n.title || '')}" data-bl-jump-key="${esc(pKey)}">ดู</button>`}
          </div>
        </div>`;
      }).join('')}</div>`
    : `<p style="font-size:0.78rem;color:var(--muted);">ไม่พบโน้ตที่เกี่ยวข้องโดยตรงใน Note Inbox / Notion</p>`;

  body.innerHTML = `
    <div style="margin-bottom:8px;padding:8px 10px;border-radius:12px;background:var(--today-bg);border-left:3px solid var(--today-border);font-size:0.8rem;">
      <b>${esc(proj.name)}</b><br>
      <span style="color:var(--muted);font-size:0.72rem;">Phase: ${esc(proj.phase || '-')} • Due: ${esc(proj.due || '-')}</span>
    </div>
    <div class="bl-section-title">🏥 อ้างถึงใน Brief Log (${bl.logs.length} วัน)</div>
    ${logsHtml}
    <div class="bl-section-title">📥 โน้ตที่เกี่ยวข้อง (${bl.notes.length} ไฟล์)</div>
    ${notesHtml}
  `;
  openAnimatedDialog(dlg, 'backlink');
}

function syncSystemViewBtn() {
  const btn = document.getElementById('system-view-btn');
  if (!btn) return;
  btn.textContent = systemViewMode === 'kanban' ? '📋 รายการ' : '🗂️ Kanban';
  btn.setAttribute('aria-pressed', systemViewMode === 'kanban' ? 'true' : 'false');
}

function toggleSystemView() {
  systemViewMode = systemViewMode === 'kanban' ? 'list' : 'kanban';
  try { localStorage.setItem(SB_SYS_VIEW_KEY, systemViewMode); } catch (e) {}
  syncSystemViewBtn();
  renderSystemList();
}

function kanbanBucketOf(phase) {
  const ph = String(phase || '').toLowerCase();
  if (/done|complete|drop|cancel/.test(ph)) return 'done';
  if (/progress|active|doing|pilot|review|testing/.test(ph)) return 'active';
  return 'plan';
}

function renderSystemList() {
  const projs = DB.project_board || [];
  const todayIso = getTodayBangkokIso();
  const q = (document.getElementById('system-search').value || '').trim().toLowerCase();
  const chip = state.system.chip;
  let filtered = projs.filter(p => {
    if (chip === '__PINNED__' && !isPinned(getPinKey('system', p))) return false;
    if (chip && chip !== '__PINNED__' && p.phase !== chip) return false;
    if (q && !(p._q || '').includes(q)) return false;
    return true;
  });

  const impRank = v => /high/i.test(v) ? 3 : (/med/i.test(v) ? 2 : 1);
  filtered = sortRows(filtered, state.system.sortKey, state.system.sortDir, (p, k) => k === 'impact' ? impRank(p.impact) : p[k]);
  filtered = floatPinned(filtered, 'system');
  updateFilterCount('system', filtered.length, projs.length);

  const phaseTag = ph => /done/i.test(ph) ? 'tag-green' : (/progress|active/i.test(ph) ? 'tag-amber' : 'tag-blue');
  const kanbanEl = document.getElementById('system-kanban');
  const mobEl = document.getElementById('system-mobile');
  const tableWrap = document.querySelector('#tab-system .table-wrap');

  const renderBlBtn = p => {
    const bl = getProjectBacklinks(p);
    const total = bl.logs.length + bl.notes.length;
    if (!total) return '';
    const label = [bl.logs.length ? `${bl.logs.length} วัน` : '', bl.notes.length ? `${bl.notes.length} โน้ต` : ''].filter(Boolean).join(' • ');
    return `<button type="button" class="backlink-btn" data-backlink-proj="${esc(p.proj_id)}" title="ดูข้อมูลเชื่อมโยง (Backlinks)">🔗 ${label}</button>`;
  };
  const renderCountdown = p => {
    const cd = formatDueCountdown(p.due, p.phase, todayIso);
    return cd ? `<span class="countdown-badge ${cd.cls}">${esc(cd.text)}</span>` : '';
  };

  if (systemViewMode === 'kanban' && kanbanEl) {
    kanbanEl.classList.remove('is-hidden');
    if (mobEl) { mobEl.style.display = ''; mobEl.classList.add('is-hidden'); }
    if (tableWrap) { tableWrap.style.display = ''; tableWrap.classList.add('is-hidden'); }
    const cols = [
      { key: 'plan', title: '📋 Planning / Idea' },
      { key: 'active', title: '⚡ In Progress' },
      { key: 'done', title: '✅ Done' }
    ];
    kanbanEl.innerHTML = cols.map(c => {
      const items = filtered.filter(p => kanbanBucketOf(p.phase) === c.key);
      const cardsHtml = items.map(p => {
        const hasBlk = !isEmptyPlaceholder(p.blocker);
        const pKey = getPinKey('system', p);
        const pinned = isPinned(pKey);
        const docBtn = renderDocLink(p.doc_url, '📄');
        return `<div class="kanban-card is-clickable${pinned ? ' is-pinned' : ''}" data-proj-row="${esc(p.proj_id)}" data-row-key="${esc(pKey)}" data-card-detail-type="system" data-card-detail-key="${esc(p.proj_id)}">
          <div class="kanban-card-top">
            <div><span class="tag tag-blue">${esc(p.proj_id)}</span> <span class="tag ${/high/i.test(p.impact) ? 'tag-green' : 'tag-gray'}">${esc(p.impact || '-')}</span></div>
            <button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(p.proj_id + ' ' + p.name)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดโครงการ'}">${pinned ? '★' : '☆'}</button>
          </div>
          <div class="kanban-card-title">${esc(p.name)}</div>
          <div class="kanban-card-meta">Due: ${esc(p.due || '-')}${renderCountdown(p)}</div>
          ${hasBlk ? `<div class="kanban-card-meta danger-text">⚠️ ${esc(p.blocker)}</div>` : ''}
          ${p.next_action && p.next_action !== '-' ? `<div class="kanban-card-meta">➡️ ${esc(p.next_action)}</div>` : ''}
          <div class="kanban-card-foot">${renderBlBtn(p) || '<span></span>'}${docBtn ? `<div style="display:flex;gap:4px;align-items:center;">${docBtn}</div>` : ''}</div>
        </div>`;
      }).join('') || `<div style="font-size:0.74rem;color:var(--muted);text-align:center;padding:12px 4px;">ไม่มีโครงการ</div>`;
      return `<div class="kanban-col">
        <div class="kanban-col-head"><span>${c.title}</span><span class="count">${items.length}</span></div>
        ${cardsHtml}
      </div>`;
    }).join('');
    return;
  }

  if (kanbanEl) kanbanEl.classList.add('is-hidden');
  if (mobEl) { mobEl.style.display = ''; mobEl.classList.remove('is-hidden'); }
  if (tableWrap) { tableWrap.style.display = ''; tableWrap.classList.remove('is-hidden'); }

  if (!isMobileMode()) {
    renderSortableThead('system', [
      { key: '', label: '⭐' }, { key: 'proj_id', label: 'ID' }, { key: 'name', label: 'ชื่อโครงการ' }, { key: 'domain', label: 'Domain' },
      { key: 'phase', label: 'Phase' }, { key: 'stakeholder', label: 'ผู้เกี่ยวข้อง' }, { key: '', label: 'Blocker' },
      { key: '', label: 'Next Action' }, { key: 'due', label: 'Due / Impact' }, { key: '', label: 'เชื่อมโยง / เอกสาร' }
    ]);
    document.getElementById('system-tbody').innerHTML = filtered.map(p => {
      const hasBlk = !isEmptyPlaceholder(p.blocker);
      const pKey = getPinKey('system', p);
      const pinned = isPinned(pKey);
      const docBtn = renderDocLink(p.doc_url, '📄 เปิด');
      const blBtn = renderBlBtn(p);
      return `<tr data-proj-row="${esc(p.proj_id)}" data-row-key="${esc(pKey)}" data-card-detail-type="system" data-card-detail-key="${esc(p.proj_id)}" class="is-clickable${pinned ? ' is-pinned' : ''}">
        <td style="text-align:center;"><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(p.proj_id + ' ' + p.name)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดโครงการ'}">${pinned ? '★' : '☆'}</button></td>
        <td><span class="tag tag-blue">${esc(p.proj_id)}</span></td>
        <td><b>${esc(p.name)}</b></td>
        <td>${esc(p.domain)}</td>
        <td><span class="tag ${phaseTag(p.phase)}">${esc(p.phase)}</span></td>
        <td>${esc(p.stakeholder)}</td>
        <td class="${hasBlk ? 'danger-text' : ''}">${esc(hasBlk ? p.blocker : '-')}</td>
        <td>${esc(p.next_action)}</td>
        <td style="white-space:nowrap;">${esc(p.due || '-')}${renderCountdown(p)}<br><span class="tag ${/high/i.test(p.impact) ? 'tag-green' : 'tag-gray'}">${esc(p.impact)}</span></td>
        <td>${(blBtn || docBtn) ? `<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">${blBtn}${docBtn}</div>` : '<span style="color:var(--muted);">-</span>'}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="10" style="text-align:center;color:var(--muted);">ไม่พบโครงการ</td></tr>';
  } else {
    document.getElementById('system-mobile').innerHTML = filtered.map(p => {
      const hasBlk = !isEmptyPlaceholder(p.blocker);
      const pKey = getPinKey('system', p);
      const pinned = isPinned(pKey);
      const docBtn = renderDocLink(p.doc_url, '📄 เปิดเอกสาร');
      const blBtn = renderBlBtn(p);
      return `<div class="m-card is-clickable${pinned ? ' is-pinned' : ''}" data-proj-row="${esc(p.proj_id)}" data-row-key="${esc(pKey)}" data-card-detail-type="system" data-card-detail-key="${esc(p.proj_id)}">
        <div class="m-card-top"><div class="m-card-title"><span class="tag tag-blue">${esc(p.proj_id)}</span> ${esc(p.name)}</div><div style="display:flex;gap:5px;align-items:center;flex-shrink:0;"><span class="tag ${phaseTag(p.phase)}">${esc(p.phase)}</span><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(p.proj_id + ' ' + p.name)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดโครงการ'}">${pinned ? '★' : '☆'}</button></div></div>
        <div class="m-meta"><b>Domain:</b> ${esc(p.domain)} • <b>Impact:</b> ${esc(p.impact)} • <b>Due:</b> ${esc(p.due || '-')}${renderCountdown(p)}</div>
        ${p.stakeholder && p.stakeholder !== '-' ? `<div class="m-meta"><b>👥 ผู้เกี่ยวข้อง:</b> ${esc(p.stakeholder)}</div>` : ''}
        ${hasBlk ? `<div class="m-meta danger-text"><b>⚠️ Blocker:</b> ${esc(p.blocker)}</div>` : ''}
        <div class="m-meta"><b>➡️ Next:</b> ${esc(p.next_action)}</div>
        ${(blBtn || docBtn) ? `<div class="m-actions">${blBtn}${docBtn}</div>` : ''}
      </div>`;
    }).join('') || '<div class="m-card" style="text-align:center;color:var(--muted);">ไม่พบโครงการ</div>';
  }
}

function renderSystem() { renderSystemChrome(); renderSystemList(); }

/* ==================== RENDER STOCK ==================== */
function parsePriceRange(str) {
  const s = String(str || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[+-]?\d+(?:\.\d+)?\s*%/g, ' ')
    .replace(/\b(?:FY|CY|Q[1-4])?\s*20\d{2}E?\b|\bFY\d{2}E?\b/gi, ' ')
    .replace(/,/g, '')
    .replace(/(THB|USD|EUR|GBP|HKD|JPY|\$|฿)/gi, '')
    .trim();
  if (!s || s === '-') return null;
  const nums = s.match(/\d+(?:\.\d+)?/g);
  if (!nums || !nums.length) return null;
  const a = parseFloat(nums[0]);
  const b = nums.length > 1 ? parseFloat(nums[1]) : a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return { lo, hi, mid: (lo + hi) / 2 };
}

function computeStockValuation(s) {
  const pThen = parsePriceRange(s.price_then);
  const fv = parsePriceRange(s.fair_value);
  const ez = parsePriceRange(s.entry_zone);
  const hasLive = typeof s.price_live === 'number' && Number.isFinite(s.price_live) && s.price_live > 0;
  const price = hasLive ? s.price_live : (pThen ? pThen.mid : null);
  if (!price || price <= 0) return null;
  const priceThen = (pThen && pThen.mid > 0) ? pThen.mid : null;
  const vsThenPct = (hasLive && priceThen) ? ((price - priceThen) / priceThen) * 100 : null;
  const upsidePct = (fv && fv.mid > 0) ? ((fv.mid - price) / price) * 100 : null;
  let entryStatus = 'unknown';
  if (ez) {
    if (price < ez.lo) entryStatus = 'below';
    else if (price <= ez.hi) entryStatus = 'in';
    else entryStatus = 'above';
  }
  const vals = [price];
  if (ez) vals.push(ez.lo, ez.hi);
  if (fv) vals.push(fv.lo, fv.hi);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(rawMax - rawMin, price * 0.12, 0.01);
  const minBound = rawMin - span * 0.1;
  const maxBound = rawMax + span * 0.1;
  const totalSpan = maxBound - minBound || 1;
  const pct = v => Math.max(0, Math.min(100, ((v - minBound) / totalSpan) * 100));
  return {
    price, priceThen, vsThenPct, isLive: hasLive,
    liveStatus: s.price_live_status || '',
    isStale: Boolean(s.price_live_stale),
    fv, ez, upsidePct, entryStatus,
    pricePct: pct(price),
    ezLeft: ez ? pct(ez.lo) : 0,
    ezWidth: ez ? Math.max(3, pct(ez.hi) - pct(ez.lo)) : 0,
    fvLeft: fv ? pct(fv.lo) : 0,
    fvWidth: fv ? Math.max(3, pct(fv.hi) - pct(fv.lo)) : 0,
    minLabel: rawMin >= 100 ? Math.round(rawMin) : rawMin.toFixed(1),
    maxLabel: rawMax >= 100 ? Math.round(rawMax) : rawMax.toFixed(1)
  };
}

function renderStockValBar(s, precomputedVal = undefined) {
  const v = precomputedVal === undefined ? computeStockValuation(s) : precomputedVal;
  if (!v) return '';
  const upCls = v.upsidePct === null ? '' : (v.upsidePct >= 10 ? 'is-up' : (v.upsidePct >= 0 ? 'is-flat' : 'is-down'));
  const upTxt = v.upsidePct === null ? '' : `${v.upsidePct >= 0 ? '+' : ''}${v.upsidePct.toFixed(1)}% FV`;
  const entryBadge = (v.entryStatus === 'in' || v.entryStatus === 'below')
    ? `<span class="val-pill is-entry">🎯 ${v.entryStatus === 'below' ? 'ต่ำกว่า Entry' : 'In Entry'}</span>` : '';
  const pinCls = (v.entryStatus === 'in' || v.entryStatus === 'below') ? 'is-good' : (v.upsidePct !== null && v.upsidePct < 0 ? 'is-high' : 'is-mid');
  const pinTitle = v.isLive
    ? `ราคาล่าสุด: ${formatLivePrice(s.price_live, s.price_live_currency)}${v.isStale ? ' (แคชเดิม)' : ''}`
    : `ราคาเดิม: ${s.price_then}`;
  return `<div class="val-bar-wrap" aria-label="แถบเทียบ${v.isLive ? 'ราคาล่าสุด' : 'ราคาเดิม'}กับ Entry Zone และ Fair Value">
    <div class="val-meta-row">
      ${upTxt ? `<span class="val-pill ${upCls}">${upTxt}</span>` : ''}
      ${entryBadge}
    </div>
    <div class="val-track">
      ${v.ez ? `<span class="val-band-ez" style="left:${v.ezLeft.toFixed(1)}%;width:${v.ezWidth.toFixed(1)}%;" title="Entry Zone: ${esc(s.entry_zone)}"></span>` : ''}
      ${v.fv ? `<span class="val-band-fv" style="left:${v.fvLeft.toFixed(1)}%;width:${v.fvWidth.toFixed(1)}%;" title="Fair Value: ${esc(s.fair_value)}"></span>` : ''}
      <span class="val-pin ${pinCls}" style="left:${v.pricePct.toFixed(1)}%;" title="${esc(pinTitle)}"></span>
    </div>
    <div class="val-axis"><span>${v.minLabel}</span><span>${v.maxLabel}</span></div>
  </div>`;
}

function parseStockTags(str) {
  const seen = new Set();
  return String(str || '').split(/[,;]+/).map(t => t.trim()).filter(t => {
    if (!t || t === '-') return false;
    const low = t.toLowerCase();
    if (seen.has(low)) return false;
    seen.add(low);
    return true;
  });
}

function renderStockTagsHtml(s, limit = 5) {
  const tags = parseStockTags(s.tags);
  if (!tags.length) return '';
  const activeTag = (state.stock.tag || '').toLowerCase();
  const shown = tags.slice(0, limit);
  const extra = tags.length - shown.length;
  return `<div class="stock-tags">${shown.map(t =>
    `<button type="button" class="stock-tag-btn${t.toLowerCase() === activeTag ? ' active' : ''}" data-stock-tag="${esc(t)}">${esc(t)}</button>`
  ).join('')}${extra > 0 ? `<span class="stock-tag-btn" style="cursor:default;opacity:0.75;">+${extra}</span>` : ''}</div>`;
}

function renderStockTagSelect() {
  const sel = document.getElementById('stock-tag');
  if (!sel) return;
  const counts = {};
  (DB.stock_master || []).forEach(s => {
    parseStockTags(s.tags).forEach(t => { counts[t] = (counts[t] || 0) + 1; });
  });
  const sorted = Object.entries(counts).sort((a, b) => (b[1] - a[1]) || TH_COLLATOR.compare(a[0], b[0]));
  const cur = state.stock.tag || '';
  sel.innerHTML = `<option value="">🏷️ Tag: ทั้งหมด</option>` + sorted.map(([t, c]) =>
    `<option value="${esc(t)}"${t === cur ? ' selected' : ''}>${esc(t)} (${c})</option>`
  ).join('');
  sel.value = cur;
  if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('stock-tag');
}

function setStockTag(tag) {
  const next = String(tag || '');
  state.stock.tag = (next && state.stock.tag === next) ? '' : next;
  const sel = document.getElementById('stock-tag');
  if (sel && sel.value !== state.stock.tag) sel.value = state.stock.tag;
  if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('stock-tag');
  syncFilterDrawerUi('stock');
  renderStockList();
  triggerListRefreshAnim('stock');
}

function onStockTagChange() {
  const sel = document.getElementById('stock-tag');
  state.stock.tag = sel ? sel.value : '';
  syncFilterDrawerUi('stock');
  renderStockList();
  triggerListRefreshAnim('stock');
}

function renderStockChrome() {
  const stocks = DB.stock_master || [];
  const activeCnt = stocks.filter(s => /active/i.test(s.status)).length;
  const buyCnt = stocks.filter(s => /^buy$/i.test(s.verdict)).length;
  const watchCnt = stocks.filter(s => /^watch$/i.test(s.verdict)).length;
  const highConv = stocks.filter(s => /^high$/i.test(s.conviction)).length;
  let usCnt = 0;
  let thCnt = 0;
  let otherCnt = 0;
  stocks.forEach(s => {
    const m = String(s.market || '');
    if (/\b(?:us|usa|nasdaq|nyse|amex)\b/i.test(m)) usCnt++;
    else if (/\b(?:set|mai|th|thailand)\b/i.test(m)) thCnt++;
    else otherCnt++;
  });

  document.getElementById('kpi-stock').innerHTML = `
    <div class="kpi-card blue"><div class="kpi-left"><div class="label">หุ้นวิเคราะห์ทั้งหมด</div><div class="value">${stocks.length} ตัว</div><div class="sub">Active ${activeCnt} • Archived ${stocks.length - activeCnt}</div></div><div class="kpi-viz">${svgBars('#0369a1')}</div></div>
    <div class="kpi-card teal"><div class="kpi-left"><div class="label">Buy / Watch</div><div class="value">${buyCnt} / ${watchCnt}</div><div class="sub">Buy ${buyCnt} • Watch ${watchCnt}</div></div><div class="kpi-viz">${svgBars('#0d9488')}</div></div>
    <div class="kpi-card amber"><div class="kpi-left"><div class="label">High Conviction</div><div class="value">${highConv} ตัว</div><div class="sub">ความเชื่อมั่นสูง</div></div><div class="kpi-viz">${svgWave('#d97706')}</div></div>
    <div class="kpi-card blue"><div class="kpi-left"><div class="label">สัดส่วนตลาด</div><div class="value">US ${usCnt} • TH ${thCnt}</div><div class="sub">DR / ETF อื่นๆ ${otherCnt} ตัว</div></div></div>
  `;
  renderStockTagSelect();
  renderStockChips();
  animateKpiContainer('kpi-stock');
}

function renderStockChips() {
  const stocks = DB.stock_master || [];
  const markets = [...new Set(stocks.map(s => s.market).filter(Boolean))];
  const verdicts = [...new Set(stocks.map(s => s.verdict).filter(Boolean))];
  const pinCnt = countPinnedIn('stock', stocks);
  const entryCnt = stocks.filter(s => {
    const v = computeStockValuation(s);
    return v && (v.entryStatus === 'in' || v.entryStatus === 'below');
  }).length;
  const items = [{ val: '', label: `ทั้งหมด (${stocks.length})` }];
  if (pinCnt > 0 || state.stock.chip === '__PINNED__') items.push({ val: '__PINNED__', label: `⭐ ปักหมุด (${pinCnt})` });
  if (entryCnt > 0 || state.stock.chip === '__ENTRY__') items.push({ val: '__ENTRY__', label: `🎯 ใน Entry Zone (${entryCnt})` });
  renderChips('stock', [...items, ...verdicts.map(v => ({ val: 'v:' + v, label: v.toUpperCase() })), ...markets.map(m => ({ val: 'm:' + m, label: m }))]);
}

function renderStockList() {
  const stocks = DB.stock_master || [];
  const valCache = new Map();
  const getVal = s => {
    if (!valCache.has(s)) valCache.set(s, computeStockValuation(s));
    return valCache.get(s);
  };
  const todayIso = getTodayBangkokIso();
  const q = (document.getElementById('stock-search').value || '').trim().toLowerCase();
  const chip = state.stock.chip;
  const tagFilter = (state.stock.tag || '').toLowerCase();
  let filtered = stocks.filter(s => {
    if (chip === '__PINNED__' && !isPinned(getPinKey('stock', s))) return false;
    if (chip === '__ENTRY__') {
      const v = getVal(s);
      if (!v || (v.entryStatus !== 'in' && v.entryStatus !== 'below')) return false;
    }
    if (chip.startsWith('v:') && s.verdict !== chip.slice(2)) return false;
    if (chip.startsWith('m:') && s.market !== chip.slice(2)) return false;
    if (tagFilter && !parseStockTags(s.tags).some(t => t.toLowerCase() === tagFilter)) return false;
    if (q && !(s._q || '').includes(q)) return false;
    return true;
  });
  filtered = sortRows(filtered, state.stock.sortKey, state.stock.sortDir, (s, k) => {
    if (k === 'upside') {
      const v = getVal(s);
      return v && v.upsidePct !== null ? v.upsidePct : null;
    }
    return s[k];
  });
  filtered = floatPinned(filtered, 'stock');
  updateFilterCount('stock', filtered.length, stocks.length);

  const vTag = v => /buy/i.test(v) ? 'tag-green' : (/watch/i.test(v) ? 'tag-amber' : 'tag-gray');
  const isReviewDue = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s.review_next || '')) && s.review_next <= todayIso;
  renderPriceBannerHtml('stock-price-banner');

  const formatPriceCell = s => {
    const v = getVal(s);
    const liveHtml = renderLivePriceMeta(s);
    const vsTxt = (v && v.isLive && v.vsThenPct !== null)
      ? ` <span style="font-size:0.68rem;color:${v.vsThenPct >= 0 ? '#059669' : '#dc2626'};">(${v.vsThenPct >= 0 ? '+' : ''}${v.vsThenPct.toFixed(1)}% จากเดิม)</span>`
      : '';
    return `${liveHtml}${liveHtml ? `<span style="font-size:0.71rem;color:var(--muted);">เดิม: ${esc(s.price_then)}${vsTxt}</span><br>` : `${esc(s.price_then)}<br>`}<span class="fv-text">FV: ${esc(s.fair_value)}</span>${renderStockValBar(s, v)}<span style="font-size:0.69rem;color:var(--muted);">${esc(s.date_reviewed)}</span>`;
  };

  if (!isMobileMode()) {
    renderSortableThead('stock', [
      { key: '', label: '⭐' }, { key: 'ticker', label: 'Ticker' }, { key: 'market', label: 'ตลาด / กลุ่ม' }, { key: 'verdict', label: 'Verdict / Conv.' },
      { key: 'upside', label: 'ราคา / FV / Upside' }, { key: '', label: 'Entry Zone' }, { key: '', label: 'Thesis, Catalyst & Tags' },
      { key: 'review_next', label: 'Risk / Review' }, { key: '', label: 'เอกสาร' }
    ]);
    document.getElementById('stock-tbody').innerHTML = filtered.map(s => {
      const docBtn = renderDocLink(s.doc_url, '📄 เปิด');
      const due = isReviewDue(s);
      const pKey = getPinKey('stock', s);
      const pinned = isPinned(pKey);
      return `<tr data-row-key="${esc(pKey)}" data-card-detail-type="stock" data-card-detail-key="${esc(pKey)}" class="is-clickable${pinned ? ' is-pinned' : ''}">
        <td style="text-align:center;"><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(s.ticker)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดหุ้น'}">${pinned ? '★' : '☆'}</button></td>
        <td><b>${esc(s.ticker)}</b><br><span style="font-size:0.74rem;color:var(--muted);">${esc(s.name)}</span></td>
        <td><span class="tag tag-blue">${esc(s.market)}</span><br><span style="font-size:0.74rem;">${esc(s.sector)}</span></td>
        <td><span class="tag ${vTag(s.verdict)}">${esc(s.verdict)}</span> <span class="tag tag-gray">${esc(s.conviction)}</span></td>
        <td>${formatPriceCell(s)}</td>
        <td>${esc(s.entry_zone)}</td>
        <td style="max-width:280px;">${esc(s.thesis_1line)}<br><span style="font-size:0.74rem;color:var(--muted);">⚡ ${esc(s.catalyst)}</span>${renderStockTagsHtml(s, 5)}</td>
        <td style="max-width:220px;"><span class="danger-text" style="font-size:0.75rem;">⚠️ ${esc(s.key_risk)}</span><br><span style="font-size:0.73rem;">Next: ${esc(s.review_next)}${due ? '<span class="overdue-badge">ถึงรอบ</span>' : ''}</span></td>
        <td>${docBtn || '<span style="color:var(--muted);font-size:0.74rem;">-</span>'}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="9" style="text-align:center;color:var(--muted);">ไม่พบข้อมูลหุ้น</td></tr>';
  } else {
    document.getElementById('stock-mobile').innerHTML = filtered.map((s, idx) => {
      const docBtn = renderDocLink(s.doc_url, '📄 อ่านบทวิเคราะห์');
      const accId = 'st-acc-' + idx;
      const due = isReviewDue(s);
      const pKey = getPinKey('stock', s);
      const pinned = isPinned(pKey);
      const liveHtml = renderLivePriceMeta(s);
      return `<div class="m-card is-clickable${pinned ? ' is-pinned' : ''}" data-row-key="${esc(pKey)}" data-card-detail-type="stock" data-card-detail-key="${esc(pKey)}">
        <div class="m-card-top"><div class="m-card-title">${esc(s.ticker)} <span style="font-weight:500;font-size:0.78rem;color:var(--muted);">${esc(s.name)}</span></div><div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;justify-content:flex-end;"><span class="tag tag-blue">${esc(s.market)}</span><span class="tag ${vTag(s.verdict)}">${esc(s.verdict)}</span><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(s.ticker)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดหุ้น'}">${pinned ? '★' : '☆'}</button></div></div>
        ${liveHtml}
        <div class="m-row"><span>ราคาเดิม: <b>${esc(s.price_then)}</b></span><span>Fair Value: <span class="fv-text">${esc(s.fair_value)}</span></span></div>
        ${renderStockValBar(s, getVal(s))}
        <div class="m-meta"><b>Entry:</b> ${esc(s.entry_zone)} • <b>Conviction:</b> ${esc(s.conviction)} • <b>วันที่:</b> ${esc(s.date_reviewed || '-')}</div>
        ${s.sector ? `<div class="m-meta"><b>กลุ่ม:</b> ${esc(s.sector)}</div>` : ''}
        <div class="m-meta">${esc(s.thesis_1line)}</div>
        ${renderStockTagsHtml(s, 6)}
        <button type="button" class="acc-btn" data-acc-target="${accId}" aria-expanded="false" aria-controls="${accId}"><span>⚡ Catalyst / ความเสี่ยง / รอบทบทวน${due ? ' <span class="overdue-badge">ถึงรอบ</span>' : ''}</span><span class="acc-chev" aria-hidden="true">▾</span></button>
        <div class="acc-body" id="${accId}">
          <div class="acc-inner"><div class="acc-content">
            <div><b>⚡ Catalyst:</b> ${esc(s.catalyst || '-')}</div>
            <div class="danger-text" style="margin-top:4px;"><b>⚠️ ความเสี่ยงหลัก:</b> ${esc(s.key_risk || '-')}</div>
            <div style="margin-top:4px;"><b>🗓️ Review ถัดไป:</b> ${esc(s.review_next || '-')}${due ? '<span class="overdue-badge">ถึงรอบ</span>' : ''}</div>
          </div></div>
        </div>
        ${docBtn ? `<div class="m-actions">${docBtn}</div>` : ''}
      </div>`;
    }).join('') || '<div class="m-card" style="text-align:center;color:var(--muted);">ไม่พบข้อมูลหุ้น</div>';
  }
}

function renderStock() { renderStockChrome(); renderStockList(); }

/* ==================== RENDER MAIL ==================== */
function formatMailSender(raw) {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const m = /^"?([^"<]+?)"?\s*<[^>]+>$/.exec(s);
  if (m && m[1].trim()) return m[1].trim();
  return s.replace(/^<|>$/g, '').trim() || s;
}

function formatMailSnippet(raw, subject) {
  let s = String(raw || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const subj = String(subject || '').trim();
  if (subj && s.toLowerCase().startsWith(subj.toLowerCase())) {
    s = s.slice(subj.length).replace(/^[\s\-:•]+/, '').trim();
  }
  return s.length > 160 ? s.slice(0, 159).trimEnd() + '…' : s;
}

function renderMailChrome() {
  const mails = findMailList();
  const todayIso = (typeof getTodayBangkokIso === 'function' ? getTodayBangkokIso() : new Date().toISOString().slice(0, 10));
  const todayMails = mails.filter(m => String(m.date || '').trim() === todayIso);
  const batchDate = mails[0]?.digest_batch || mails[0]?.date || '-';
  const subEl = document.getElementById('mail-batch-sub');
  if (subEl) subEl.textContent = `วันนี้ (${todayIso}): ${todayMails.length} ฉบับ • รวม 7 วัน ${mails.length} ฉบับ • จัดหมวดด้วยกฎในแอป`;

  // Mutually exclusive KPI categorization so counts always sum to mails.length
  let actionCnt = 0, actionDone = 0, finSecCnt = 0, calCnt = 0, promoAppCnt = 0;
  mails.forEach(m => {
    const c = m.category || '';
    if (/action|ดำเนินการ/i.test(c)) {
      actionCnt++;
      if (isDone(getMailDoneKey(m))) actionDone++;
    } else if (/ธนาคาร|ธุรกรรม|ความปลอดภัย|security|bank/i.test(c)) finSecCnt++;
    else if (/ปฏิทิน|calendar/i.test(c)) calCnt++;
    else promoAppCnt++;
  });

  document.getElementById('kpi-mail').innerHTML = `
    <div class="kpi-card blue"><div class="kpi-left"><div class="label">อีเมลวันนี้</div><div class="value">${todayMails.length} ฉบับ</div><div class="sub">รวม 7 วัน: ${mails.length} ฉบับ</div></div><div class="kpi-viz">${svgBars('#0369a1')}</div></div>
    <div class="kpi-card red"><div class="kpi-left"><div class="label">ต้องดำเนินการ</div><div class="value">${actionCnt - actionDone} / ${actionCnt}</div><div class="sub">${actionDone > 0 ? `จัดการแล้ว ${actionDone} ฉบับ` : 'Action Items เร่งด่วน'}</div></div></div>
    <div class="kpi-card amber"><div class="kpi-left"><div class="label">การเงิน &amp; ความปลอดภัย</div><div class="value">${finSecCnt} ฉบับ</div><div class="sub">อัปเดตปฏิทิน ${calCnt} ฉบับ</div></div></div>
    <div class="kpi-card teal"><div class="kpi-left"><div class="label">แอป &amp; โปรโมชั่น</div><div class="value">${promoAppCnt} ฉบับ</div><div class="sub">กฎใช้งาน ${(MAIL_RULES || []).filter(r => r.enabled !== false).length} ข้อ</div></div></div>
  `;
  renderMailChips();
  animateKpiContainer('kpi-mail');
}

function renderMailChips() {
  const mails = findMailList();
  const todayIso = (typeof getTodayBangkokIso === 'function' ? getTodayBangkokIso() : new Date().toISOString().slice(0, 10));
  const todayCnt = mails.filter(m => String(m.date || '').trim() === todayIso).length;
  const cats = [...new Set(mails.map(m => m.category).filter(Boolean))];
  const doneCnt = mails.filter(m => isDone(getMailDoneKey(m))).length;
  const unreadCnt = mails.length - doneCnt;
  const items = [{ val: '', label: `ทั้งหมด (${mails.length})` }];
  if (todayCnt > 0 || state.mail.chip === '__TODAY__') {
    items.push({ val: '__TODAY__', label: `📅 วันนี้ (${todayCnt})` });
  }
  if (doneCnt > 0 || state.mail.chip === '__UNREAD__' || state.mail.chip === '__DONE__') {
    items.push({ val: '__UNREAD__', label: `⚡ ยังไม่จัดการ (${unreadCnt})` });
    items.push({ val: '__DONE__', label: `✓ จัดการแล้ว (${doneCnt})` });
  }
  renderChips('mail', [...items, ...cats.map(c => ({ val: c, label: shortMailCat(c) }))]);
}

function syncMailHideReadBtn() {
  const btn = document.getElementById('mail-hide-read-btn');
  if (!btn) return;
  btn.classList.toggle('is-active', Boolean(mailHideRead));
  btn.setAttribute('aria-pressed', mailHideRead ? 'true' : 'false');
  btn.textContent = mailHideRead ? '👁️ แสดงที่อ่านแล้ว' : '👁️ ซ่อนที่อ่านแล้ว';
}

function toggleMailHideRead() {
  mailHideRead = !mailHideRead;
  try { localStorage.setItem(SB_MAIL_HIDE_READ_KEY, mailHideRead ? '1' : '0'); } catch (e) {}
  state.mail.page = 1;
  syncMailHideReadBtn();
  renderMailList();
}

function getFilteredMailList() {
  const mails = findMailList();
  const todayIso = (typeof getTodayBangkokIso === 'function' ? getTodayBangkokIso() : new Date().toISOString().slice(0, 10));
  const q = (document.getElementById('mail-search')?.value || '').trim().toLowerCase();
  const chip = state.mail.chip;
  let filtered = mails.filter(m => {
    const d = isDone(getMailDoneKey(m));
    if (chip === '__TODAY__' && String(m.date || '').trim() !== todayIso) return false;
    if (chip === '__UNREAD__' && d) return false;
    if (chip === '__DONE__' && !d) return false;
    if (mailHideRead && chip !== '__DONE__' && d) return false;
    if (chip && !chip.startsWith('__') && m.category !== chip) return false;
    if (q && !(m._q || '').includes(q)) return false;
    return true;
  });
  filtered = sortRows(filtered, state.mail.sortKey, state.mail.sortDir, (m, k) => k === 'time' ? `${m.date || ''} ${m.time || ''}`.trim() : m[k]);
  return { mails, filtered };
}

function updateMailReadAllBtn(filteredList) {
  const btn = document.getElementById('mail-read-all-btn');
  if (!btn) return;
  const list = Array.isArray(filteredList) ? filteredList : getFilteredMailList().filtered;
  const unreadCnt = list.filter(m => !isDone(getMailDoneKey(m))).length;
  if (unreadCnt > 0) {
    btn.disabled = false;
    btn.textContent = `✓ อ่านทั้งหมด (${unreadCnt})`;
  } else {
    btn.disabled = true;
    btn.textContent = '✓ อ่านครบแล้ว';
  }
}

function validMailThreadIds(list) {
  const seen = new Set();
  const out = [];
  (list || []).forEach(m => {
    const tid = String(m && m.thread_id || '').trim();
    if (!tid || tid === '-' || seen.has(tid)) return;
    seen.add(tid);
    out.push(tid);
  });
  return out;
}

function getKnownMailCategories() {
  const defaults = [
    'สิ่งที่ต้องดำเนินการ (Action items)',
    'การแจ้งเตือนความปลอดภัย',
    'ธุรกรรมธนาคารและช้อปปิ้งออนไลน์',
    'อัปเดตปฏิทิน',
    'โฆษณาและโปรโมชั่น',
    'อื่นๆ'
  ];
  const set = new Set(defaults);
  (MAIL_RULES || []).forEach(r => { if (r && r.category) set.add(String(r.category).trim()); });
  (findMailList() || []).forEach(m => { if (m && m.category) set.add(String(m.category).trim()); });
  return [...set];
}

async function changeMailCategory(threadId, cat) {
  const tid = String(threadId || '').trim();
  const cleanCat = String(cat || '').trim();
  if (!tid || !window.SBFirebase || !_fbUserSignedIn) return;
  try {
    await window.SBFirebase.updateEmailState(tid, { custom_category: cleanCat });
    showToast(cleanCat ? `🏷️ เปลี่ยนหมวดเป็น "${shortMailCat(cleanCat)}" แล้ว` : '↩️ กลับไปใช้การจัดหมวดตามกฎอัตโนมัติ', 2000);
  } catch (err) {
    showToast(`⚠️ เปลี่ยนหมวดไม่สำเร็จ: ${err.message || err}`, 2800);
  }
}

async function undoMarkMailsReadBulk(items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return;
  const now = Date.now();
  list.forEach(m => {
    const k = getMailDoneKey(m);
    delete doneMap[k];
    doneDelMap[k] = now;
  });
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  updateTabCounts();
  dirtyTabs.add('today');
  dirtyTabs.add('mail');
  if (activeTab === 'today') ensureTabRendered('today');
  else if (activeTab === 'mail') ensureTabRendered('mail');
  scheduleIdleTabPrewarm();

  const threadIds = validMailThreadIds(list);
  if (window.SBFirebase && _fbUserSignedIn && threadIds.length) {
    _gmailPushInFlight++;
    try {
      await window.SBFirebase.markEmailsReadBulk(threadIds, false);
    } catch (e) {} finally {
      _gmailPushInFlight = Math.max(0, _gmailPushInFlight - 1);
    }
  }
  showToast(`↩️ ยกเลิกการอ่านแล้ว ${list.length} ฉบับ`, 2400);
}

async function markMailsReadBulk(targetMails) {
  const unread = (targetMails || []).filter(m => !isDone(getMailDoneKey(m)));
  if (!unread.length) {
    showToast('✓ อ่านครบทุกรายการแล้ว', 1800);
    return;
  }
  const now = Date.now();
  unread.forEach(m => {
    const k = getMailDoneKey(m);
    doneMap[k] = now;
    delete doneDelMap[k];
  });
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  updateTabCounts();
  dirtyTabs.add('today');
  dirtyTabs.add('mail');
  if (activeTab === 'today') ensureTabRendered('today');
  else if (activeTab === 'mail') ensureTabRendered('mail');
  scheduleIdleTabPrewarm();

  const undoOpt = { label: '↩️ เลิกทำ', onClick: () => undoMarkMailsReadBulk(unread) };
  const threadIds = validMailThreadIds(unread);
  if (window.SBFirebase && _fbUserSignedIn && threadIds.length) {
    _gmailPushInFlight++;
    try {
      await window.SBFirebase.markEmailsReadBulk(threadIds, true);
      showToast(`✅ อ่านทั้งหมด ${unread.length} ฉบับ (รอซิงก์กลับ Gmail รอบถัดไป)`, 5500, undoOpt);
      return;
    } catch (err) {
      showToast(`✅ ทำเครื่องหมายในแอปแล้ว ${unread.length} ฉบับ (อัปเดต Firestore พลาด: ${err.message})`, 5500, undoOpt);
      return;
    } finally {
      _gmailPushInFlight = Math.max(0, _gmailPushInFlight - 1);
    }
  }
  showToast(`✅ ทำเครื่องหมายอ่านแล้ว ${unread.length} ฉบับ`, 5500, undoOpt);
}

function markAllVisibleMailsRead() {
  const { filtered } = getFilteredMailList();
  markMailsReadBulk(filtered);
}

function markTodayActionMailsReadAll() {
  const mails = findMailList();
  const actionMails = mails.filter(m => /action|ดำเนินการ/i.test(m.category || ''));
  markMailsReadBulk(actionMails);
}

function applyGmailReadPull(mails, readIds, unreadIds, now = Date.now()) {
  const readSet = new Set(Array.isArray(readIds) ? readIds : []);
  const unreadSet = new Set(Array.isArray(unreadIds) ? unreadIds : []);
  let markedRead = 0;
  let markedUnread = 0;
  (Array.isArray(mails) ? mails : []).forEach(m => {
    const tid = String(m && m.thread_id || '').trim();
    if (!tid || tid === '-') return;
    const k = getMailDoneKey(m);
    if (readSet.has(tid)) {
      if (!doneMap[k]) {
        doneMap[k] = now;
        delete doneDelMap[k];
        markedRead++;
      }
    } else if (unreadSet.has(tid)) {
      if (doneMap[k]) {
        delete doneMap[k];
        doneDelMap[k] = now;
        markedUnread++;
      }
    }
  });
  return { markedRead, markedUnread, changed: markedRead + markedUnread };
}

async function syncGmailReadStatus(opts = {}) {
  const silent = Boolean(opts && opts.silent);
  if (!window.SBFirebase || !_fbUserSignedIn) {
    if (!silent) showToast('⚠️ กรุณาเข้าสู่ระบบ Google ก่อนขอซิงก์ Gmail', 2600);
    return false;
  }
  if (_gmailSyncInFlight) return false;
  _gmailSyncInFlight = true;
  try {
    await window.SBFirebase.requestManualSync('gmail');
    _lastGmailPullAt = Date.now();
    if (!silent) {
      showToast('☁️ ส่งคำขอดึง Gmail ล่าสุดแล้ว — Apps Script จะซิงก์เข้าระบบรอบถัดไป', 3200);
    }
    return true;
  } catch (err) {
    if (!silent) showToast(`❌ ส่งคำขอซิงก์ Gmail ไม่สำเร็จ: ${err.message}`, 3000);
    return false;
  } finally {
    _gmailSyncInFlight = false;
  }
}

function onOpenGmailInbox(ev) {
  _openedGmailAt = Date.now();
  const ua = navigator.userAgent || '';
  const webUrl = 'https://mail.google.com/mail/u/0/#inbox';
  const isAndroid = /Android/i.test(ua);
  const isWebView = /;\s*wv\)/i.test(ua);
  const isIos = /iPhone|iPad|iPod/i.test(ua);

  if (isAndroid && !isWebView) {
    if (ev) ev.preventDefault();
    window.location.href = 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.google.android.gm;S.browser_fallback_url=' + encodeURIComponent(webUrl) + ';end';
    return;
  }
  if (isIos) {
    if (ev) ev.preventDefault();
    let appOpened = false;
    const onVis = () => {
      if (document.visibilityState === 'hidden') appOpened = true;
    };
    document.addEventListener('visibilitychange', onVis, { once: true });
    window.location.href = 'googlegmail://';
    setTimeout(() => {
      document.removeEventListener('visibilitychange', onVis);
      if (!appOpened && document.visibilityState === 'visible') {
        window.open(webUrl, '_blank', 'noopener,noreferrer');
      }
    }, 700);
  }
  // Desktop & Android WebView APK proceed with standard <a href="..." target="_blank">
}

function renderMailList() {
  const { mails, filtered } = getFilteredMailList();
  updateFilterCount('mail', filtered.length, mails.length);
  updateMailReadAllBtn(filtered);

  const catTag = c => /action|ดำเนินการ/i.test(c) ? 'tag-red' : (/ความปลอดภัย|ธนาคาร|ธุรกรรม/i.test(c) ? 'tag-amber' : (/ปฏิทิน/i.test(c) ? 'tag-green' : 'tag-blue'));
  const allCats = getKnownMailCategories();
  const buildCatSelect = m => {
    const tid = String(m.thread_id || '').trim();
    if (!tid || tid === '-') return '';
    const custom = String(m.custom_category || '').trim();
    const opts = [
      `<option value=""${!custom ? ' selected' : ''}>อัตโนมัติ (${esc(shortMailCat(m.category))})</option>`,
      ...allCats.map(c => `<option value="${esc(c)}"${custom === c ? ' selected' : ''}>${esc(shortMailCat(c))}</option>`)
    ].join('');
    return `<select class="mail-cat-select" aria-label="เปลี่ยนหมวดหมู่" data-mail-cat-tid="${esc(tid)}">${opts}</select>`;
  };

  if (!isMobileMode()) {
    renderSortableThead('mail', [
      { key: '', label: '✓' }, { key: 'time', label: 'วันที่ / เวลา' }, { key: 'category', label: 'หมวดหมู่' },
      { key: 'sender', label: 'ผู้ส่ง' }, { key: 'subject', label: 'หัวข้อ &amp; Snippet' }, { key: '', label: 'จัดการ' }
    ]);
    document.getElementById('mail-tbody').innerHTML = filtered.map(m => {
      const url = getGmailUrl(m);
      const dKey = getMailDoneKey(m);
      const done = isDone(dKey);
      const snippetText = formatMailSnippet(m.snippet || m.summary || '', m.subject);
      const senderDisplay = formatMailSender(m.sender);
      const unreadDot = (m.is_unread && !done) ? '<span class="mail-unread-dot" title="ยังไม่อ่าน"></span>' : '';
      return `<tr data-row-key="${esc(dKey)}" class="${done ? 'is-done' : ''}">
        <td style="text-align:center;"><button type="button" class="done-btn" data-done-key="${esc(dKey)}" data-done-label="${esc(m.subject || senderDisplay || '')}" aria-pressed="${done ? 'true' : 'false'}" aria-label="${done ? 'ยกเลิกจัดการแล้ว' : 'ทำเครื่องหมายจัดการแล้ว'}">✓</button></td>
        <td style="white-space:nowrap;">${esc(m.date)}<br><span style="font-size:0.74rem;color:var(--muted);">${esc(m.time)}</span></td>
        <td><span class="tag ${catTag(m.category)}" title="${esc(m.category)}">${esc(shortMailCat(m.category))}</span>${buildCatSelect(m)}</td>
        <td><b title="${esc(m.sender)}">${esc(senderDisplay)}</b></td>
        <td>${unreadDot}<b>${esc(m.subject)}</b>${snippetText ? `<br><span class="mail-snippet">${esc(snippetText)}</span>` : ''}</td>
        <td style="white-space:nowrap;"><div class="mail-row-acts"><a class="btn-sm gmail" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-gmail-link="1">✉️ เปิด</a><button type="button" class="btn-sm" data-mail-rule-sender="${esc(senderDisplay || '')}" title="สร้างกฎจากผู้ส่งนี้">＋ กฎ</button></div></td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted);">ไม่พบอีเมล</td></tr>';
  } else {
    document.getElementById('mail-mobile').innerHTML = filtered.map(m => {
      const url = getGmailUrl(m);
      const dKey = getMailDoneKey(m);
      const done = isDone(dKey);
      const snippetText = formatMailSnippet(m.snippet || m.summary || '', m.subject);
      const senderDisplay = formatMailSender(m.sender);
      const unreadDot = (m.is_unread && !done) ? '<span class="mail-unread-dot" title="ยังไม่อ่าน"></span>' : '';
      return `<div class="m-card${done ? ' is-done' : ''}" data-row-key="${esc(dKey)}">
        <div class="m-card-top"><div style="display:flex;align-items:center;gap:7px;min-width:0;"><button type="button" class="done-btn" data-done-key="${esc(dKey)}" data-done-label="${esc(m.subject || senderDisplay || '')}" aria-pressed="${done ? 'true' : 'false'}" aria-label="${done ? 'ยกเลิกจัดการแล้ว' : 'ทำเครื่องหมายจัดการแล้ว'}">✓</button><div class="m-card-title" title="${esc(m.sender)}">${unreadDot}${esc(senderDisplay)}</div></div><span class="tag ${catTag(m.category)}" title="${esc(m.category)}">${esc(shortMailCat(m.category))}</span></div>
        <div class="m-meta" style="margin-top:0;margin-bottom:3px;">🕒 ${esc([m.date, m.time].filter(Boolean).join(' ') || '-')}</div>
        <div style="font-size:0.83rem;font-weight:700;margin-bottom:3px;color:var(--text);">${esc(m.subject)}</div>
        ${snippetText ? `<div class="m-meta mail-snippet">${esc(snippetText)}</div>` : ''}
        <div class="m-actions">${buildCatSelect(m)}<button type="button" class="btn-sm" data-mail-rule-sender="${esc(senderDisplay || '')}">＋ กฎ</button><a class="btn-sm gmail" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-gmail-link="1">✉️ เปิดอ่าน</a></div>
      </div>`;
    }).join('') || '<div class="m-card" style="text-align:center;color:var(--muted);">ไม่พบอีเมล</div>';
  }
}

function renderMail() { renderMailChrome(); renderMailList(); }

/* ==================== RENDER WATCHLIST ==================== */
function renderWatchlistChrome() {
  const wl = DB.watchlist || [];
  const pendCnt = wl.filter(w => /pending/i.test(w.status)).length;
  const divedCnt = wl.filter(w => /deep_dived/i.test(w.status)).length;
  const highCnt = wl.filter(w => /high/i.test(w.level)).length;
  const scores = wl.map(w => num(w.score)).filter(n => n > 0);
  const avgScore = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '0';
  const maxScore = scores.length ? Math.max(...scores) : 0;

  document.getElementById('kpi-watchlist').innerHTML = `
    <div class="kpi-card blue"><div class="kpi-left"><div class="label">รายการ Watchlist</div><div class="value">${wl.length} ตัว</div><div class="sub">${esc([...new Set(wl.map(w => w.market).filter(Boolean))].join(', ')) || '-'}</div></div><div class="kpi-viz">${svgBars('#0369a1')}</div></div>
    <div class="kpi-card amber"><div class="kpi-left"><div class="label">รอ Deep Dive</div><div class="value">${pendCnt} ตัว</div><div class="sub">Deep Dived แล้ว ${divedCnt}</div></div></div>
    <div class="kpi-card teal"><div class="kpi-left"><div class="label">ระดับ High</div><div class="value">${highCnt} ตัว</div><div class="sub">น่าสนใจลำดับต้น</div></div></div>
    <div class="kpi-card blue"><div class="kpi-left"><div class="label">คะแนนเฉลี่ย</div><div class="value">${avgScore}</div><div class="sub">สูงสุด ${maxScore} คะแนน</div></div><div class="kpi-viz">${svgWave('#0369a1')}</div></div>
  `;
  renderWatchlistChips();
  animateKpiContainer('kpi-watchlist');
}

function renderWatchlistChips() {
  const wl = DB.watchlist || [];
  const statuses = [...new Set(wl.map(w => w.status).filter(Boolean))];
  const pinCnt = countPinnedIn('watchlist', wl);
  const items = [{ val: '', label: `ทั้งหมด (${wl.length})` }];
  if (pinCnt > 0 || state.watchlist.chip === '__PINNED__') items.push({ val: '__PINNED__', label: `⭐ ปักหมุด (${pinCnt})` });
  renderChips('watchlist', [...items, ...statuses.map(s => ({ val: s, label: s }))]);
}

function renderPriceBannerHtml(elId) {
  const el = document.getElementById(elId);
  if (!el) return;
  const ps = DB.metadata?.sync?.price_sync;
  const hasCfg = isCaptureConfigured();
  const refreshBtn = hasCfg ? `<button type="button" class="btn-sm" data-refresh-prices="1">🔄 อัปเดตราคา</button>` : '';
  if (!ps) {
    el.className = 'price-banner is-info';
    el.innerHTML = `<div class="pb-text">ℹ️ ราคาล่าสุดยังไม่ถูกซิงก์จากระบบ (ใช้ราคาตอนวิเคราะห์แทน) • ตั้งเวลาอัปเดตอัตโนมัติ <b>04:00 น.</b> ทุกวันหลัง Deploy Code.gs v6.8.0</div><div class="pb-acts"><button type="button" class="btn-sm" onclick="openSyncDialog()">รายละเอียด</button>${refreshBtn}</div>`;
    return;
  }
  const failed = Array.isArray(ps.failed_items) ? ps.failed_items : [];
  const pOk = Number(ps.ok) || 0;
  const pTotal = Number(ps.total) || 0;
  const pFailed = Number(ps.failed) || 0;
  if (pFailed > 0) {
    const names = failed.slice(0, 5).map(f => `${esc(f.ticker)} (${esc(f.error || 'error')})`).join(', ');
    el.className = 'price-banner is-warn';
    el.innerHTML = `<div class="pb-text">⚠️ <b>ซิงก์ราคาไม่สำเร็จ ${pFailed}/${pTotal} ตัว:</b> ${names}${failed.length > 5 ? ` +${failed.length - 5}` : ''} — อัปเดตล่าสุด ${esc(ps.updated_at || '-')}</div><div class="pb-acts"><button type="button" class="btn-sm" onclick="openSyncDialog()">ดูรายละเอียด</button>${refreshBtn}</div>`;
    return;
  }
  el.className = 'price-banner is-ok';
  el.innerHTML = `<div class="pb-text">🟢 <b>ราคาล่าสุดซิงก์ครบ ${pOk}/${pTotal} ตัว</b> • อัปเดต ${esc(ps.updated_at || '-')} • รอบอัตโนมัติถัดไป <b>04:00 น.</b></div><div class="pb-acts">${refreshBtn}</div>`;
}

function formatLivePrice(price, currency) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cur = String(currency || '').toUpperCase().replace(/[^A-Z0-9$€£¥฿]/g, '').slice(0, 8);
  const formatted = n >= 1000 ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : n.toFixed(2);
  return cur ? `${formatted} ${cur}` : formatted;
}

function renderLivePriceMeta(row) {
  if (!row) return '';
  const hasLive = typeof row.price_live === 'number' && Number.isFinite(row.price_live) && row.price_live > 0;
  const isErr = row.price_live_status === 'error';
  const isStale = Boolean(row.price_live_stale);
  const parts = [];
  if (hasLive) {
    const chg = (typeof row.price_live_chg_pct === 'number' && Number.isFinite(row.price_live_chg_pct)) ? row.price_live_chg_pct : null;
    const chgCls = chg === null ? '' : (chg > 0 ? 'is-up' : (chg < 0 ? 'is-down' : 'is-flat'));
    parts.push(`<div class="live-price-row"><b class="live-price-val">${esc(formatLivePrice(row.price_live, row.price_live_currency))}</b>${chg !== null ? `<span class="live-pill ${chgCls}">${chg > 0 ? '+' : ''}${chg.toFixed(2)}%</span>` : ''}<span class="live-pill ${isStale ? 'is-stale' : 'is-live'}" title="${esc(row.price_live_at ? 'อัปเดต ' + row.price_live_at : '')}">${isStale ? 'STALE' : 'LIVE'}</span></div>`);
  }
  if (isErr) {
    parts.push(`<div class="live-err-line" title="${esc(row.price_live_error || '')}">⚠️ ซิงก์ราคาไม่สำเร็จ: ${esc(row.price_live_error || 'ไม่ทราบสาเหตุ')}</div>`);
  }
  return parts.join('');
}

function renderWatchlistList() {
  renderPriceBannerHtml('watchlist-price-banner');
  const wl = DB.watchlist || [];
  const q = (document.getElementById('watchlist-search').value || '').trim().toLowerCase();
  const chip = state.watchlist.chip;
  let filtered = wl.filter(w => {
    if (chip === '__PINNED__' && !isPinned(getPinKey('watchlist', w))) return false;
    if (chip && chip !== '__PINNED__' && w.status !== chip) return false;
    if (q && !(w._q || '').includes(q)) return false;
    return true;
  });
  filtered = sortRows(filtered, state.watchlist.sortKey, state.watchlist.sortDir);
  filtered = floatPinned(filtered, 'watchlist');
  updateFilterCount('watchlist', filtered.length, wl.length);

  const stTag = s => /deep_dived/i.test(s) ? 'tag-green' : (/pending/i.test(s) ? 'tag-amber' : 'tag-gray');

  if (!isMobileMode()) {
    renderSortableThead('watchlist', [
      { key: '', label: '⭐' }, { key: 'date_screened', label: 'วันที่คัด' }, { key: 'ticker', label: 'Ticker / ราคาล่าสุด' }, { key: 'market', label: 'ตลาด' },
      { key: '', label: 'เกณฑ์คัดกรอง (Criteria)' }, { key: 'score', label: 'Score / Level' }, { key: 'status', label: 'สถานะ' }, { key: '', label: 'อ้างอิง' }
    ]);
    document.getElementById('watchlist-tbody').innerHTML = filtered.map(w => {
      const docBtn = renderDocLink(w.screen_doc_ref, '📄 เปิด');
      const pKey = getPinKey('watchlist', w);
      const pinned = isPinned(pKey);
      const liveHtml = renderLivePriceMeta(w);
      return `<tr data-row-key="${esc(pKey)}" class="${pinned ? 'is-pinned' : ''}">
        <td style="text-align:center;"><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(w.ticker)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุด'}">${pinned ? '★' : '☆'}</button></td>
        <td style="white-space:nowrap;">${esc(w.date_screened)}</td><td><b>${esc(w.ticker)}</b>${liveHtml}</td>
        <td><span class="tag tag-blue">${esc(w.market)}</span></td><td style="max-width:300px;">${esc(w.criteria_summary)}</td>
        <td><b>${esc(w.score)}</b> <span class="tag ${/high/i.test(w.level) ? 'tag-green' : 'tag-gray'}">${esc(w.level)}</span></td>
        <td><span class="tag ${stTag(w.status)}">${esc(w.status)}</span></td>
        <td>${docBtn || '-'}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" style="text-align:center;color:var(--muted);">ไม่พบรายการ</td></tr>';
  } else {
    document.getElementById('watchlist-mobile').innerHTML = filtered.map(w => {
      const docBtn = renderDocLink(w.screen_doc_ref, '📄 เอกสารคัดกรอง');
      const pKey = getPinKey('watchlist', w);
      const pinned = isPinned(pKey);
      const liveHtml = renderLivePriceMeta(w);
      return `<div class="m-card${pinned ? ' is-pinned' : ''}" data-row-key="${esc(pKey)}">
        <div class="m-card-top"><div class="m-card-title">${esc(w.ticker)} <span class="tag tag-blue">${esc(w.market)}</span></div><div style="display:flex;gap:5px;align-items:center;flex-shrink:0;"><span class="tag ${stTag(w.status)}">${esc(w.status)}</span><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(w.ticker)}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุด'}">${pinned ? '★' : '☆'}</button></div></div>
        <div class="m-row"><span>คะแนน: <b>${esc(w.score)}</b> (${esc(w.level)})</span><span style="color:var(--muted);">${esc(w.date_screened)}</span></div>
        ${liveHtml}
        <div class="m-meta">${esc(w.criteria_summary)}</div>
        ${docBtn ? `<div class="m-actions">${docBtn}</div>` : ''}
      </div>`;
    }).join('') || '<div class="m-card" style="text-align:center;color:var(--muted);">ไม่พบรายการ</div>';
  }
}

function renderWatchlist() { renderWatchlistChrome(); renderWatchlistList(); }

/* ==================== RENDER NOTE ==================== */
function hashStr32(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function setNotionIndexData(raw, opts = {}) {
  NOTION_INDEX = normalizeNotionIndex(raw);
  projectBacklinksCache = null;
  try { localStorage.removeItem(SB_NOTION_CACHE_KEY); } catch (e) {}
  return NOTION_INDEX;
}

function loadCachedNotionIndex() {
  try { localStorage.removeItem(SB_NOTION_CACHE_KEY); } catch (e) {}
  return false;
}

function setNoteSource(val) {
  const next = val || '';
  state.note.source = (state.note.source === next && next !== '') ? '' : next;
  if (next === '' && (state.note.chip === '__PINNED__' || state.note.chip === '__NBLM__')) {
    state.note.chip = '';
  }
  if (state.note.source === 'drive') {
    state.note.collection = '';
    state.note.medCat = '';
  } else if (state.note.source === 'notion') {
    state.note.dest = '';
    const sel = document.getElementById('note-dest');
    if (sel) sel.value = '';
    if (state.note.chip === '__UNPROC__' || state.note.chip === '__NBLM__' || (state.note.chip && !state.note.chip.startsWith('__'))) {
      state.note.chip = '';
    }
  }
  state.note.page = 1;
  syncFilterDrawerUi('note');
  renderNoteChips();
  renderNoteList();
  triggerListRefreshAnim('note');
}

function setNoteCollection(val) {
  const next = val || '';
  state.note.collection = (state.note.collection === next && next !== '') ? '' : next;
  if (state.note.collection) {
    state.note.source = 'notion';
    state.note.dest = '';
    const sel = document.getElementById('note-dest');
    if (sel) sel.value = '';
    if (state.note.chip === '__UNPROC__' || (state.note.chip && !state.note.chip.startsWith('__'))) {
      state.note.chip = '';
    }
  }
  if (state.note.collection !== 'Medical knowledge') {
    state.note.medCat = '';
  }
  state.note.page = 1;
  syncFilterDrawerUi('note');
  renderNoteChips();
  renderNoteList();
  triggerListRefreshAnim('note');
}

function setNoteMedCat(val) {
  const next = val || '';
  state.note.medCat = (state.note.medCat === next && next !== '') ? '' : next;
  if (state.note.medCat) {
    state.note.source = 'notion';
    state.note.collection = 'Medical knowledge';
  }
  state.note.page = 1;
  syncFilterDrawerUi('note');
  renderNoteChips();
  renderNoteList();
  triggerListRefreshAnim('note');
}

function noteCollectionMatches(item, colFilter) {
  if (!colFilter) return true;
  if (item._src !== 'notion') return false;
  if (colFilter === 'Books & Courses') {
    return item.collection === 'Book Tracker' || item.collection === 'Online Course';
  }
  return item.collection === colFilter;
}

function renderNoteRediscovery() {
  const body = document.getElementById('note-rediscovery-body');
  const sub = document.getElementById('note-redisc-sub');
  if (!body) return;
  const notes = getUnifiedNotes();
  if (!notes.length) {
    body.innerHTML = '<div style="font-size:0.8rem;color:var(--muted);">ยังไม่มีโน้ตในคลัง</div>';
    return;
  }
  const todayIso = getTodayBangkokIso();
  const seedKey = `${todayIso}:${noteRediscoverySeed}`;
  const notionCount = notes.filter(n => n._src === 'notion').length;
  if (sub) {
    const scopeTxt = notionCount > 0 ? `Notion ${notionCount.toLocaleString()} + Drive ${(notes.length - notionCount).toLocaleString()}` : `${notes.length.toLocaleString()} ไฟล์`;
    sub.textContent = noteRediscoverySeed === 0
      ? `คัดทบทวนประจำวัน ${todayIso} (${scopeTxt})`
      : `ชุดสุ่มรอบที่ ${noteRediscoverySeed} (${scopeTxt})`;
  }

  const nowMs = Date.now();
  const activeNotion = [];
  const snoozedNotion = [];
  const activeDrive = [];
  const snoozedDrive = [];
  notes.forEach((n, i) => {
    const isNotion = n._src === 'notion';
    const hasTopic = !!(n.topic && String(n.topic).trim() && n.topic !== '-');
    const weight = isNotion
      ? ((n.collection === 'Medical knowledge' || n.collection === 'Book Tracker' || n.collection === 'Resource') ? 3.0 : 1.2)
      : (hasTopic ? 2.0 : 0.7);
    const bucket = isNotion
      ? (n.collection === 'Medical knowledge' ? 'med:' + (n.category || 'General') : 'col:' + (n.collection || 'Notion'))
      : 'drive:' + (n.links_to || 'inbox');
    const u = (hashStr32(`${seedKey}|${n.pinKey || n.title || ''}|${i}`) + 1) / 4294967297;
    const pKey = n.pinKey || getPinKey('note', n);
    const rKey = getRediscDoneKey(pKey);
    const snoozedAt = Number(doneMap[rKey] || 0);
    const isSnoozed = snoozedAt > 0 && (nowMs - snoozedAt) < REDISC_SNOOZE_MS;
    const reviewedToday = isSnoozed && getBangkokIsoFromTs(snoozedAt) === todayIso;
    const snoozedPriorDay = isSnoozed && !reviewedToday;
    const entry = { n, bucket, score: Math.pow(u, 1 / weight), snoozed: isSnoozed, reviewedToday, snoozedPriorDay, snoozedAt };
    if (isNotion) (snoozedPriorDay ? snoozedNotion : activeNotion).push(entry);
    else (snoozedPriorDay ? snoozedDrive : activeDrive).push(entry);
  });

  const reviewedCount = activeNotion.reduce((c, e) => c + (e.snoozed ? 1 : 0), 0)
    + activeDrive.reduce((c, e) => c + (e.snoozed ? 1 : 0), 0)
    + snoozedNotion.length + snoozedDrive.length;
  const resetBtn = document.getElementById('note-redisc-reset-btn');
  const snoozedCntEl = document.getElementById('note-redisc-snoozed-cnt');
  if (snoozedCntEl) snoozedCntEl.textContent = String(reviewedCount);
  if (resetBtn) resetBtn.classList.toggle('is-hidden', reviewedCount === 0);

  if (sub && reviewedCount > 0) {
    sub.textContent += ` • ทบทวนแล้ว ${reviewedCount}`;
  }

  activeNotion.sort((a, b) => b.score - a.score);
  activeDrive.sort((a, b) => b.score - a.score);
  snoozedNotion.sort((a, b) => a.snoozedAt - b.snoozedAt);
  snoozedDrive.sort((a, b) => a.snoozedAt - b.snoozedAt);

  const pickDistinct = (ranked, count, alreadyPicked) => {
    const out = [];
    if (count <= 0 || !ranked.length) return out;
    const usedBucket = new Set();
    for (const item of ranked) {
      if (out.length >= count) break;
      if (alreadyPicked.has(item.n) || usedBucket.has(item.bucket)) continue;
      out.push(item);
      alreadyPicked.add(item.n);
      usedBucket.add(item.bucket);
    }
    if (out.length < count) {
      for (const item of ranked) {
        if (out.length >= count) break;
        if (alreadyPicked.has(item.n)) continue;
        out.push(item);
        alreadyPicked.add(item.n);
      }
    }
    return out;
  };

  const hasAnyActive = activeNotion.length + activeDrive.length > 0;
  const hasAnyDrive = activeDrive.length + snoozedDrive.length > 0;
  const hasAnyNotion = activeNotion.length + snoozedNotion.length > 0;
  const notionQuota = hasAnyDrive ? 2 : 3;
  const driveQuota = hasAnyNotion ? Math.max(1, 3 - Math.min(activeNotion.length || (hasAnyActive ? 0 : snoozedNotion.length), notionQuota)) : 3;

  const pickedSet = new Set();
  const picked = [
    ...pickDistinct(activeNotion, notionQuota, pickedSet),
    ...pickDistinct(activeDrive, driveQuota, pickedSet)
  ];
  if (picked.length < 3) {
    picked.push(...pickDistinct(activeNotion, 3 - picked.length, pickedSet));
  }
  if (picked.length < 3) {
    picked.push(...pickDistinct(activeDrive, 3 - picked.length, pickedSet));
  }
  if (picked.length < 3) {
    const snoozedAll = [...snoozedNotion, ...snoozedDrive].sort((a, b) => a.snoozedAt - b.snoozedAt);
    picked.push(...pickDistinct(snoozedAll, 3 - picked.length, pickedSet));
  }

  body.innerHTML = picked.map(({ n, snoozed }) => {
    const isNotion = n._src === 'notion';
    const pKey = n.pinKey || getPinKey('note', n);
    const pinned = isPinned(pKey);
    const srcBadge = isNotion
      ? `<span class="tag tag-notion">📓 Notion</span>`
      : `<span class="tag tag-drive">📂 Drive</span>`;
    const destLabel = n.links_to || (isNotion ? (n.collection || n.category || '') : '');
    const catLabel = isNotion ? (n.collection === 'Medical knowledge' ? (n.category || 'Medical') : (n.collection || n.category || '')) : '';
    const summaryText = String(n.subtitle || n.topic || '').trim();
    const hasSummary = Boolean(summaryText && summaryText !== '-');
    return `<div class="redisc-card is-openable${isNotion ? ' is-notion' : ''}${snoozed ? ' is-reviewed' : ''}" data-card-detail-type="note" data-card-detail-key="${esc(pKey)}" role="button" tabindex="0" title="แตะเพื่อดูรายละเอียด / เพิ่มคำอธิบายย่อ">
      <div class="redisc-top">
        <div style="display:flex;gap:4px;align-items:center;min-width:0;flex-wrap:wrap;">
          ${srcBadge}
          ${catLabel ? `<span class="tag tag-gray">${esc(catLabel)}</span>` : ''}
          ${snoozed ? `<span class="tag tag-green">✓ ทบทวนแล้ว</span>` : ''}
        </div>
        <div class="redisc-top-acts">
          <button type="button" class="redisc-done-btn" data-redisc-snooze="${esc(pKey)}" data-redisc-label="${esc(n.title || '')}" aria-pressed="${snoozed ? 'true' : 'false'}" title="${snoozed ? 'ยกเลิกสถานะทบทวนแล้ว' : 'ทำเครื่องหมายทบทวนแล้ว (เปลี่ยนชุดใหม่พรุ่งนี้)'}" aria-label="${snoozed ? 'ยกเลิกสถานะทบทวนแล้ว' : 'ทำเครื่องหมายทบทวนแล้ว เปลี่ยนชุดใหม่พรุ่งนี้'}">✓</button>
          <button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(n.title || '')}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดโน้ต'}">${pinned ? '★' : '☆'}</button>
        </div>
      </div>
      <div class="redisc-title">${esc(n.title || 'Note')}</div>
      ${hasSummary ? `<div class="redisc-topic">${esc(summaryText)}</div>` : `<div class="redisc-topic is-empty">แตะเพื่อเพิ่มคำอธิบายย่อ...</div>`}
      ${destLabel ? `<div class="redisc-foot"><span class="note-dest-path">${esc(destLabel)}</span></div>` : ''}
    </div>`;
  }).join('');
}

function shuffleDailyNotes() {
  noteRediscoverySeed++;
  renderNoteRediscovery();
  showToast('🎲 สุ่มโน้ตทบทวนชุดใหม่แล้ว', 1600);
}

function renderNoteDestSelect() {
  const sel = document.getElementById('note-dest');
  if (!sel) return;
  const allNotes = getUnifiedNotes();
  const srcFilter = state.note.source || '';
  const counts = {};
  allNotes.forEach(n => {
    if (srcFilter && n._src !== srcFilter) return;
    const d = String(n.links_to || '').trim();
    if (d && d !== '-' && !/^https?:\/\//i.test(d)) counts[d] = (counts[d] || 0) + 1;
  });
  const sorted = Object.entries(counts).sort((a, b) => (b[1] - a[1]) || TH_COLLATOR.compare(a[0], b[0]));
  const cur = state.note.dest || '';
  const hasCur = !cur || sorted.some(([k]) => k === cur);
  sel.innerHTML = `<option value="">📁 ปลายทาง: ทั้งหมด</option>` +
    (!hasCur ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : '') +
    sorted.map(([k, c]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(k)} (${c})</option>`).join('');
  sel.value = cur;
  if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('note-dest');
}

function setNoteDest(val) {
  state.note.dest = val || '';
  const sel = document.getElementById('note-dest');
  if (sel && sel.value !== state.note.dest) sel.value = state.note.dest;
  if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('note-dest');
  state.note.page = 1;
  syncFilterDrawerUi('note');
  renderNoteChips();
  renderNoteList();
  triggerListRefreshAnim('note');
}

function onNoteDestChange() {
  const sel = document.getElementById('note-dest');
  setNoteDest(sel ? sel.value : '');
}

function renderNoteInboxBanner() {
  const el = document.getElementById('note-inbox-banner');
  if (!el) return;
  el.classList.add('is-hidden');
  el.innerHTML = '';
}

function getCurrentlyFilteredNblmNotes() {
  const q = (document.getElementById('note-search')?.value || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const dest = state.note.dest || '';
  return getNblmPendingNotes().filter(n => {
    if (dest && String(n.links_to || '').trim() !== dest) return false;
    if (tokens.length && !tokens.every(tk => (n._q || '').includes(tk))) return false;
    return true;
  });
}

function renderNoteNblmBar(allPending, filteredPending) {
  const bar = document.getElementById('note-nblm-bar');
  if (!bar) return;
  if (state.note.chip !== '__NBLM__') {
    bar.classList.add('is-hidden');
    bar.innerHTML = '';
    return;
  }
  const byCat = {};
  (allPending || []).forEach(n => {
    const cat = String(n.links_to || '').trim() || 'Other';
    byCat[cat] = (byCat[cat] || 0) + 1;
  });
  const sortedCats = Object.entries(byCat).sort((a, b) => (b[1] - a[1]) || TH_COLLATOR.compare(a[0], b[0]));
  const curDest = state.note.dest || '';
  const nblmUrl = safeUrl(typeof NOTEBOOKLM_URL !== 'undefined' ? NOTEBOOKLM_URL : 'https://notebooklm.google.com/');
  const fCount = Array.isArray(filteredPending) ? filteredPending.length : 0;
  const catPills = sortedCats.map(([cat, cnt]) => {
    const active = curDest === cat;
    return `<button type="button" class="chip${active ? ' active' : ''}" aria-pressed="${active ? 'true' : 'false'}" data-nblm-dest="${esc(cat)}">${esc(cat)} (${cnt})</button>`;
  }).join('');
  bar.innerHTML = `
    <div class="note-nblm-bar-top">
      <div class="note-nblm-bar-title">🧠 คิว PDF ใหม่รอเพิ่มเข้า NotebookLM (${(allPending || []).length} ไฟล์ / 30 วันล่าสุด)</div>
      <div class="note-nblm-bar-acts">
        ${nblmUrl ? `<a class="btn-sm" href="${esc(nblmUrl)}" target="_blank" rel="noopener noreferrer">↗ เปิด NotebookLM</a>` : ''}
        ${fCount > 0 ? `<button type="button" class="btn-sm primary" data-nblm-bulk="1">✓ มาร์คว่าเข้า NotebookLM แล้ว (${fCount})</button>` : ''}
      </div>
    </div>
    ${catPills ? `<div class="note-nblm-cats">${catPills}</div>` : '<div class="note-inbox-banner-sub">✨ ไม่มีไฟล์ PDF ใหม่รอเพิ่มเข้า NotebookLM</div>'}
  `;
  bar.classList.remove('is-hidden');
}

function renderNoteChrome() {
  const driveNotes = DB.note_inbox || [];
  const notionItems = (NOTION_INDEX && Array.isArray(NOTION_INDEX.items)) ? NOTION_INDEX.items : [];
  const totalCount = driveNotes.length + notionItems.length;
  const nblmPendingCnt = (typeof getNblmPendingNotes === 'function') ? getNblmPendingNotes().length : 0;
  const refUpdatedShort = (_fbRefIndex && _fbRefIndex.generated_at) ? String(_fbRefIndex.generated_at).slice(0, 10) : '';

  const medCnt = notionItems.filter(n => n.collection === 'Medical knowledge').length;
  const resCnt = notionItems.filter(n => n.collection === 'Resource').length;
  const bookCourseCnt = notionItems.filter(n => n.collection === 'Book Tracker' || n.collection === 'Online Course').length;

  const catSet = new Set();
  driveNotes.forEach(n => { if (n.links_to && n.links_to !== '-') catSet.add('d:' + n.links_to); });
  notionItems.forEach(n => { if (n.category) catSet.add('n:' + n.category); });

  const notionUpdatedShort = (NOTION_INDEX && NOTION_INDEX.generated_at) ? NOTION_INDEX.generated_at.slice(0, 10) : '';
  const kpiEl = document.getElementById('kpi-note');
  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="kpi-card blue"><div class="kpi-left"><div class="label">คลังโน้ต &amp; ความรู้</div><div class="value">${totalCount.toLocaleString()} รายการ</div><div class="sub">05_Reference ${driveNotes.length.toLocaleString()} • Notion ${notionItems.length.toLocaleString()}</div></div><div class="kpi-viz">${svgBars('#0369a1')}</div></div>
      <div class="kpi-card indigo"><div class="kpi-left"><div class="label">Notion Knowledge</div><div class="value">${notionItems.length.toLocaleString()} หน้า</div><div class="sub">${notionItems.length ? `Med ${medCnt} • Res ${resCnt} • Book/Course ${bookCourseCnt}` : 'รอซิงก์จาก GitHub Actions'}</div></div></div>
      <div class="kpi-card teal"><div class="kpi-left"><div class="label">05_Reference (Drive)</div><div class="value">${driveNotes.length.toLocaleString()} ไฟล์</div><div class="sub">${nblmPendingCnt > 0 ? `🧠 รอเข้า NotebookLM ${nblmPendingCnt} ไฟล์` : (refUpdatedShort ? `อัปเดต ${esc(refUpdatedShort)}` : 'สแกนอัตโนมัติ')}</div></div></div>
      <div class="kpi-card amber"><div class="kpi-left"><div class="label">หมวดหมู่ทั้งหมด</div><div class="value">${catSet.size} หมวด</div><div class="sub">${notionUpdatedShort ? `Notion ล่าสุด ${esc(notionUpdatedShort)}` : 'เชื่อม Drive + Notion'}</div></div></div>
    `;
  }
  renderNoteInboxBanner();
  renderNoteRediscovery();
  renderNoteChips();
  animateKpiContainer('kpi-note');
}

function getOrderedMedicalSpecialties(notionItems) {
  const counts = {};
  notionItems.forEach(it => {
    if (it.collection !== 'Medical knowledge') return;
    const cat = String(it.category || 'General').trim() || 'General';
    counts[cat] = (counts[cat] || 0) + 1;
  });
  const orderIdx = new Map(MEDICAL_SPECIALTY_ORDER.map((name, i) => [name.toLowerCase(), i]));
  return Object.entries(counts).sort((a, b) => {
    const ia = orderIdx.has(a[0].toLowerCase()) ? orderIdx.get(a[0].toLowerCase()) : 999;
    const ib = orderIdx.has(b[0].toLowerCase()) ? orderIdx.get(b[0].toLowerCase()) : 999;
    if (ia !== ib) return ia - ib;
    return TH_COLLATOR.compare(a[0], b[0]);
  });
}

function renderNoteChips() {
  const driveNotes = DB.note_inbox || [];
  const notionItems = (NOTION_INDEX && Array.isArray(NOTION_INDEX.items)) ? NOTION_INDEX.items : [];
  const unified = getUnifiedNotes();
  const pinCnt = countPinnedIn('note', unified);
  const nblmPendingCnt = (typeof getNblmPendingNotes === 'function') ? getNblmPendingNotes(unified).length : 0;

  const srcEl = document.getElementById('note-source-chips');
  if (srcEl) {
    const srcItems = [
      { kind: 'src', val: '', label: `ทั้งหมด (${unified.length})`, active: !state.note.source && !state.note.chip },
      { kind: 'src', val: 'notion', label: `📓 Notion (${notionItems.length})`, active: state.note.source === 'notion' },
      { kind: 'src', val: 'drive', label: `📂 Drive (${driveNotes.length})`, active: state.note.source === 'drive' }
    ];
    if (nblmPendingCnt > 0 || state.note.chip === '__NBLM__') {
      srcItems.push({ kind: 'chip', val: '__NBLM__', label: `🧠 รอเข้า NotebookLM (${nblmPendingCnt})`, active: state.note.chip === '__NBLM__' });
    }
    if (pinCnt > 0 || state.note.chip === '__PINNED__') {
      srcItems.push({ kind: 'chip', val: '__PINNED__', label: `⭐ ปักหมุด (${pinCnt})`, active: state.note.chip === '__PINNED__' });
    }
    srcEl.innerHTML = srcItems.map(it => it.kind === 'src'
      ? `<button type="button" class="chip ${it.active ? 'active' : ''}" aria-pressed="${it.active ? 'true' : 'false'}" data-note-source="${esc(it.val)}">${esc(it.label)}</button>`
      : `<button type="button" class="chip ${it.active ? 'active' : ''}" aria-pressed="${it.active ? 'true' : 'false'}" data-chip-tab="note" data-chip="${esc(it.val)}">${esc(it.label)}</button>`
    ).join('');
  }
  renderNoteDestSelect();
}

function renderNoteList() {
  const allNotes = getUnifiedNotes();
  const q = (document.getElementById('note-search')?.value || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const srcFilter = state.note.source || '';
  const chip = state.note.chip || '';
  const dest = state.note.dest || '';
  const hasNblmFn = typeof isNblmPending === 'function';

  let filtered = allNotes.filter(n => {
    if (srcFilter && n._src !== srcFilter) return false;
    if (chip === '__PINNED__' && !isPinned(n.pinKey || getPinKey('note', n))) return false;
    if (chip === '__NBLM__' && !(hasNblmFn && isNblmPending(n))) return false;
    if (dest && String(n.links_to || '').trim() !== dest) return false;
    if (tokens.length && !tokens.every(tk => (n._q || '').includes(tk))) return false;
    return true;
  });

  if (chip === '__NBLM__' && hasNblmFn) {
    renderNoteNblmBar(getNblmPendingNotes(allNotes), filtered);
  } else {
    renderNoteNblmBar([], []);
  }

  const sortKey = state.note.sortKey === 'source_file' ? 'title'
    : (state.note.sortKey === 'links_to' ? 'category'
    : (state.note.sortKey === 'origin' ? 'source' : state.note.sortKey));
  filtered = sortRows(filtered, sortKey, state.note.sortDir);
  filtered = floatPinned(filtered, 'note');
  updateFilterCount('note', filtered.length, allNotes.length);

  const ps = state.note.pageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / ps));
  const pg = Math.min(Math.max(1, state.note.page), totalPages);
  state.note.page = pg;
  const slice = filtered.slice((pg - 1) * ps, pg * ps);

  if (!isMobileMode()) {
    renderSortableThead('note', [
      { key: '', label: '⭐' },
      { key: 'title', label: 'ชื่อไฟล์ & รายละเอียดย่อ' },
      { key: 'category', label: 'ที่อยู่ปลายทาง' }
    ]);
    document.getElementById('note-tbody').innerHTML = slice.map(n => {
      const isNotion = n._src === 'notion';
      const pKey = n.pinKey || getPinKey('note', n);
      const pinned = isPinned(pKey);
      const nblmPending = hasNblmFn && isNblmPending(n);
      const openUrl = safeUrl(n.url);
      const titleHtml = openUrl
        ? `<a class="note-card-link" href="${esc(openUrl)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>`
        : `<b>${esc(n.title)}</b>`;
      const rawSub = String(isNotion ? n.subtitle : n.topic || '').trim();
      const summaryText = (rawSub && rawSub !== '-' && rawSub !== n.title) ? rawSub : '';
      const destText = String(n.links_to || (isNotion ? (n.category || n.collection) : '') || '').trim();
      return `<tr data-row-key="${esc(pKey)}" data-card-detail-type="note" data-card-detail-key="${esc(pKey)}" class="is-clickable${pinned ? ' is-pinned' : ''}">
        <td style="text-align:center;"><button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(n.title || '')}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดโน้ต'}">${pinned ? '★' : '☆'}</button></td>
        <td style="max-width:420px;overflow-wrap:anywhere;"><div>${titleHtml}</div>${summaryText ? `<div class="note-row-sub">${esc(summaryText)}</div>` : ''}</td>
        <td style="max-width:260px;"><div class="note-dest-line"><span class="tag ${isNotion ? 'tag-notion' : 'tag-drive'}">${isNotion ? '📓 Notion' : '📂 Drive'}</span>${destText ? `<span class="note-dest-path">${esc(destText)}</span>` : ''}${nblmPending ? `<span class="tag tag-nblm">🧠 รอ NBLM</span>` : ''}</div></td>
      </tr>`;
    }).join('') || '<tr><td colspan="3" style="text-align:center;color:var(--muted);">ไม่พบรายการที่ตรงเงื่อนไข</td></tr>';
  } else {
    document.getElementById('note-mobile').innerHTML = slice.map(n => {
      const isNotion = n._src === 'notion';
      const pKey = n.pinKey || getPinKey('note', n);
      const pinned = isPinned(pKey);
      const nblmPending = hasNblmFn && isNblmPending(n);
      const rawSub = String(isNotion ? n.subtitle : n.topic || '').trim();
      const summaryText = (rawSub && rawSub !== '-' && rawSub !== n.title) ? rawSub : '';
      const destText = String(n.links_to || (isNotion ? (n.category || n.collection) : '') || '').trim();
      return `<div class="m-card note-card is-openable${isNotion ? ' is-notion' : ''}${pinned ? ' is-pinned' : ''}" data-row-key="${esc(pKey)}" data-card-detail-type="note" data-card-detail-key="${esc(pKey)}" role="button" tabindex="0" title="แตะเพื่อดูรายละเอียด / เพิ่มคำอธิบายย่อ">
        <div class="m-card-top">
          <div class="m-card-title note-wrap">${esc(n.title)}</div>
          <button type="button" class="pin-btn" data-pin-key="${esc(pKey)}" data-pin-label="${esc(n.title || '')}" aria-pressed="${pinned ? 'true' : 'false'}" aria-label="${pinned ? 'ถอนหมุด' : 'ปักหมุดโน้ต'}">${pinned ? '★' : '☆'}</button>
        </div>
        ${summaryText ? `<div class="m-meta note-wrap note-summary">${esc(summaryText)}</div>` : ''}
        <div class="note-dest-line">
          <span class="tag ${isNotion ? 'tag-notion' : 'tag-drive'}">${isNotion ? '📓 Notion' : '📂 Drive'}</span>
          ${destText ? `<span class="note-dest-path">${esc(destText)}</span>` : ''}
          ${nblmPending ? `<span class="tag tag-nblm">🧠 รอ NBLM</span>` : ''}
        </div>
      </div>`;
    }).join('') || '<div class="m-card" style="text-align:center;color:var(--muted);">ไม่พบรายการที่ตรงเงื่อนไข</div>';
  }

  document.getElementById('note-pag').innerHTML = `
    <span>แสดง ${(pg - 1) * ps + (slice.length ? 1 : 0)}–${(pg - 1) * ps + slice.length} จาก ${filtered.length} รายการ</span>
    <div class="pag-controls">
      <button type="button" class="btn-sm" ${pg <= 1 ? 'disabled' : ''} data-page-tab="note" data-page-dir="-1">◀ ก่อนหน้า</button>
      <span class="pag-page">หน้า ${pg} / ${totalPages}</span>
      <button type="button" class="btn-sm" ${pg >= totalPages ? 'disabled' : ''} data-page-tab="note" data-page-dir="1">ถัดไป ▶</button>
    </div>
  `;
}

function renderNote() { renderNoteChrome(); renderNoteList(); }

/* ==================== RENDER TODAY / ACTION CENTER ==================== */
function toggleTodayShowDone() {
  todayShowDone = !todayShowDone;
  renderToday();
}

function computeTodayData() {
  const todayIso = getTodayBangkokIso();
  const briefLogs = DB.brief_log || [];
  const briefMap = {};
  briefLogs.forEach(b => { if (b.date) briefMap[b.date] = b; });

  const sched = findWeeklySchedule();
  const matchedSched = sched.find(r => r.date === todayIso) || null;
  let todayRow = null;
  let isTodayExact = false;
  if (matchedSched) {
    todayRow = Object.assign({ date: matchedSched.date, day_label: matchedSched.day_label }, resolveWeeklyRow(matchedSched, briefMap));
    isTodayExact = true;
  } else {
    const latestLog = briefLogs.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    if (latestLog) {
      const amVol = num(latestLog.am_volume ?? latestLog.am_vol);
      const pmVol = num(latestLog.pm_volume ?? latestLog.pm_vol);
      const otVol = num(latestLog.ot_volume ?? latestLog.ot_vol);
      todayRow = {
        date: latestLog.date,
        day_label: latestLog.date,
        amWork: latestLog.am_work || '-',
        amVol,
        pmWork: latestLog.pm_work || '-',
        pmVol,
        overtime: latestLog.overtime || 'ไม่มี',
        otVol,
        total: amVol + pmVol + otVol,
        hw: String(latestLog.home_ward).toUpperCase() === 'Y',
        pal: String(latestLog.palliative).toUpperCase() === 'Y',
        note: [latestLog.issue, latestLog.action].filter(Boolean).join(' • ') || '-'
      };
    }
  }

  const mails = findMailList();
  const actionMails = mails.filter(m => /action|ดำเนินการ/i.test(m.category || ''));
  const openActionMails = actionMails.filter(m => !isDone(getMailDoneKey(m)));
  const doneActionMails = actionMails.filter(m => isDone(getMailDoneKey(m)));

  const projs = DB.project_board || [];
  const alertProjects = projs.filter(p => {
    if (/done|complete|drop|cancel/i.test(p.phase)) return false;
    const overdue = /^\d{4}-\d{2}-\d{2}$/.test(String(p.due || '')) && p.due < todayIso;
    const blocked = !isEmptyPlaceholder(p.blocker);
    return overdue || blocked;
  }).map(p => ({
    proj: p,
    overdue: /^\d{4}-\d{2}-\d{2}$/.test(String(p.due || '')) && p.due < todayIso,
    blocked: !isEmptyPlaceholder(p.blocker)
  })).sort((a, b) => {
    const dueOf = p => /^\d{4}-\d{2}-\d{2}$/.test(String(p.due || '')) ? String(p.due) : '9999-99-99';
    return (b.overdue - a.overdue) || dueOf(a.proj).localeCompare(dueOf(b.proj));
  });

  const stocks = DB.stock_master || [];
  const dueStocks = stocks.filter(s => /^\d{4}-\d{2}-\d{2}$/.test(String(s.review_next || '')) && s.review_next <= todayIso)
    .sort((a, b) => String(a.review_next).localeCompare(String(b.review_next)));
  const entryStocks = stocks.map(s => ({ s, v: computeStockValuation(s) }))
    .filter(x => x.v && (x.v.entryStatus === 'in' || x.v.entryStatus === 'below'))
    .sort((a, b) => (b.v.isLive - a.v.isLive) || ((b.v.upsidePct ?? -999) - (a.v.upsidePct ?? -999)));
  const priceSync = DB.metadata?.sync?.price_sync || null;
  const priceFailedCount = Number(priceSync?.failed || 0);

  const w3 = findWeekly3x3();
  const w3Week = w3?.week || w3?.week_code || DB.weekly_meta?.week_code || DB.metadata?.current_week || 'cur';
  const rawActions = w3 ? (w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || []) : [];
  const nextActions3x3 = (Array.isArray(rawActions) ? rawActions : []).map((item, idx) => {
    const key = get3x3DoneKey(w3Week, item, idx);
    return { item, idx, key, done: isDone(key), label: typeof item === 'string' ? item : (item?.title || item?.desc || '') };
  });
  const open3x3Actions = nextActions3x3.filter(a => !a.done);
  const done3x3Actions = nextActions3x3.filter(a => a.done);

  const notes = DB.note_inbox || [];
  const unprocessedNotes = notes.filter(n => String(n.processed).toUpperCase() !== 'Y');
  const inboxPendingCount = Number(DB.metadata?.inbox_pending?.count || 0);

  const pinnedItems = resolvePinnedItems();
  const urgentCount = openActionMails.length + alertProjects.length + dueStocks.length + open3x3Actions.length + unprocessedNotes.length + priceFailedCount;

  return {
    todayIso, todayRow, isTodayExact,
    actionMails, openActionMails, doneActionMails,
    alertProjects, dueStocks, entryStocks, priceSync, priceFailedCount,
    w3Week, nextActions3x3, open3x3Actions, done3x3Actions,
    unprocessedNotes, inboxPendingCount, pinnedItems, urgentCount
  };
}

function renderToday() {
  const d = computeTodayData();
  const wkDocUrl = safeUrl(DB.metadata?.current_week_doc_url || DB.weekly_meta?.doc_url || DB.weekly_doc_url || '');
  const kpiEl = document.getElementById('kpi-today');
  const contentEl = document.getElementById('today-content');
  if (!kpiEl || !contentEl) return;

  const doneTotal = d.doneActionMails.length + d.done3x3Actions.length;
  const openQuick = d.openActionMails.length + d.open3x3Actions.length;
  const alertsTotal = d.alertProjects.length + d.dueStocks.length;

  kpiEl.innerHTML = `
    <div class="kpi-card blue is-clickable" data-tab="clinic">
      <div class="kpi-left"><div class="label">${d.isTodayExact ? 'ยอดตรวจวันนี้' : 'ยอดวันล่าสุด'}</div><div class="value">${d.todayRow ? d.todayRow.total.toLocaleString() : '0'} ราย</div><div class="sub">${d.todayRow ? (d.isTodayExact ? `เช้า ${d.todayRow.amVol} • บ่าย ${d.todayRow.pmVol}${d.todayRow.otVol ? ' • OT ' + d.todayRow.otVol : ''}` : `บันทึก ${esc(d.todayRow.date)}`) : 'ยังไม่มีตารางวันนี้'}</div></div>
      <div class="kpi-viz">${svgBars('#0369a1')}</div>
    </div>
    <div class="kpi-card ${openQuick > 0 ? 'red' : 'teal'} is-clickable" data-tab="mail">
      <div class="kpi-left"><div class="label">ต้องจัดการด่วน</div><div class="value">${openQuick} รายการ</div><div class="sub">${doneTotal > 0 ? `ติ๊กเสร็จแล้ว ${doneTotal} รายการ` : `เมล ${d.openActionMails.length} • 3x3 ${d.open3x3Actions.length}`}</div></div>
    </div>
    <div class="kpi-card ${alertsTotal > 0 ? 'amber' : 'teal'} is-clickable" data-tab="system">
      <div class="kpi-left"><div class="label">เตือนระบบ &amp; หุ้น</div><div class="value">${alertsTotal} รายการ</div><div class="sub">โครงการ ${d.alertProjects.length} • หุ้นถึงรอบ ${d.dueStocks.length}</div></div>
      <div class="kpi-viz">${svgWave('#d97706')}</div>
    </div>
    <div class="kpi-card teal">
      <div class="kpi-left"><div class="label">รายการปักหมุด</div><div class="value">${d.pinnedItems.length} รายการ</div><div class="sub">คลิก ⭐ เพื่อปักหมุดด่วน</div></div>
    </div>
  `;
  animateKpiContainer('kpi-today');

  // Schedule card HTML
  const editTodayDate = d.todayRow?.date || d.todayIso;
  let schedHtml = '';
  if (d.todayRow) {
    schedHtml = `
      <div class="today-schedule-grid">
        <div class="today-shift-box is-clickable" role="button" tabindex="0" data-card-detail-type="clinic" data-card-detail-key="${esc(editTodayDate)}" title="แตะเพื่อดูรายละเอียดและแก้ไข">
          <div class="today-shift-head"><span>🌅 ช่วงเช้า</span><span class="vol-badge">${d.todayRow.amVol}</span></div>
          <div class="today-shift-val">${esc(d.todayRow.amWork)}</div>
        </div>
        <div class="today-shift-box is-clickable" role="button" tabindex="0" data-card-detail-type="clinic" data-card-detail-key="${esc(editTodayDate)}" title="แตะเพื่อดูรายละเอียดและแก้ไข">
          <div class="today-shift-head"><span>🌇 ช่วงบ่าย</span><span class="vol-badge">${d.todayRow.pmVol}</span></div>
          <div class="today-shift-val">${esc(d.todayRow.pmWork)}</div>
        </div>
        <div class="today-shift-box is-clickable" role="button" tabindex="0" data-card-detail-type="clinic" data-card-detail-key="${esc(editTodayDate)}" title="แตะเพื่อดูรายละเอียดและแก้ไข">
          <div class="today-shift-head"><span>🌙 นอกเวลา</span><span class="vol-badge">${d.todayRow.otVol}</span></div>
          <div class="today-shift-val">${esc(d.todayRow.overtime || 'ไม่มี')}</div>
        </div>
      </div>
      ${(d.todayRow.hw || d.todayRow.pal) ? `<div style="margin-top:7px;display:flex;gap:5px;flex-wrap:wrap;">${d.todayRow.hw ? '<span class="tag tag-green">🏠 Home Ward</span>' : ''}${d.todayRow.pal ? '<span class="tag tag-blue">🕊️ Palliative</span>' : ''}</div>` : ''}
      ${d.todayRow.note && d.todayRow.note !== '-' ? `<div class="today-note-box">💡 ${esc(d.todayRow.note)}</div>` : ''}
    `;
  } else {
    schedHtml = `<p style="font-size:0.82rem;color:var(--muted);">ยังไม่มีข้อมูลตารางงานวันนี้ในระบบ</p>`;
  }

  // Action center sections
  const sections = [];
  const mailList = todayShowDone ? d.actionMails : d.openActionMails;
  if (mailList.length) {
    sections.push(`<div class="today-section">
      <div class="today-section-head"><span>📧 อีเมลต้องดำเนินการ (${d.openActionMails.length} ค้าง)</span><div style="display:flex;gap:5px;flex-wrap:wrap;">${d.openActionMails.length > 0 ? `<button type="button" class="btn-sm read-all" onclick="markTodayActionMailsReadAll()">✓ อ่านทั้งหมด (${d.openActionMails.length})</button>` : ''}<button type="button" class="btn-sm" data-tab="mail">ดูทั้งหมด</button></div></div>
      <div class="action-list">${mailList.map(m => {
        const dKey = getMailDoneKey(m);
        const done = isDone(dKey);
        const url = getGmailUrl(m);
        const snp = m.snippet || m.summary || '';
        return `<div class="action-row${done ? ' is-done' : ''}">
          <button type="button" class="done-btn" data-done-key="${esc(dKey)}" data-done-label="${esc(m.subject || m.sender || '')}" aria-pressed="${done ? 'true' : 'false'}" aria-label="${done ? 'ยกเลิกจัดการแล้ว' : 'ทำเครื่องหมายจัดการแล้ว'}">✓</button>
          <div class="action-body">
            <div class="action-title">${esc(m.subject || '(ไม่มีหัวข้อ)')}</div>
            <div class="action-meta">${esc(m.sender || '-')} • ${esc([m.date, m.time].filter(Boolean).join(' '))}${snp ? ' — ' + esc(snp) : ''}</div>
          </div>
          <div class="action-acts"><a class="btn-sm gmail" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-gmail-link="1">✉️ เปิด</a></div>
        </div>`;
      }).join('')}</div>
    </div>`);
  }

  const actList = todayShowDone ? d.nextActions3x3 : d.open3x3Actions;
  if (actList.length) {
    sections.push(`<div class="today-section">
      <div class="today-section-head"><span>🔵 3 Next Actions — ${esc(d.w3Week)} (${d.open3x3Actions.length} ค้าง)</span></div>
      <div class="action-list">${actList.map(a => `<div class="action-row is-clickable${a.done ? ' is-done' : ''}" role="button" tabindex="0" data-card-detail-type="3x3_action" data-card-detail-key="${a.idx}" title="แตะเพื่อดูรายละเอียดและแก้ไข">
        <button type="button" class="done-btn" data-done-key="${esc(a.key)}" data-done-label="${esc(a.label)}" aria-pressed="${a.done ? 'true' : 'false'}" aria-label="${a.done ? 'ยกเลิกเสร็จสิ้น' : 'ทำเครื่องหมายเสร็จสิ้น'}">✓</button>
        <div class="action-body"><div class="action-title is-rich">${format3x3Item(a.item)}</div></div>
      </div>`).join('')}</div>
    </div>`);
  }

  if (d.alertProjects.length) {
    sections.push(`<div class="today-section">
      <div class="today-section-head"><span>🚀 โครงการเลยกำหนด / ติด Blocker (${d.alertProjects.length})</span><button type="button" class="btn-sm" data-tab="system">ดู Board</button></div>
      <div class="action-list">${d.alertProjects.map(({ proj: p, overdue, blocked }) => `<div class="action-row is-clickable" role="button" tabindex="0" data-card-detail-type="system" data-card-detail-key="${esc(p.proj_id)}" title="แตะเพื่อดูรายละเอียดและแก้ไข">
        <div class="action-body">
          <div class="action-title"><span class="tag tag-blue">${esc(p.proj_id)}</span> ${esc(p.name)}${overdue ? '<span class="overdue-badge">เลยกำหนด</span>' : ''}</div>
          <div class="action-meta">${blocked ? `<span class="danger-text">⚠️ ${esc(p.blocker)}</span> • ` : ''}Due: ${esc(p.due || '-')} • ${esc(p.phase || '-')}</div>
        </div>
      </div>`).join('')}</div>
    </div>`);
  }

  if (d.priceFailedCount > 0 && d.priceSync) {
    const failedList = Array.isArray(d.priceSync.failed_items) ? d.priceSync.failed_items : [];
    sections.push(`<div class="today-section">
      <div class="today-section-head"><span>⚠️ ซิงก์ราคาสินทรัพย์ไม่สำเร็จ (${d.priceFailedCount})</span><button type="button" class="btn-sm" onclick="openSyncDialog()">ดูรายละเอียด</button></div>
      <div class="action-list">${failedList.slice(0, 6).map(f => `<div class="action-row" style="border-color:rgba(217,119,6,0.38);background:var(--sync-stale-bg);">
        <div class="action-body">
          <div class="action-title">${esc(f.ticker)} <span class="tag tag-gray">${esc(f.market || '-')}</span></div>
          <div class="action-meta">${esc(f.error || 'ดึงราคาไม่สำเร็จ')}${Array.isArray(f.tried) && f.tried.length ? ` • ลองแล้ว: ${esc(f.tried.join(', '))}` : ''}</div>
        </div>
        <div class="action-acts"><button type="button" class="btn-sm" data-refresh-prices="1">🔄 ลองใหม่</button></div>
      </div>`).join('')}</div>
    </div>`);
  }

  if (d.entryStocks.length) {
    sections.push(`<div class="today-section">
      <div class="today-section-head"><span>🎯 หุ้นเข้า Entry Zone (${d.entryStocks.length})</span><button type="button" class="btn-sm" data-tab="stock">ดูใน Stock</button></div>
      <div class="action-list">${d.entryStocks.slice(0, 6).map(({ s, v }) => {
        const pxLabel = v.isLive
          ? `${esc(formatLivePrice(s.price_live, s.price_live_currency))} <span class="live-pill ${v.isStale ? 'is-stale' : 'is-live'}">${v.isStale ? 'STALE' : 'LIVE'}</span>`
          : esc(s.price_then || '-');
        const upLabel = v.upsidePct !== null ? ` • FV ${v.upsidePct >= 0 ? '+' : ''}${v.upsidePct.toFixed(1)}%` : '';
        const pKey = getPinKey('stock', s);
        return `<div class="action-row is-clickable" role="button" tabindex="0" data-card-detail-type="stock" data-card-detail-key="${esc(pKey)}" title="แตะเพื่อดูรายละเอียด">
          <div class="action-body">
            <div class="action-title">${esc(s.ticker)} <span class="tag tag-blue">${esc(s.market)}</span> <span class="val-pill is-entry">🎯 ${v.entryStatus === 'below' ? 'ต่ำกว่า Entry' : 'In Entry'}</span></div>
            <div class="action-meta">${v.isLive ? 'ราคาล่าสุด' : 'ราคาเดิม'}: ${pxLabel}${upLabel} • Entry: ${esc(s.entry_zone || '-')}</div>
          </div>
        </div>`;
      }).join('')}</div>
    </div>`);
  }

  if (d.dueStocks.length) {
    sections.push(`<div class="today-section">
      <div class="today-section-head"><span>📈 หุ้นถึงรอบทบทวน (${d.dueStocks.length})</span><button type="button" class="btn-sm" data-tab="stock">ดูทั้งหมด</button></div>
      <div class="action-list">${d.dueStocks.slice(0, 8).map(s => {
        const pKey = getPinKey('stock', s);
        return `<div class="action-row is-clickable" role="button" tabindex="0" data-card-detail-type="stock" data-card-detail-key="${esc(pKey)}" title="แตะเพื่อดูรายละเอียด">
          <div class="action-body">
            <div class="action-title">${esc(s.ticker)} <span class="tag tag-blue">${esc(s.market)}</span> <span class="overdue-badge">ถึงรอบ</span></div>
            <div class="action-meta">Review: ${esc(s.review_next)} • Verdict: ${esc((s.verdict || '-').toUpperCase())} • FV: ${esc(s.fair_value || '-')}</div>
          </div>
        </div>`;
      }).join('')}${d.dueStocks.length > 8 ? `<div class="action-meta" style="text-align:center;">+ อีก ${d.dueStocks.length - 8} ตัวในแท็บ Stock</div>` : ''}</div>
    </div>`);
  }

  const actionBodyHtml = sections.length
    ? sections.join('')
    : `<div class="inbox-zero-box"><strong>✨ Inbox Zero! ไม่มีงานด่วนค้าง</strong><span>ทุกรายการสำคัญจัดการเรียบร้อยแล้ว วันนี้โฟกัสงานหลักได้เต็มที่ค่ะ</span></div>`;

  // Pinned card HTML
  const pinnedHtml = d.pinnedItems.length
    ? `<div class="pin-grid">${d.pinnedItems.map(p => {
        return `<div class="pin-row">
          <span aria-hidden="true">${p.ico}</span>
          <button type="button" class="pin-row-body" data-jump-tab="${esc(p.tab)}" data-jump-q="${esc(p.query)}" data-jump-key="${esc(p.rowKey)}">
            <div class="pin-row-title">${esc(p.title)}</div>
            <div class="pin-row-sub">${esc(p.sub)}</div>
          </button>
          <button type="button" class="pin-btn" data-pin-key="${esc(p.key)}" data-pin-label="${esc(p.title)}" aria-pressed="true" aria-label="ถอนหมุด">★</button>
        </div>`;
      }).join('')}</div>`
    : `<p style="font-size:0.8rem;color:var(--muted);line-height:1.5;">ยังไม่มีรายการปักหมุด แตะไอคอน <b>☆</b> ในแท็บ <b>System</b>, <b>Stock</b>, <b>Watchlist</b> หรือ <b>Notes</b> เพื่อปักหมุดมาไว้ตรงนี้ได้ค่ะ</p>`;

  contentEl.innerHTML = `
    <div class="today-grid">
      <div class="card today-span-full">
        <div class="card-header">
          <div>
            <h2 class="card-title">📅 ${d.isTodayExact ? 'ภารกิจคลินิกวันนี้' : 'บันทึกงานวันล่าสุด'} ${d.todayRow ? `(${esc(formatDayLabel(d.todayRow.day_label || d.todayRow.date))})` : ''}</h2>
            ${d.isTodayExact ? '' : '<div class="card-sub">วันนี้ยังไม่มีรายการในตารางสัปดาห์ — แสดงวันล่าสุดแทน</div>'}
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="btn-sm" data-tab="clinic">🏥 ดูตารางสัปดาห์</button>
          </div>
        </div>
        ${schedHtml}
      </div>
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">⚡ ศูนย์จัดการด่วน (Action Center)</h2>
          </div>
          ${doneTotal > 0 ? `<button type="button" class="btn-sm" onclick="toggleTodayShowDone()">${todayShowDone ? 'ซ่อนที่เสร็จแล้ว' : `แสดงที่เสร็จแล้ว (${doneTotal})`}</button>` : ''}
        </div>
        ${actionBodyHtml}
      </div>
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">⭐ รายการที่ปักหมุดไว้ (Pinned)</h2>
          </div>
        </div>
        ${pinnedHtml}
      </div>
    </div>
  `;
}

/* ==================== LAZY TAB RENDERING ==================== */
function renderTabChips(tab) {
  if (tab === 'clinic') renderClinicChips();
  else if (tab === 'system') renderSystemChips();
  else if (tab === 'stock') renderStockChips();
  else if (tab === 'mail') renderMailChips();
  else if (tab === 'watchlist') renderWatchlistChips();
  else if (tab === 'note') renderNoteChips();
}

function renderTabList(tab) {
  if (tab === 'clinic') renderClinicList();
  else if (tab === 'system') renderSystemList();
  else if (tab === 'stock') renderStockList();
  else if (tab === 'mail') renderMailList();
  else if (tab === 'watchlist') renderWatchlistList();
  else if (tab === 'note') renderNoteList();
}

function renderTab(tab) {
  if (tab === 'today') renderToday();
  else if (tab === 'clinic') renderClinic();
  else if (tab === 'system') renderSystem();
  else if (tab === 'stock') renderStock();
  else if (tab === 'mail') renderMail();
  else if (tab === 'watchlist') renderWatchlist();
  else if (tab === 'note') renderNote();
}

let _prewarmHandle = 0;
let _prewarmIsIdle = false;

function scheduleIdleTabPrewarm() {
  if (_prewarmHandle) {
    if (_prewarmIsIdle && typeof cancelIdleCallback === 'function') cancelIdleCallback(_prewarmHandle);
    else clearTimeout(_prewarmHandle);
    _prewarmHandle = 0;
  }
  const hasDirty = TAB_ORDER.some(t => t !== activeTab && dirtyTabs.has(t));
  if (!hasDirty) return;
  const run = () => {
    _prewarmHandle = 0;
    if (swipeDragActive || tabTransition) {
      _prewarmIsIdle = false;
      _prewarmHandle = setTimeout(run, 180);
      return;
    }
    const nextTab = TAB_ORDER.find(t => t !== activeTab && dirtyTabs.has(t));
    if (nextTab) ensureTabRendered(nextTab);
    if (TAB_ORDER.some(t => t !== activeTab && dirtyTabs.has(t))) {
      scheduleIdleTabPrewarm();
    }
  };
  if (typeof requestIdleCallback === 'function') {
    _prewarmIsIdle = true;
    _prewarmHandle = requestIdleCallback(run, { timeout: 1200 });
  } else {
    _prewarmIsIdle = false;
    _prewarmHandle = setTimeout(run, 90);
  }
}

function ensureTabRendered(tab) {
  if (!dirtyTabs.has(tab)) return;
  dirtyTabs.delete(tab);
  renderTab(tab);
}

function updateTabCounts() {
  const urgent = computeTodayData().urgentCount;
  const noteCount = (Array.isArray(DB.note_inbox) ? DB.note_inbox.length : 0)
    + ((NOTION_INDEX && Array.isArray(NOTION_INDEX.items)) ? NOTION_INDEX.items.length : 0);
  const counts = {
    today: urgent,
    clinic: (DB.brief_log || []).length,
    system: (DB.project_board || []).length,
    stock: (DB.stock_master || []).length,
    mail: findMailList().length,
    watchlist: (DB.watchlist || []).length,
    note: noteCount
  };
  Object.entries(counts).forEach(([k, v]) => {
    ['cnt-' + k, 'scnt-' + k, 'pcnt-' + k].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = v;
      if (k === 'today') el.classList.toggle('has-urgent', v > 0);
    });
  });
  const ptCnt = document.getElementById('page-title-count');
  if (ptCnt && counts[activeTab] != null) {
    ptCnt.textContent = counts[activeTab];
    ptCnt.classList.toggle('has-urgent', activeTab === 'today' && urgent > 0);
  }
}

function renderAll() {
  projectBacklinksCache = null;
  renderSyncStatus();
  updateTabCounts();

  renderedMode = isMobileMode() ? 'mobile' : 'desktop';
  TAB_ORDER.forEach(t => dirtyTabs.add(t));
  ensureTabRendered(activeTab);

  requestAnimationFrame(() => {
    if (!swipeDragActive && !tabTransition) {
      positionTabIndicator(activeTab, { instant: true, scroll: false });
    }
  });
  scheduleIdleTabPrewarm();
}

/* ==================== GLOBAL EVENT DELEGATION ==================== */
function initDelegation() {
  // Sidebar and Mobile tab clicks
  document.addEventListener('click', e => {
    const mascotEl = e.target.closest('#hero-mascot');
    const popupEl = e.target.closest('#mascot-popup');
    if (!mascotEl && !popupEl) closeMascotPopup({ skipHistoryBack: true });
    const navEl = e.target.closest('#mobile-page-nav');
    if (!navEl) closePagePicker({ skipHistoryBack: true });

    const detailBtn = e.target.closest('[data-detail-type]');
    if (detailBtn) {
      e.stopPropagation();
      openDetailDialog(detailBtn.getAttribute('data-detail-type'), detailBtn.getAttribute('data-detail-key') || '');
      return;
    }
    const mailRuleBtn = e.target.closest('[data-mail-rule-sender]');
    if (mailRuleBtn) {
      e.stopPropagation();
      if (typeof createRuleFromSender === 'function') {
        createRuleFromSender(mailRuleBtn.getAttribute('data-mail-rule-sender') || '');
      }
      return;
    }
    const editBtn = e.target.closest('[data-edit-type]');
    if (editBtn) {
      e.stopPropagation();
      const eType = editBtn.getAttribute('data-edit-type');
      const eKey = editBtn.getAttribute('data-edit-key') || '';
      const eFocus = editBtn.getAttribute('data-edit-focus') || '';
      if (eType === 'clinic') openEditClinicDialog(eKey, eFocus);
      else if (eType === 'system') showToast('☁️ โครงการระบบซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat)', 3000);
      else if (eType === '3x3') openEdit3x3Dialog(eFocus);
      return;
    }
    const phaseBtn = e.target.closest('[data-proj-phase]');
    if (phaseBtn) {
      e.stopPropagation();
      quickAdvanceProjectPhase(phaseBtn.getAttribute('data-proj-id') || '', phaseBtn.getAttribute('data-proj-phase') || '');
      return;
    }
    const unblockBtn = e.target.closest('[data-clear-blocker]');
    if (unblockBtn) {
      e.stopPropagation();
      quickClearProjectBlocker(unblockBtn.getAttribute('data-clear-blocker') || '');
      return;
    }
    const stepBtn = e.target.closest('[data-step-target]');
    if (stepBtn) {
      e.preventDefault();
      stepEditNumber(stepBtn.getAttribute('data-step-target'), Number(stepBtn.getAttribute('data-step-delta') || 0));
      return;
    }
    const gmailInboxEl = e.target.closest('[data-gmail-inbox]');
    if (gmailInboxEl) {
      onOpenGmailInbox(e);
      return;
    }
    const gmailLinkEl = e.target.closest('[data-gmail-link]');
    if (gmailLinkEl) {
      _openedGmailAt = Date.now();
    }
    const capDelBtn = e.target.closest('[data-cap-del-idx]');
    if (capDelBtn) {
      removeCaptureQueueItem(Number(capDelBtn.getAttribute('data-cap-del-idx')));
      return;
    }
    const refreshPriceBtn = e.target.closest('[data-refresh-prices]');
    if (refreshPriceBtn) {
      triggerRemotePriceRefresh();
      return;
    }

    const stockTagBtn = e.target.closest('[data-stock-tag]');
    if (stockTagBtn) {
      e.stopPropagation();
      setStockTag(stockTagBtn.getAttribute('data-stock-tag'));
      return;
    }
    const analyticsBtn = e.target.closest('[data-analytics-view]');
    if (analyticsBtn) {
      setClinicAnalyticsView(analyticsBtn.getAttribute('data-analytics-view'));
      return;
    }
    const hmBtn = e.target.closest('[data-hm-date]');
    if (hmBtn) {
      selectHeatmapDay(hmBtn.getAttribute('data-hm-date'));
      return;
    }
    const locBtn = e.target.closest('[data-clinic-loc]');
    if (locBtn) {
      const loc = locBtn.getAttribute('data-clinic-loc') || '';
      const inp = document.getElementById('clinic-search');
      if (inp) inp.value = '';
      const clr = document.getElementById('clinic-clear');
      if (clr) clr.style.display = 'none';
      state.clinic.chip = loc;
      state.clinic.page = 1;
      syncFilterDrawerUi('clinic');
      renderClinicChips();
      renderClinicList();
      const card = document.getElementById('clinic-log-card');
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
      showToast(`📍 กรองห้องตรวจ (เช้า–บ่าย): ${loc}`, 1800);
      return;
    }
    const blProjBtn = e.target.closest('[data-backlink-proj]');
    if (blProjBtn) {
      e.stopPropagation();
      openBacklinkDialog(blProjBtn.getAttribute('data-backlink-proj'));
      return;
    }
    const blJumpBtn = e.target.closest('[data-bl-jump-tab]');
    if (blJumpBtn) {
      const jt = blJumpBtn.getAttribute('data-bl-jump-tab');
      const jq = blJumpBtn.getAttribute('data-bl-jump-q') || '';
      const jk = blJumpBtn.getAttribute('data-bl-jump-key') || '';
      const blDlg = document.getElementById('backlink-dialog');
      if (blDlg && blDlg.open) {
        blDlg._closing = false;
        blDlg.removeAttribute('data-closing');
        blDlg.close();
      }
      _activeOverlay = null;
      try {
        if (window.history && window.history.state && window.history.state.overlay === 'backlink') {
          window.history.replaceState({ tab: activeTab, overlay: null }, '', '#' + activeTab);
        }
      } catch (err) {}
      jumpToItem({ tab: jt, query: jq, rowKey: jk });
      return;
    }
    const rediscSnoozeBtn = e.target.closest('[data-redisc-snooze]');
    if (rediscSnoozeBtn) {
      e.stopPropagation();
      toggleRediscoveryReview(rediscSnoozeBtn.getAttribute('data-redisc-snooze') || '', rediscSnoozeBtn.getAttribute('data-redisc-label') || '');
      return;
    }
    const doneBtn = e.target.closest('[data-done-key]');
    if (doneBtn) {
      e.stopPropagation();
      toggleDone(doneBtn.getAttribute('data-done-key'), doneBtn.getAttribute('data-done-label') || '');
      return;
    }
    const pinBtn = e.target.closest('[data-pin-key]');
    if (pinBtn) {
      e.stopPropagation();
      togglePin(pinBtn.getAttribute('data-pin-key'), pinBtn.getAttribute('data-pin-label') || '');
      return;
    }
    const jumpItemBtn = e.target.closest('[data-jump-tab]');
    if (jumpItemBtn) {
      const jt = jumpItemBtn.getAttribute('data-jump-tab');
      const jq = jumpItemBtn.getAttribute('data-jump-q') || '';
      const jk = jumpItemBtn.getAttribute('data-jump-key') || '';
      jumpToItem({ tab: jt, query: jq, rowKey: jk });
      return;
    }
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      switchTab(tabBtn.getAttribute('data-tab'));
      return;
    }
    const nblmToggleBtn = e.target.closest('[data-nblm-toggle]');
    if (nblmToggleBtn) {
      e.stopPropagation();
      if (typeof toggleNblmSynced === 'function') {
        toggleNblmSynced(nblmToggleBtn.getAttribute('data-nblm-toggle') || '', nblmToggleBtn.getAttribute('data-nblm-label') || '');
      }
      return;
    }
    const nblmDestBtn = e.target.closest('[data-nblm-dest]');
    if (nblmDestBtn) {
      e.stopPropagation();
      const targetDest = nblmDestBtn.getAttribute('data-nblm-dest') || '';
      setNoteDest(targetDest === state.note.dest ? '' : targetDest);
      return;
    }
    const nblmBulkBtn = e.target.closest('[data-nblm-bulk]');
    if (nblmBulkBtn) {
      e.stopPropagation();
      if (typeof markNblmSyncedBulk === 'function' && typeof getCurrentlyFilteredNblmNotes === 'function') {
        markNblmSyncedBulk(getCurrentlyFilteredNblmNotes());
      }
      return;
    }
    const noteSrcBtn = e.target.closest('[data-note-source]');
    if (noteSrcBtn) {
      setNoteSource(noteSrcBtn.getAttribute('data-note-source') || '');
      return;
    }
    const noteColBtn = e.target.closest('[data-note-col]');
    if (noteColBtn) {
      setNoteCollection(noteColBtn.getAttribute('data-note-col') || '');
      return;
    }
    const noteMedBtn = e.target.closest('[data-note-med]');
    if (noteMedBtn) {
      setNoteMedCat(noteMedBtn.getAttribute('data-note-med') || '');
      return;
    }
    const noteOpenCard = e.target.closest('[data-note-open], [data-notion-open]');
    if (noteOpenCard && !e.target.closest('button, a, input, select, textarea')) {
      const targetUrl = safeUrl(noteOpenCard.getAttribute('data-note-open') || noteOpenCard.getAttribute('data-notion-open') || '');
      if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const chipBtn = e.target.closest('[data-chip-tab]');
    if (chipBtn) {
      setChip(chipBtn.getAttribute('data-chip-tab'), chipBtn.getAttribute('data-chip'));
      return;
    }
    const sortBtn = e.target.closest('[data-sort-tab][data-sort-key]');
    if (sortBtn) {
      clickSortHeader(sortBtn.getAttribute('data-sort-tab'), sortBtn.getAttribute('data-sort-key'));
      return;
    }
    const pageBtn = e.target.closest('[data-page-tab][data-page-dir]');
    if (pageBtn && !pageBtn.disabled) {
      const tab = pageBtn.getAttribute('data-page-tab');
      const dir = Number(pageBtn.getAttribute('data-page-dir'));
      state[tab].page += dir;
      renderTabList(tab);
      triggerListRefreshAnim(tab);
      const cardEl = document.getElementById(tab + '-log-card');
      if (cardEl && typeof cardEl.scrollIntoView === 'function') {
        cardEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
      return;
    }
    const accTrigger = e.target.closest('[data-acc-target]');
    if (accTrigger) {
      if (swipeDragActive) return;
      if (accTrigger.tagName !== 'BUTTON') {
        if (e.target.closest('a, button, input, select, textarea')) return;
        const sel = window.getSelection ? window.getSelection().toString().trim() : '';
        if (sel) return;
      }
      toggleAccordionTrigger(accTrigger);
      return;
    }
    const projBtn = e.target.closest('[data-jump-proj]');
    if (projBtn) {
      const pid = projBtn.getAttribute('data-jump-proj');
      state.system.chip = '';
      const sysInp = document.getElementById('system-search');
      if (sysInp) sysInp.value = pid;
      const sysClr = document.getElementById('system-clear');
      if (sysClr) sysClr.style.display = 'inline-flex';
      syncFilterDrawerUi('system');
      dirtyTabs.add('system');
      switchTab('system');
      const delayMs = (isMobileMode() && !prefersReducedMotion()) ? 330 : 30;
      clearTimeout(window._jumpHighlightTimer);
      window._jumpHighlightTimer = setTimeout(() => {
        const isKanban = systemViewMode === 'kanban';
        const container = document.getElementById(isKanban ? 'system-kanban' : (isMobileMode() ? 'system-mobile' : 'system-tbody'));
        const safeId = (window.CSS && CSS.escape) ? CSS.escape(pid) : String(pid || '').replace(/["\\]/g, '\\$&');
        const targetEl = container
          ? (container.querySelector(`[data-proj-row="${safeId}"]`)
            || (isKanban ? (container.querySelector(`[data-detail-key="${safeId}"]`) || container.querySelector(`[data-proj-id="${safeId}"]`)) : null))
          : null;
        if (targetEl) {
          if (typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
          }
          targetEl.classList.remove('jump-highlight');
          void targetEl.offsetWidth;
          targetEl.classList.add('jump-highlight');
          clearTimeout(targetEl._jumpClearTimer);
          targetEl._jumpClearTimer = setTimeout(() => targetEl.classList.remove('jump-highlight'), 1600);
        } else {
          const sysPanel = document.getElementById('tab-system');
          if (sysPanel && typeof sysPanel.scrollIntoView === 'function') {
            sysPanel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
          }
        }
      }, delayMs);
      showToast(`🚀 กรองโครงการ ${pid} ในแท็บระบบ`, 2200);
      return;
    }
    const cardDetailEl = e.target.closest('[data-card-detail-type]');
    if (cardDetailEl) {
      if (swipeDragActive) return;
      if (e.target.closest('a, button, input, select, textarea, label, summary, [data-acc-target]')) return;
      const sel = window.getSelection ? window.getSelection().toString().trim() : '';
      if (sel) return;
      openDetailDialog(
        cardDetailEl.getAttribute('data-card-detail-type'),
        cardDetailEl.getAttribute('data-card-detail-key') || ''
      );
      return;
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeMascotPopup();
      closePagePicker();
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target;
    if (t && t.matches && t.matches('.m-card-expandable[data-acc-target]')) {
      e.preventDefault();
      toggleAccordionTrigger(t);
    } else if (t && t.matches && t.matches('.today-shift-box[data-edit-type]')) {
      e.preventDefault();
      openEditClinicDialog(t.getAttribute('data-edit-key') || '', t.getAttribute('data-edit-focus') || '');
    } else if (t && t.matches && t.matches('.is-editable-3x3[data-edit-type="3x3"]')) {
      e.preventDefault();
      openEdit3x3Dialog(t.getAttribute('data-edit-focus') || '');
    } else if (t && t.matches && t.matches('[data-card-detail-type]')) {
      e.preventDefault();
      openDetailDialog(t.getAttribute('data-card-detail-type'), t.getAttribute('data-card-detail-key') || '');
    } else if (t && t.matches && t.matches('[data-note-open]')) {
      e.preventDefault();
      const targetUrl = safeUrl(t.getAttribute('data-note-open') || '');
      if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  });

  // Keyboard ArrowLeft / ArrowRight / Home / End on mobile page dots
  const pageDots = document.getElementById('page-dots');
  if (pageDots) {
    pageDots.addEventListener('keydown', e => {
      const idx = TAB_ORDER.indexOf(activeTab);
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
      if (nextIdx !== -1) {
        e.preventDefault();
        const nextTab = TAB_ORDER[nextIdx];
        switchTab(nextTab);
        const dot = pageDots.querySelector(`[data-dot-tab="${nextTab}"]`);
        if (dot) dot.focus();
      }
    });
  }

  // Keyboard ArrowLeft / ArrowRight / Home / End on mobile tablist
  const tablist = document.getElementById('mobile-nav-tabs');
  if (tablist) {
    tablist.addEventListener('keydown', e => {
      const idx = TAB_ORDER.indexOf(activeTab);
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
      if (nextIdx !== -1) {
        e.preventDefault();
        const nextTab = TAB_ORDER[nextIdx];
        switchTab(nextTab);
        const btn = getMobileTabBtn(nextTab);
        if (btn) btn.focus();
      }
    });
  }
}

/* ==================== FIREBASE REAL-TIME HYDRATION & DEEP LINKS ==================== */
function rebuildDbFromFirestoreState(opts = {}) {
  const prevRaw = _fbGeminiDoc && typeof _fbGeminiDoc === 'object' ? _fbGeminiDoc : {};
  const meta = Object.assign({}, (prevRaw.metadata && typeof prevRaw.metadata === 'object') ? prevRaw.metadata : {});
  if (prevRaw.price_sync && !meta.price_sync) meta.price_sync = prevRaw.price_sync;

  // 1. Clinic logs -> brief_log (recorded days only) + current week schedule (all synced days)
  const clinicRows = Array.isArray(_fbClinicLogs) ? _fbClinicLogs : [];
  const allClinicRows = clinicRows
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map(r => ({
      date: String(r.date || '').trim(),
      day_label: String(r.day_label || '').trim(),
      week_code: String(r.week_code || '').trim(),
      am_work: String(r.am_work || '-').trim() || '-',
      am_volume: r.am_volume != null ? r.am_volume : '',
      pm_work: String(r.pm_work || '-').trim() || '-',
      pm_volume: r.pm_volume != null ? r.pm_volume : '',
      overtime: String(r.overtime || 'ไม่มี').trim() || 'ไม่มี',
      ot_volume: r.ot_volume != null ? r.ot_volume : '',
      home_ward: r.home_ward === 'Y' || r.schedule_hw === 'Y' ? 'Y' : 'N',
      palliative: r.palliative === 'Y' || r.schedule_pal === 'Y' ? 'Y' : 'N',
      issue: String(r.issue || '').trim(),
      action: String(r.action || '').trim(),
      link_proj: String(r.link_proj || '').trim(),
      schedule_locked: Boolean(r.schedule_locked),
      schedule_synced_at: String(r.schedule_synced_at || ''),
      updated_at: String(r.updated_at || '')
    }));

  // Keep schedule-only rows (synced from Calendar/Sheet with no logged volume or notes) out of historical KPIs/badges
  const briefLog = allClinicRows.filter(r => {
    const hasVol = (r.am_volume !== '' && r.am_volume != null)
      || (r.pm_volume !== '' && r.pm_volume != null)
      || (r.ot_volume !== '' && r.ot_volume != null);
    const hasNotes = Boolean(r.issue || r.action || r.link_proj);
    return hasVol || hasNotes || !r.schedule_locked;
  });

  const calcIsoWeek = (isoDate) => {
    if (typeof getIsoWeekCodeForDate === 'function') return getIsoWeekCodeForDate(isoDate);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
    if (!m) return '';
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    const dow = dt.getUTCDay();
    const mon = new Date(dt.getTime());
    mon.setUTCDate(mon.getUTCDate() + (dow === 0 ? -6 : (1 - dow)));
    const thu = new Date(mon.getTime());
    thu.setUTCDate(thu.getUTCDate() + 3);
    const jan1 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1));
    return 'W' + String(Math.floor((thu.getTime() - jan1.getTime()) / 86400000 / 7) + 1).padStart(2, '0');
  };
  const todayBkkIso = (typeof getTodayBangkokIso === 'function')
    ? getTodayBangkokIso()
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const currentWeek = calcIsoWeek(todayBkkIso);
  const weekRows = allClinicRows
    .filter(r => {
      const wk = calcIsoWeek(r.date) || r.week_code;
      return wk && wk === currentWeek;
    })
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const fallbackWeekRows = weekRows.length
    ? weekRows
    : allClinicRows.slice(0, 5).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const weeklySchedule = fallbackWeekRows.map(r => ({
    date: r.date,
    day_label: r.day_label || r.date,
    am_work: r.am_work,
    pm_work: r.pm_work,
    overtime: r.overtime,
    am_volume: r.am_volume,
    pm_volume: r.pm_volume,
    ot_volume: r.ot_volume,
    home_ward: r.home_ward,
    palliative: r.palliative,
    issue_action: [r.issue, r.action].filter(Boolean).join(' • ')
  }));
  const activeWeekCode = (fallbackWeekRows[0] && (calcIsoWeek(fallbackWeekRows[0].date) || fallbackWeekRows[0].week_code)) || currentWeek;
  let computedRangeThai = '';
  if (fallbackWeekRows.length >= 2) {
    const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const p1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fallbackWeekRows[0].date || '');
    const p2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fallbackWeekRows[fallbackWeekRows.length - 1].date || '');
    if (p1 && p2) {
      const m1 = TH_M[Number(p1[2]) - 1] || '';
      const m2 = TH_M[Number(p2[2]) - 1] || '';
      computedRangeThai = p1[2] === p2[2]
        ? `${Number(p1[3])} – ${Number(p2[3])} ${m2}`
        : `${Number(p1[3])} ${m1} – ${Number(p2[3])} ${m2}`;
    }
  }

  // 2. Weekly 3x3 summaries (pick active week or most recent)
  const summaries = Array.isArray(_fbWeeklySummaries) ? _fbWeeklySummaries : [];
  const sortedSummaries = summaries.slice().sort((a, b) => String(b.week_code || b.id || '').localeCompare(String(a.week_code || a.id || '')));
  const pickedSummary = sortedSummaries.find(s => (s.week_code || s.id) === activeWeekCode) || sortedSummaries[0] || null;
  const weeklySummary = pickedSummary ? {
    week_code: pickedSummary.week_code || pickedSummary.id || activeWeekCode,
    range_thai: pickedSummary.range_thai || computedRangeThai,
    bottlenecks: Array.isArray(pickedSummary.bottlenecks) ? pickedSummary.bottlenecks : [],
    systems_wins: Array.isArray(pickedSummary.systems_wins) ? pickedSummary.systems_wins : [],
    next_actions: Array.isArray(pickedSummary.next_actions) ? pickedSummary.next_actions : []
  } : { week_code: activeWeekCode, range_thai: computedRangeThai, bottlenecks: [], systems_wins: [], next_actions: [] };

  // 3. Gmail snippets categorized locally by user rules
  const emailList = (Array.isArray(_fbEmails) ? _fbEmails : [])
    .slice()
    .sort((a, b) => Number(b.timestamp_ms || 0) - Number(a.timestamp_ms || 0))
    .map(m => {
      const cat = typeof categorizeEmailByRules === 'function'
        ? categorizeEmailByRules(m, MAIL_RULES)
        : (m.custom_category || m.category || 'อื่นๆ');
      return {
        thread_id: String(m.thread_id || m.id || '').trim(),
        date: String(m.date || '').trim(),
        time: String(m.time || '').trim(),
        sender: String(m.sender || '').trim(),
        subject: String(m.subject || '').trim(),
        snippet: String(m.snippet || '').trim(),
        summary: String(m.snippet || m.summary || '').trim(),
        category: cat,
        custom_category: String(m.custom_category || '').trim(),
        is_unread: Boolean(m.is_unread),
        gmail_url: String(m.gmail_url || '').trim(),
        digest_batch: String(m.date || '').trim()
      };
    });

  // 4. 05_Reference Drive index
  const refItems = (_fbRefIndex && Array.isArray(_fbRefIndex.items)) ? _fbRefIndex.items : [];
  const noteInbox = refItems.map(it => {
    const title = String(it.source_file || it.title || it.name || '').trim();
    const docUrl = String(it.doc_url || it.url || '').trim();
    return {
      source_file: title,
      title,
      doc_url: docUrl,
      url: docUrl,
      links_to: String(it.links_to || it.folder || it.category || '05_Reference').trim(),
      topic: String(it.topic || it.summary || '').trim(),
      captured: String(it.captured || it.modified || '').trim(),
      mime: String(it.mime || it.mimeType || '').trim(),
      origin: String(it.origin || 'drive').trim(),
      processed: String(it.processed || 'Y').trim()
    };
  });

  // 5. Combined metadata & Gemini-synced collections
  meta.last_updated = meta.last_updated || prevRaw.updated_at || new Date().toISOString();
  meta.current_week = activeWeekCode;

  const combined = {
    metadata: meta,
    weekly_meta: {
      week_code: activeWeekCode,
      range_thai: computedRangeThai || weeklySummary.range_thai || ''
    },
    weekly_living_schedule: weeklySchedule,
    weekly_summary_3x3: weeklySummary,
    brief_log: briefLog,
    email_digest: emailList,
    note_inbox: noteInbox,
    project_board: Array.isArray(prevRaw.project_board) ? prevRaw.project_board : [],
    stock_master: Array.isArray(prevRaw.stock_master) ? prevRaw.stock_master : [],
    watchlist: Array.isArray(prevRaw.watchlist) ? prevRaw.watchlist : []
  };

  DB = normalizeDbClient(combined);
  if (typeof invalidateUnifiedNotesCache === 'function') invalidateUnifiedNotesCache();
  projectBacklinksCache = null;
  lastSyncSource = 'live';
  lastDataStamp = dataStampOf(combined);
  if (typeof applyPrivateMetadataUi === 'function') applyPrivateMetadataUi();

  if (opts.fullRender !== false) {
    renderAll();
  } else {
    updateTabCounts();
    const targetTabs = Array.isArray(opts.tabs) ? opts.tabs : TAB_ORDER;
    targetTabs.forEach(t => dirtyTabs.add(t));
    ensureTabRendered(activeTab);
    renderSyncStatus();
  }
  if (_pendingDeepLink && _appUnlocked) {
    consumePendingDeepLink();
  }
}

function consumePendingDeepLink() {
  if (!_pendingDeepLink) return;
  const link = _pendingDeepLink;
  _pendingDeepLink = null;
  const todayIso = (typeof getTodayBangkokIso === 'function' ? getTodayBangkokIso() : new Date().toISOString().slice(0, 10));
  const targetDate = (link.date && /^\d{4}-\d{2}-\d{2}$/.test(link.date)) ? link.date : todayIso;
  if (link.type === 'clinic_log') {
    const focusMap = { am: 'am_volume', pm: 'pm_volume', ot: 'ot_volume' };
    const focusField = focusMap[link.shift] || 'am_volume';
    switchTab('clinic', { replaceHistory: true });
    setTimeout(() => {
      if (typeof openEditClinicDialog === 'function') openEditClinicDialog(targetDate, focusField);
    }, 120);
  } else if (link.type === 'clinic_ot_none') {
    switchTab('clinic', { replaceHistory: true });
    if (window.SBFirebase && _fbUserSignedIn) {
      const existing = (DB.brief_log || []).find(r => r.date === targetDate) || {};
      window.SBFirebase.saveClinicLog(targetDate, {
        am_volume: existing.am_volume ?? '',
        pm_volume: existing.pm_volume ?? '',
        ot_volume: '0',
        home_ward: existing.home_ward === 'Y' ? 'Y' : 'N',
        palliative: existing.palliative === 'Y' ? 'Y' : 'N',
        issue: existing.issue || '',
        action: existing.action || '',
        link_proj: existing.link_proj || ''
      }).then(() => {
        showToast(`✅ บันทึก "ไม่มี OT" วันที่ ${targetDate} แล้ว`, 2800);
      }).catch(err => {
        showToast(`⚠️ บันทึกไม่มี OT ไม่สำเร็จ: ${err.message || err}`, 3200);
      });
    }
  } else if (link.type === 'clinic_edit_3x3') {
    switchTab('clinic', { replaceHistory: true });
    setTimeout(() => {
      if (typeof openEdit3x3Dialog === 'function') openEdit3x3Dialog();
    }, 120);
  }
}

/* ==================== DATA SYNC (Firebase Firestore Real-time) ==================== */
async function syncData(silent) {
  if (!isAppUnlocked() || !_fbUserSignedIn) {
    if (!silent) showAuthGate(_fbUserSignedIn ? 'pin' : 'login');
    return;
  }
  const btn = document.getElementById('sync-btn');
  if (btn) btn.classList.add('syncing');
  try {
    rebuildDbFromFirestoreState({ fullRender: true });
    if (!silent && window.SBFirebase && typeof window.SBFirebase.requestManualSync === 'function') {
      window.SBFirebase.requestManualSync('gmail').catch(() => {});
      cheerMascot(false);
      showToast('☁️ ซิงก์เรียลไทม์จาก Firebase Firestore แล้ว • ส่งคำขอดึง Gmail รอบถัดไป', 2800);
    }
  } catch (err) {
    if (!silent) showToast(`⚠️ ซิงก์ข้อมูลไม่สำเร็จ: ${err.message || err}`, 3000);
  } finally {
    if (btn) btn.classList.remove('syncing');
  }
}

function importJson(ev) {
  const input = ev.target;
  if (!isAppUnlocked()) {
    showToast('🔒 กรุณาปลดล็อกแอปก่อนนำเข้าไฟล์ JSON', 2800);
    if (input) input.value = '';
    return;
  }
  const file = input?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Root JSON must be an object');
      }
      const hasKnownKey = ['metadata', 'brief_log', 'project_board', 'stock_master', 'watchlist', 'note_inbox', 'email_digest'].some(k => k in parsed);
      if (!hasKnownKey) throw new Error('Unrecognized schema');
      DB = normalizeDbClient(parsed);
      if (typeof invalidateUnifiedNotesCache === 'function') invalidateUnifiedNotesCache();
      lastDataStamp = dataStampOf(parsed);
      lastSyncSource = 'import';
      applyPrivateMetadataUi();
      renderAll();
      showToast('✅ นำเข้า JSON เข้าหน่วยความจำแล้ว (ไม่บันทึกลง localStorage เพื่อความเป็นส่วนตัว)', 3200);
    } catch (err) {
      showToast('❌ ไฟล์ JSON ไม่ถูกต้องหรือไม่ตรงโครงสร้าง Second Brain');
    } finally {
      input.value = '';
    }
  };
  reader.onerror = () => {
    showToast('❌ อ่านไฟล์ไม่สำเร็จ');
    input.value = '';
  };
  reader.readAsText(file);
}

function exportJson() {
  const exportObj = {};
  Object.keys(DB).forEach(k => {
    exportObj[k] = Array.isArray(DB[k])
      ? DB[k].map(item => {
          if (!item || typeof item !== 'object' || !('_q' in item)) return item;
          const copy = Object.assign({}, item);
          delete copy._q;
          return copy;
        })
      : DB[k];
  });
  const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '00_MASTER_DATA.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

initSwUpdateMonitor();

/* ==================== SCROLL-TO-TOP & PULL-TO-REFRESH ==================== */
function scrollToTop() {
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function initScrollTop() {
  const btn = document.getElementById('scroll-top-btn');
  if (!btn) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    btn.classList.toggle('is-visible', window.scrollY > 360);
  };
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  update();
}

function initPullToRefresh() {
  const indicator = document.getElementById('ptr-indicator');
  const icon = document.getElementById('ptr-icon');
  const text = document.getElementById('ptr-text');
  if (!indicator || !icon || !text) return;

  const THRESHOLD = 58;
  const MAX_PULL = 92;
  let startX = 0;
  let startY = 0;
  let tracking = false;
  let pulling = false;
  let lockedOut = false;
  let pullDist = 0;
  let refreshing = false;
  let rafId = null;
  let hideTimer = null;

  const applyVisual = (y, ready) => {
    const ratio = Math.min(1, y / THRESHOLD);
    const scale = 0.88 + 0.12 * ratio;
    const deg = Math.round(ratio * 240);
    indicator.style.opacity = Math.min(1, ratio * 1.15).toFixed(3);
    indicator.style.transform = `translate3d(-50%, ${(-64 + y).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    icon.style.transform = `rotate(${deg}deg)`;
    indicator.classList.toggle('is-ready', ready);
    text.textContent = ready ? 'ปล่อยเพื่อซิงก์ทันที' : 'ดึงลงเพื่อซิงก์';
  };

  const hidePtr = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    clearTimeout(hideTimer);
    indicator.classList.remove('is-ready', 'is-refreshing');
    indicator.classList.add('is-settling');
    indicator.style.opacity = '0';
    indicator.style.transform = 'translate3d(-50%, -64px, 0) scale(0.88)';
    icon.style.transform = '';
    text.textContent = 'ดึงลงเพื่อซิงก์';
    refreshing = false;
    pullDist = 0;
    hideTimer = setTimeout(() => indicator.classList.remove('is-settling'), 280);
  };

  document.addEventListener('touchstart', e => {
    if (refreshing || !isMobileMode()) { tracking = false; return; }
    if (e.touches.length !== 1 || window.scrollY > 2) { tracking = false; return; }
    const openDlg = document.querySelector('dialog[open]');
    if (openDlg) { tracking = false; return; }
    const sb = document.getElementById('sync-btn');
    if (sb && sb.classList.contains('syncing')) { tracking = false; return; }
    const target = e.target;
    if (target && target.closest && target.closest('dialog, input, textarea, select, .table-wrap, .nav-tabs, .chip-row')) {
      tracking = false;
      return;
    }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    tracking = true;
    pulling = false;
    lockedOut = false;
    pullDist = 0;
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!tracking || lockedOut || refreshing) return;
    if (e.touches.length !== 1 || swipeDragActive) {
      lockedOut = true;
      if (pulling) hidePtr();
      pulling = false;
      return;
    }
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (!pulling) {
      if (dy <= 0 || window.scrollY > 2) { lockedOut = true; return; }
      if (Math.abs(dy) < 10) return;
      if (Math.abs(dy) <= Math.abs(dx) * 1.25) { lockedOut = true; return; }
      pulling = true;
      clearTimeout(hideTimer);
      indicator.classList.remove('is-settling', 'is-refreshing');
    }
    pullDist = dy <= 10 ? 0 : Math.min(MAX_PULL, (dy - 10) * 0.45);
    if (rafId) cancelAnimationFrame(rafId);
    const y = pullDist;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      applyVisual(y, y >= THRESHOLD);
    });
  }, { passive: true });

  const onEnd = e => {
    if (!tracking) return;
    tracking = false;
    const wasPulling = pulling;
    const finalPull = pullDist;
    pulling = false;
    lockedOut = false;
    if (!wasPulling) return;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (finalPull >= THRESHOLD && e.type !== 'touchcancel') {
      refreshing = true;
      indicator.classList.remove('is-ready');
      indicator.classList.add('is-settling', 'is-refreshing');
      indicator.style.opacity = '1';
      indicator.style.transform = 'translate3d(-50%, 6px, 0) scale(1)';
      icon.style.transform = '';
      text.textContent = 'กำลังซิงก์...';
      Promise.resolve(syncData(false)).finally(() => {
        setTimeout(hidePtr, 260);
      });
    } else {
      hidePtr();
    }
  };

  document.addEventListener('touchend', onEnd, { passive: true });
  document.addEventListener('touchcancel', onEnd, { passive: true });
}

/* ==================== URL HASH DEEP LINKING & ANDROID BACK ==================== */
function initHistoryNavigation() {
  try {
    if (window.history && window.history.replaceState) {
      window.history.replaceState({ tab: activeTab, overlay: null }, '', '#' + activeTab);
    }
  } catch (e) {}

  window.addEventListener('popstate', e => {
    if (_suppressPopOnce) {
      _suppressPopOnce = false;
      return;
    }
    const selDlg = document.getElementById('select-popup-dialog');
    if (selDlg && selDlg.open) {
      closeAdaptiveSelectPopup({ fromHistory: true });
      return;
    }
    const cfmDlg = document.getElementById('confirm-dialog');
    if (cfmDlg && cfmDlg.open) {
      closeConfirmDialog({ fromHistory: true });
      return;
    }
    const pinDlg = document.getElementById('pin-dialog');
    if (pinDlg && pinDlg.open) {
      closePinDialog({ fromHistory: true });
      return;
    }
    const cmdDlg = document.getElementById('cmd-dialog');
    if (cmdDlg && cmdDlg.open) {
      closeCmdPalette({ fromHistory: true });
      return;
    }
    const detDlg = document.getElementById('detail-dialog');
    if (detDlg && detDlg.open) {
      closeDetailDialog({ fromHistory: true });
      return;
    }
    const setDlg = document.getElementById('settings-dialog');
    if (setDlg && setDlg.open) {
      closeSettingsDialog({ fromHistory: true });
      return;
    }
    const editDlg = document.getElementById('edit-dialog');
    if (editDlg && editDlg.open) {
      closeEditDialog({ fromHistory: true });
      return;
    }
    const blDlg = document.getElementById('backlink-dialog');
    if (blDlg && blDlg.open) {
      closeBacklinkDialog({ fromHistory: true });
      return;
    }
    const syncDlg = document.getElementById('sync-dialog');
    if (syncDlg && syncDlg.open) {
      closeSyncDialog({ fromHistory: true });
      return;
    }
    const mascotPopup = document.getElementById('mascot-popup');
    if (mascotPopup && mascotPopup.classList.contains('is-open')) {
      closeMascotPopup({ fromHistory: true });
      return;
    }
    const pickerMenu = document.getElementById('page-picker-menu');
    if (pickerMenu && pickerMenu.classList.contains('is-open')) {
      closePagePicker({ fromHistory: true });
      return;
    }
    const openDrawer = document.getElementById(`${activeTab}-filter-drawer`);
    if (openDrawer && openDrawer.classList.contains('is-open')) {
      toggleFilterDrawer(activeTab, false, { fromHistory: true });
      return;
    }
    const stateTab = e.state && TAB_ORDER.includes(e.state.tab) ? e.state.tab : null;
    const targetTab = stateTab || parseHashTab() || 'today';
    switchTab(targetTab, { fromHistory: true });
  });

  window.addEventListener('hashchange', () => {
    const hTab = parseHashTab();
    if (hTab && hTab !== activeTab) {
      switchTab(hTab, { fromHistory: true });
    }
  });
}

function schedulePreloadOutfits() {
  if (_outfitsPreloaded || typeof Image === 'undefined') return;
  _outfitsPreloaded = true;
  if (!window._preloadedOutfits) window._preloadedOutfits = [];
  const preloadOutfits = () => {
    Object.values(TAB_META).forEach(m => {
      const img = new Image();
      img.decoding = 'async';
      img.src = m.webp;
      if (typeof img.decode === 'function') img.decode().catch(() => {});
      window._preloadedOutfits.push(img);
    });
  };
  if (window.requestIdleCallback) window.requestIdleCallback(preloadOutfits, { timeout: 2500 });
  else setTimeout(preloadOutfits, 1200);
}

(function init() {
  loadLocalMarks();
  loadCaptureState();
  updateClock();
  setInterval(updateClock, 30000);
  try {
    const savedMode = localStorage.getItem('sb_view_mode');
    if (savedMode) viewMode = savedMode;
    const savedSysView = localStorage.getItem(SB_SYS_VIEW_KEY);
    if (savedSysView === 'kanban' || savedSysView === 'list') systemViewMode = savedSysView;
    mailHideRead = localStorage.getItem(SB_MAIL_HIDE_READ_KEY) === '1';
  } catch (e) {}
  initThemeToggle();
  initAuthGate();
  initSyncDialog();
  initCmdPalette();
  initBacklinkDialog();
  initEditDialog();
  initSettingsDialog();
  initDetailDialog();
  initConfirmDialog();
  initPinDialog();
  if (typeof initMailRulesDialog === 'function') initMailRulesDialog();
  if (typeof initKeyboardViewportAssist === 'function') initKeyboardViewportAssist();
  if (typeof initAdaptiveSelects === 'function') initAdaptiveSelects();
  syncSystemViewBtn();
  syncMailHideReadBtn();
  updateOfflineQueueUi();
  initDelegation();
  document.addEventListener('change', e => {
    const sel = e.target && e.target.closest ? e.target.closest('[data-mail-cat-tid]') : null;
    if (!sel) return;
    changeMailCategory(sel.getAttribute('data-mail-cat-tid'), sel.value);
  });
  initScrollTop();
  initPullToRefresh();
  applyViewMode(false);
  initTabIndicator();
  initMobileSwipe();

  // Capture deep-link action (#clinic?log=today&shift=am / ot_none=1 / edit3x3=1) BEFORE initHistoryNavigation()
  if (typeof parseDeepLinkAction === 'function') {
    _pendingDeepLink = parseDeepLinkAction(window.location.hash || '');
  }
  window.addEventListener('hashchange', () => {
    if (typeof parseDeepLinkAction === 'function') {
      const next = parseDeepLinkAction(window.location.hash || '');
      if (next) {
        _pendingDeepLink = next;
        if (_appUnlocked && _fbUserSignedIn) consumePendingDeepLink();
      }
    }
  });

  // Sync initial DOM active panel if opened via deep-link hash (e.g. #stock)
  document.querySelectorAll('.tab-panel').forEach(p => {
    p.classList.toggle('active', p.id === 'tab-' + activeTab);
  });
  syncTabControls(activeTab, false);
  initHistoryNavigation();

  window.addEventListener('online', () => {
    if (_appUnlocked && _fbUserSignedIn) {
      if (marksDirty) syncMarksWithCloud('merge', { silent: true });
      if (noteSummariesDirty && typeof syncNoteSummariesWithCloud === 'function') {
        syncNoteSummariesWithCloud({ silent: true });
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !_appUnlocked) return;
    updateClock();
    if (hasDeviceLock()) {
      const mins = getAutoLockMinutes();
      if (mins > 0 && Date.now() - _lastActivityAt >= mins * 60 * 1000) {
        try { sessionStorage.removeItem(SB_PIN_UNLOCKED_KEY); } catch (e) {}
        if (typeof clearSensitiveDomAndMemory === 'function') clearSensitiveDomAndMemory();
        showAuthGate('pin');
        return;
      }
    }
    _lastActivityAt = Date.now();
  });

  window.addEventListener('storage', e => {
    if (e.key === SB_DONE_KEY || e.key === SB_DONE_DEL_KEY || e.key === SB_PIN_KEY || e.key === SB_PIN_DEL_KEY || e.key === SB_MARKS_DIRTY_KEY) {
      loadLocalMarks();
      if (_appUnlocked) {
        updateTabCounts();
        TAB_ORDER.forEach(t => dirtyTabs.add(t));
        ensureTabRendered(activeTab);
      }
    }
    if (e.key === SB_NOTE_SUMMARIES_KEY || e.key === SB_NOTE_SUMMARIES_DIRTY_KEY) {
      loadLocalNoteSummaries();
      projectBacklinksCache = null;
      if (_appUnlocked) {
        dirtyTabs.add('note');
        dirtyTabs.add('today');
        ensureTabRendered(activeTab);
      }
    }
    if (e.key === SB_LOCAL_PIN_KEY || e.key === SB_BIOMETRIC_KEY) {
      refreshPrivacySettingsUi();
      applyPrivateMetadataUi();
    }
  });

  // Firebase Auth gate + 10 real-time Firestore workspace listeners
  if (window.SBFirebase && typeof window.SBFirebase.onAuthChange === 'function') {
    let _wsSubscribedUid = '';
    window.SBFirebase.onAuthChange(user => {
      if (!user || !window.SBFirebase.isAuthorizedOwner(user)) {
        _wsSubscribedUid = '';
        _fbUserSignedIn = false;
        wipeLocalSessionData();
        showAuthGate('login');
        return;
      }
      _fbUserSignedIn = true;
      if (_wsSubscribedUid !== user.uid) {
        _wsSubscribedUid = user.uid;
        let seededRulesOnce = false;
        let _rebuildTimer = null;
        const _pendingTabs = new Set();
        const scheduleRebuild = (tabs) => {
          if (!_appUnlocked) return;
          (Array.isArray(tabs) ? tabs : TAB_ORDER).forEach(t => _pendingTabs.add(t));
          if (_rebuildTimer) clearTimeout(_rebuildTimer);
          _rebuildTimer = setTimeout(() => {
            _rebuildTimer = null;
            const list = _pendingTabs.size ? [..._pendingTabs] : TAB_ORDER;
            _pendingTabs.clear();
            if (_appUnlocked) rebuildDbFromFirestoreState({ fullRender: false, tabs: list });
          }, 200);
        };
        window.SBFirebase.subscribeWorkspace({
          onClinicLogs(rows) {
            _fbClinicLogs = Array.isArray(rows) ? rows : [];
            scheduleRebuild(['today', 'clinic']);
          },
          onWeeklySummaries(rows) {
            _fbWeeklySummaries = Array.isArray(rows) ? rows : [];
            scheduleRebuild(['today', 'clinic']);
          },
          onEmails(rows) {
            _fbEmails = Array.isArray(rows) ? rows : [];
            scheduleRebuild(['today', 'mail']);
          },
          onMailRules(rows, isEmpty) {
            MAIL_RULES = Array.isArray(rows) ? rows : [];
            if (isEmpty && !seededRulesOnce) {
              seededRulesOnce = true;
              window.SBFirebase.seedDefaultMailRulesIfEmpty().catch(() => {});
            }
            if (typeof renderMailRulesList === 'function') renderMailRulesList();
            scheduleRebuild(['today', 'mail']);
          },
          onGeminiSynced(docData) {
            _fbGeminiDoc = docData && typeof docData === 'object' ? docData : null;
            scheduleRebuild(['today', 'system', 'stock', 'watchlist']);
          },
          onReferenceIndex(idx) {
            _fbRefIndex = idx && typeof idx === 'object' ? idx : { generated_at: '', counts: { total: 0, by_collection: {} }, items: [] };
            scheduleRebuild(['today', 'note', 'system']);
          },
          onNotionIndex(idx) {
            setNotionIndexData(idx || { items: [] });
            if (typeof invalidateUnifiedNotesCache === 'function') invalidateUnifiedNotesCache();
            scheduleRebuild(['today', 'note', 'system']);
          },
          onMarks(data) {
            if (data && typeof applyMergedCloudMarks === 'function') {
              applyMergedCloudMarks(data);
              marksDirty = false;
              saveLocalMarks();
              if (_appUnlocked) {
                updateTabCounts();
                TAB_ORDER.forEach(t => dirtyTabs.add(t));
                ensureTabRendered(activeTab);
              }
            }
          },
          onPreferences(data) {
            if (data && typeof data.mail_hide_read === 'boolean') {
              mailHideRead = data.mail_hide_read;
              try { localStorage.setItem(SB_MAIL_HIDE_READ_KEY, mailHideRead ? '1' : '0'); } catch (e) {}
              syncMailHideReadBtn();
              if (_appUnlocked && activeTab === 'mail') renderMailList();
            }
          },
          onNoteSummaries(map) {
            if (map && typeof applyMergedCloudNoteSummaries === 'function') {
              applyMergedCloudNoteSummaries(map);
              noteSummariesDirty = false;
              saveLocalNoteSummaries();
              if (_appUnlocked && (activeTab === 'note' || activeTab === 'today')) ensureTabRendered(activeTab);
            }
          },
          onError(err, op, path) {
            console.warn('Firestore listener error:', op, path, err && err.message ? err.message : err);
          }
        });
      }
      if (isPinSessionUnlocked()) {
        enterUnlockedApp();
        rebuildDbFromFirestoreState({ fullRender: true });
      } else {
        showAuthGate('pin');
      }
    });
  } else {
    showAuthGate('login', '⚠️ ไม่พบโมดูล Firebase (กรุณารีโหลดหน้า)');
  }
})();

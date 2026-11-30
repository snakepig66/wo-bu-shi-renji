(() => {
  'use strict';

  const root = document.getElementById('levelRoot');
  const sub = document.getElementById('levelSubtitle');
  const statBadge = document.getElementById('statBadge');
  const streakBadge = document.getElementById('streakBadge');
  const heroHook = document.getElementById('heroHook');
  const progressFill = document.getElementById('progressFill');
  const resetBtn = document.getElementById('resetBtn');
  const soundToggleBtn = document.getElementById('soundToggleBtn');

  const STORAGE_KEY = 'not-a-robot-mvp-v1';
  let soundEnabled = true;
  let audioCtx = null;

  const $ = (tag, cls, txt) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (txt !== undefined) el.textContent = txt;
    return el;
  };

  function vibrate(ms = 25) {
    if (!soundEnabled) return;
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (_) {}
  }

  function unlockAudio() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) {}
  }
  document.addEventListener('pointerdown', unlockAudio, { passive: true, once: true });

  function tone(freq = 520, duration = 0.08, type = 'sine', gainVal = 0.06, delay = 0, slideTo = null) {
    if (!soundEnabled) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t0 = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
      gain.gain.setValueAtTime(gainVal, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + duration);
    } catch (_) {}
  }

  const sfx = {
    click: () => { tone(660, 0.04, 'triangle', 0.05); vibrate(10); },
    tick: () => { tone(880, 0.03, 'sine', 0.03); },
    dodge: () => { tone(360, 0.11, 'sine', 0.055, 0, 740); vibrate(15); },
    align: () => { tone(920, 0.04, 'triangle', 0.04); vibrate(8); },
    wrong: () => {
      tone(220, 0.13, 'sawtooth', 0.065, 0, 130);
      tone(145, 0.16, 'sawtooth', 0.055, 0.1, 95);
      vibrate([35, 25, 45]);
    },
    ok: (streak = 1) => {
      const boost = Math.min(streak - 1, 5) * 30;
      tone(523.25 + boost, 0.08, 'triangle', 0.06, 0);
      tone(659.25 + boost, 0.09, 'triangle', 0.06, 0.065);
      tone(783.99 + boost, 0.14, 'triangle', 0.075, 0.13);
      vibrate([16, 20, 16]);
    },
    stamp: () => {
      tone(160, 0.15, 'square', 0.08, 0, 82);
      tone(95, 0.22, 'triangle', 0.09, 0.05);
      vibrate(45);
    }
  };

  const brandTag = document.querySelector('.brand-tag');

  // 全局埋点与关卡状态
  const state = {
    idx: 0,
    difficulty: 'normal', // 'normal' | 'hard'
    totalErrors: 0,
    streak: 0,
    maxStreak: 0,
    startTime: Date.now(),
    levelStartTime: Date.now(),
    soulTag: '深夜刷手机选手',
    metrics: [] // { id, title, errors, timeMs, hintUsed, skipped }
  };

  const isHard = () => state.difficulty === 'hard';

  let rescueTimer = null;
  let activeCleanup = null;

  function ensureMetric(idx) {
    if (!state.metrics[idx]) {
      state.metrics[idx] = {
        id: levels[idx].id,
        title: levels[idx].title,
        errors: 0,
        timeMs: 0,
        hintUsed: false,
        skipped: false
      };
    }
    return state.metrics[idx];
  }

  const RECORDS_KEY = 'not-a-robot-records-v1';
  const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

  function loadRecords() {
    try {
      return JSON.parse(localStorage.getItem(RECORDS_KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  }

  function saveRecord(mode, pct, sec) {
    const rec = loadRecords();
    const prev = rec[mode];
    if (!prev) {
      rec[mode] = { pct, sec, at: Date.now() };
      try { localStorage.setItem(RECORDS_KEY, JSON.stringify(rec)); } catch (_) {}
      return 'first';
    }
    const isNewBest = pct > prev.pct || (pct === prev.pct && sec < prev.sec);
    if (isNewBest) {
      rec[mode] = { pct, sec, at: Date.now() };
      try { localStorage.setItem(RECORDS_KEY, JSON.stringify(rec)); } catch (_) {}
      return 'record';
    }
    return 'none';
  }

  function updateHeader() {
    const total = levels.length;
    document.body.classList.toggle('mode-hard', isHard());
    if (brandTag) {
      brandTag.textContent = isHard() ? '地狱模式' : '人类验证';
      brandTag.classList.toggle('hard', isHard());
    }
    if (heroHook) {
      heroHook.hidden = state.idx > 0;
    }
    if (state.idx < total) {
      sub.textContent = `验证 ${state.idx + 1} / ${total}：${levels[state.idx].title}`;
      progressFill.style.width = `${Math.round(((state.idx + 1) / total) * 100)}%`;
    } else {
      sub.textContent = '验证完成';
      progressFill.style.width = '100%';
    }
    if (streakBadge) {
      streakBadge.hidden = state.streak < 2;
      streakBadge.textContent = `连续通过 ${state.streak}`;
    }
    statBadge.textContent = `异常 ${state.totalErrors} 次`;
  }

  function createCard(headSub, headTitle) {
    const box = $('div', 'captcha-card');
    if (headTitle) {
      const head = $('div', 'captcha-head');
      head.appendChild($('div', 'captcha-head-sub', headSub));
      head.appendChild($('div', 'captcha-head-title', headTitle));
      box.appendChild(head);
    }
    root.appendChild(box);
    return box;
  }

  function attachRescue(box, hintText) {
    const metric = ensureMetric(state.idx);
    let shown = false;
    const bar = $('div', 'rescue-bar');
    bar.style.display = 'none';
    const text = $('span', 'rescue-text', '卡住了？看看真人类提示');
    const actions = $('div', 'rescue-actions');
    const hintBtn = $('button', 'rescue-btn', '摇个提示');
    // 预留未来微信小游戏激励视频广告位（data-slot="rewarded-ad"），对玩家保持自然文案
    const skipBtn = $('button', 'rescue-btn skip', '跳过本关');
    skipBtn.dataset.slot = 'rewarded-ad';
    skipBtn.setAttribute('aria-label', '跳过本关');
    actions.appendChild(hintBtn);
    actions.appendChild(skipBtn);
    bar.appendChild(text);
    bar.appendChild(actions);
    box.appendChild(bar);

    const statusEl = box.querySelector('.status-line');

    hintBtn.onclick = () => {
      sfx.click();
      metric.hintUsed = true;
      if (statusEl) {
        statusEl.className = 'status-line ok';
        statusEl.textContent = `💡 提示：${hintText}`;
      } else {
        text.textContent = `💡 ${hintText}`;
      }
      hintBtn.disabled = true;
    };

    skipBtn.onclick = () => {
      sfx.click();
      metric.skipped = true;
      passLevel(true);
    };

    function maybeShow() {
      if (shown) return;
      shown = true;
      bar.style.display = 'flex';
    }

    clearTimeout(rescueTimer);
    rescueTimer = setTimeout(maybeShow, isHard() ? 28000 : 18000);

    return {
      recordError: (msg) => {
        state.totalErrors += 1;
        state.streak = 0;
        metric.errors += 1;
        updateHeader();
        sfx.wrong();
        box.classList.remove('shake');
        void box.offsetWidth;
        box.classList.add('shake');
        if (statusEl && msg) {
          statusEl.className = 'status-line err';
          statusEl.textContent = msg;
        }
        if (metric.errors >= (isHard() ? 3 : 2)) maybeShow();
      }
    };
  }

  let transitioning = false;
  function passLevel(isSkip = false) {
    if (transitioning) return;
    transitioning = true;
    clearTimeout(rescueTimer);
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    const metric = ensureMetric(state.idx);
    metric.timeMs = Date.now() - state.levelStartTime;
    if (!isSkip) {
      state.streak = metric.errors === 0 ? state.streak + 1 : 0;
      if (state.streak > state.maxStreak) state.maxStreak = state.streak;
      sfx.ok(Math.max(1, state.streak));
      const cardEl = root.querySelector('.captcha-card');
      if (cardEl) {
        const banner = $('div', 'pass-banner');
        banner.appendChild($('div', 'pass-banner-icon', '✓'));
        banner.appendChild($('div', 'pass-banner-text', state.streak >= 3 ? `连续通过 ${state.streak} 项` : '核验通过'));
        cardEl.appendChild(banner);
      }
    } else {
      state.streak = 0;
    }
    updateHeader();

    window.__mvpMetrics = {
      difficulty: state.difficulty,
      totalErrors: state.totalErrors,
      maxStreak: state.maxStreak,
      totalTimeMs: Date.now() - state.startTime,
      levels: state.metrics
    };

    setTimeout(() => {
      transitioning = false;
      state.idx += 1;
      render();
    }, isSkip ? 160 : 580);
  }

  // ================= 10 个本土化 MVP 关卡 =================

  // 1. 经典开场：嵌难度选择 + 复选框 + 梗预告区
  function levelCheckbox(box) {
    const head = box.querySelector('.captcha-head');
    if (head) head.remove();
    box.appendChild($('h3', 'captcha-instruction', '先确认你不是自动化程序'));

    const diffSwitch = $('div', 'diff-switch');
    const normalBtn = $('button', 'diff-btn', '普通模式');
    const hardBtn = $('button', 'diff-btn hard', '地狱模式');
    diffSwitch.appendChild(normalBtn);
    diffSwitch.appendChild(hardBtn);
    box.appendChild(diffSwitch);

    const diffNote = $('div', 'diff-note');
    box.appendChild(diffNote);

    const cardEl = $('div', 'checkbox-box-card');
    cardEl.setAttribute('role', 'button');
    cardEl.setAttribute('tabindex', '0');
    cardEl.setAttribute('aria-label', '我不是人机验证复选框');
    const left = $('div', 'checkbox-left');
    const sq = $('div', 'checkbox-square');
    const label = $('span', 'checkbox-label', '我不是人机');
    left.appendChild(sq);
    left.appendChild(label);

    const logo = $('div', 'checkbox-logo');
    logo.innerHTML = '<div>✓</div><div>人类验证</div>';
    cardEl.appendChild(left);
    cardEl.appendChild(logo);
    box.appendChild(cardEl);

    const sessionNo = `HV-${String(Math.floor(100000 + Math.random() * 899999))}`;
    const verifyMeta = $('div', 'verify-meta');
    verifyMeta.innerHTML = `
      <div><span>会话编号</span><b>${sessionNo}</b></div>
      <div><span>行为采样</span><b>已启用</b></div>
      <div><span>风险等级</span><b class="risk-value">待评估</b></div>
    `;
    box.appendChild(verifyMeta);

    const st = $('div', 'status-line');
    box.appendChild(st);

    const rec = loadRecords();
    if (rec.normal || rec.hard) {
      const recBar = $('div', 'record-bar');
      const nTxt = rec.normal ? `普通最佳 ${rec.normal.pct}%` : '普通验证未完成';
      const hTxt = rec.hard ? `地狱最佳 ${rec.hard.pct}%` : '地狱未通关';
      recBar.innerHTML = `<span>本地历史战绩</span><span><span class="record-pill">${nTxt}</span> · <span class="record-pill gold">${hTxt}</span></span>`;
      box.appendChild(recBar);
    }

    const rescue = attachRescue(box, '按提示连续点击确认即可，地狱模式需要多确认一次。');

    let step = 0;

    function syncDiffUI() {
      const hard = isHard();
      normalBtn.classList.toggle('active', !hard);
      hardBtn.classList.toggle('active', hard);
      normalBtn.setAttribute('aria-pressed', String(!hard));
      hardBtn.setAttribute('aria-pressed', String(hard));
      diffNote.classList.toggle('hard', hard);
      diffNote.textContent = hard
        ? '判定更严格，等待时间也更长。'
        : '第一次玩建议选这个。';
      updateHeader();
    }
    syncDiffUI();

    cardEl.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        cardEl.click();
      }
    };

    normalBtn.onclick = () => {
      if (step > 0) return;
      sfx.click();
      state.difficulty = 'normal';
      syncDiffUI();
    };

    hardBtn.onclick = () => {
      if (step > 0) return;
      sfx.click();
      state.difficulty = 'hard';
      syncDiffUI();
    };

    cardEl.onclick = () => {
      const needSteps = isHard() ? 3 : 2;
      if (step === 0) {
        sfx.click();
        step = 1;
        sq.classList.add('loading');
        label.textContent = isHard()
          ? '地狱模式需要再次确认'
          : '系统需要再次确认';
        st.className = 'status-line';
        verifyMeta.querySelector('.risk-value').textContent = '复核中';
        st.textContent = '请再次点击左侧方框';
      } else if (step === 1 && needSteps === 3) {
        sfx.click();
        step = 2;
        label.textContent = '最后一次确认';
        st.className = 'status-line';
        st.textContent = '请再点击一次左侧方框';
      } else if (step < needSteps) {
        step = needSteps;
        sq.classList.remove('loading');
        sq.classList.add('checked');
        label.textContent = isHard() ? '核验通过' : '核验通过';
        st.className = 'status-line ok';
        verifyMeta.querySelector('.risk-value').textContent = '低';
        st.textContent = '人机核验通过';
        passLevel();
      } else {
        rescue.recordError('核验已完成，无需重复点击');
      }
    };
  }

  // 2. 找真正的关闭按钮
  function levelFakeClose(box) {
    const stage = $('div', 'ad-stage');
    const banner = $('div', 'ad-banner');
    banner.innerHTML = '<div style="font-size:16px;font-weight:800;color:#ea580c;">🎉 恭喜获得 999 元人机大礼包</div><div style="font-size:12px;color:#6b7280;margin-top:6px;">点击任意“×”立即领取并跳转下载</div>';
    stage.appendChild(banner);

    const fakePositions = [
      { top: '8px', right: '8px', txt: '×' },
      { top: '12px', left: '10px', txt: '✕' },
      { bottom: '44px', left: '22px', txt: '×' },
      { top: '126px', right: '18px', txt: '关闭' },
      { bottom: '14px', left: '46%', txt: '×' }
    ];

    const st = $('div', 'status-line');
    box.appendChild(stage);
    box.appendChild(st);
    const rescue = attachRescue(box, '大号的 × 全是广告陷阱，找右下角半透明的小字“跳过广告”。');

    const fakeBtns = [];
    fakePositions.forEach((pos, i) => {
      const btn = $('button', 'ad-close-fake', pos.txt);
      if (pos.txt === '关闭') {
        btn.style.width = 'auto';
        btn.style.padding = '0 10px';
        btn.style.borderRadius = '999px';
        btn.style.fontSize = '12px';
      }
      Object.assign(btn.style, pos);
      btn.onclick = () => {
        if (isHard()) {
          fakeBtns.forEach((fb) => {
            const dx = Math.round((Math.random() - 0.5) * 32);
            const dy = Math.round((Math.random() - 0.5) * 24);
            fb.style.transform = `translate(${dx}px, ${dy}px)`;
          });
        }
        const oldToast = stage.querySelector('.fake-download-toast');
        if (oldToast) oldToast.remove();
        const toast = $('div', 'fake-download-toast', '⬇️ 正在后台静默下载「一刀999」… 进度 99%（骗你的）');
        stage.appendChild(toast);
        setTimeout(() => toast.remove(), 1400);
        const msgs = [
          '这不是真正的关闭按钮',
          '该按钮会触发下载或跳转',
          '请寻找真正的“跳过广告”入口'
        ];
        rescue.recordError(msgs[i % msgs.length]);
      };
      fakeBtns.push(btn);
      stage.appendChild(btn);
    });

    const realBtn = $('button', 'ad-close-real', '跳过广告');
    if (isHard()) {
      realBtn.style.opacity = '0.55';
      realBtn.style.fontSize = '11px';
    }
    realBtn.onclick = () => {
      st.className = 'status-line ok';
      st.textContent = '广告已关闭';
      passLevel();
    };
    stage.appendChild(realBtn);
  }

  // 3. 抢票滑块验证
  function levelTicketSlider(box) {
    box.appendChild($('p', 'captcha-sub', '把“票”字方块稳稳拖进虚线框里。注意：太快会被当成黄牛脚本！'));

    const trackBox = $('div', 'slider-track-box');
    const target = $('div', 'slider-target-zone', '检票口');
    const piece = $('div', 'slider-piece', '票');
    let targetX = 210;

    trackBox.appendChild(target);
    trackBox.appendChild(piece);
    box.appendChild(trackBox);

    const rail = $('div', 'slider-rail');
    const fill = $('div', 'slider-fill');
    const railLabel = $('span', '', '按住滑块向右拖动完成抢票');
    const thumb = $('div', 'slider-thumb', '>>');
    rail.appendChild(fill);
    rail.appendChild(railLabel);
    rail.appendChild(thumb);
    box.appendChild(rail);

    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(
      box,
      isHard()
        ? '地狱模式下检票口会连续移动。对齐变绿后再松开，速度不能过快。'
        : '接近虚线框时检票口会移动。继续拖动，对齐变绿后再松开。'
    );

    let dragging = false;
    let startTime = 0;
    let dodgeCount = 0;
    let wasAligned = false;
    const maxDodges = isHard() ? 2 : 1;
    const tolerance = isHard() ? 10 : 15;
    let currentX = 3;

    function resetSlider() {
      currentX = 3;
      thumb.style.left = '3px';
      fill.style.width = '0px';
      piece.style.left = '10px';
      target.classList.remove('aligned');
      wasAligned = false;
      dodgeCount = 0;
      layoutInit();
    }

    function layoutInit() {
      const maxW = trackBox.clientWidth || 300;
      targetX = Math.round(maxW * (isHard() ? 0.56 : 0.62));
      target.style.left = `${targetX}px`;
      piece.style.left = '10px';
    }
    requestAnimationFrame(layoutInit);
    const onResize = () => { if (!dragging) layoutInit(); };
    window.addEventListener('resize', onResize);
    activeCleanup = () => window.removeEventListener('resize', onResize);

    function updatePosByClientX(clientX) {
      const rect = rail.getBoundingClientRect();
      const maxRail = Math.max(1, rail.clientWidth - thumb.clientWidth - 4);
      const rel = clientX - rect.left - thumb.clientWidth / 2;
      currentX = Math.max(3, Math.min(maxRail, rel));
      thumb.style.left = `${currentX}px`;
      fill.style.width = `${currentX + thumb.clientWidth / 2}px`;

      const ratio = (currentX - 3) / Math.max(1, maxRail - 3);
      const maxPiece = trackBox.clientWidth - piece.clientWidth - 10;
      const px = 10 + ratio * (maxPiece - 10);
      piece.style.left = `${px}px`;

      if (dodgeCount < maxDodges && Math.abs(px - targetX) < 24) {
        dodgeCount += 1;
        sfx.dodge();
        if (dodgeCount === 1) {
          targetX = Math.min(trackBox.clientWidth - target.clientWidth - 8, targetX + 42);
          st.className = 'status-line';
          st.textContent = '检票口位置发生了变化';
        } else {
          targetX = Math.max(58, targetX - 58);
          st.className = 'status-line err';
          st.textContent = '检票口再次移动';
        }
        target.style.left = `${targetX}px`;
      }

      const aligned = Math.abs(px - targetX) <= tolerance;
      target.classList.toggle('aligned', aligned);
      if (aligned && !wasAligned) sfx.align();
      wasAligned = aligned;
    }

    const onDown = (e) => {
      dragging = true;
      startTime = Date.now();
      rail.setPointerCapture(e.pointerId);
      sfx.click();
      updatePosByClientX(e.clientX);
    };

    const onMove = (e) => {
      if (!dragging) return;
      updatePosByClientX(e.clientX);
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      const elapsed = Date.now() - startTime;
      const px = parseFloat(piece.style.left) || 10;
      const diff = Math.abs(px - targetX);
      const minMs = isHard() ? 520 : 360;

      if (diff <= tolerance) {
        if (elapsed < minMs) {
          rescue.recordError(`操作耗时 ${elapsed}ms，速度异常，请重试`);
          resetSlider();
        } else {
          st.className = 'status-line ok';
          st.textContent = '滑块核验通过';
          passLevel();
        }
      } else {
        rescue.recordError('未对齐检票口，请在变绿后松开');
        resetSlider();
      }
    };

    rail.addEventListener('pointerdown', onDown);
    rail.addEventListener('pointermove', onMove);
    rail.addEventListener('pointerup', onUp);
    rail.addEventListener('pointercancel', onUp);
  }

  // 4. 人类手抖画圆判定
  function levelHumanCircle(box) {
    box.appendChild($('p', 'captcha-sub', '请在下方区域画一个圆。过于规则或过于潦草都可能无法通过。'));

    const canvas = document.createElement('canvas');
    canvas.className = 'draw-canvas';
    box.appendChild(canvas);

    const row = $('div', 'verify-row');
    const clearBtn = $('button', 'secondary-btn', '重画');
    const checkBtn = $('button', 'primary-btn', '提交画作');
    row.appendChild(clearBtn);
    row.appendChild(checkBtn);
    box.appendChild(row);

    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(box, '一笔画个闭环圆即可，不用太圆，带点手抖的毛边才像人类。');

    let points = [];
    let drawing = false;
    let cssW = 300;
    const cssH = 260;
    const ctx = canvas.getContext('2d');

    function resize() {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(280, Math.round(rect.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGuide();
    }

    function drawGuide() {
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.save();
      ctx.strokeStyle = '#e5e7eb';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cssW / 2, cssH / 2, 74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#9ca3af';
      ctx.font = '13px -apple-system, PingFang SC, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('沿着虚线一笔画圆（带点手抖）', cssW / 2, cssH / 2 + 5);
      ctx.restore();
    }

    requestAnimationFrame(resize);
    const onResize = () => { if (!drawing) resize(); };
    window.addEventListener('resize', onResize);
    activeCleanup = () => window.removeEventListener('resize', onResize);

    function getPos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    canvas.addEventListener('pointerdown', (e) => {
      drawing = true;
      points = [getPos(e)];
      canvas.setPointerCapture(e.pointerId);
      drawGuide();
      ctx.strokeStyle = '#1a73e8';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = getPos(e);
      points.push(p);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });

    const endDraw = () => {
      if (!drawing) return;
      drawing = false;
      if (points.length >= 18) {
        st.className = 'status-line';
        st.textContent = '绘制完成后点击“提交画作”';
      }
    };
    canvas.addEventListener('pointerup', endDraw);
    canvas.addEventListener('pointercancel', endDraw);

    clearBtn.onclick = () => {
      sfx.click();
      points = [];
      drawGuide();
      st.textContent = '';
    };

    checkBtn.onclick = () => {
      if (points.length < 18) {
        rescue.recordError('线条过短，请完整画一圈');
        return;
      }
      const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
      const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
      const dists = points.map((p) => Math.hypot(p.x - cx, p.y - cy));
      const avgR = dists.reduce((s, d) => s + d, 0) / dists.length;
      if (avgR < 28) {
        rescue.recordError('圆形过小，请放大绘制');
        return;
      }
      const closeGap = Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y);
      if (closeGap > avgR * 0.9) {
        rescue.recordError('圆形未闭合');
        return;
      }
      const variance = dists.reduce((s, d) => s + Math.abs(d - avgR), 0) / dists.length;
      const score = Math.max(0, Math.round((1 - variance / avgR) * 100));

      const minScore = isHard() ? 72 : 62;
      const maxScore = isHard() ? 90 : 95;
      if (score >= maxScore) {
        rescue.recordError(`圆度 ${score}%，过于规则（需低于 ${maxScore}%）`);
      } else if (score < minScore) {
        rescue.recordError(`圆度 ${score}%，形状不够接近圆形（需 ≥ ${minScore}%）`);
      } else {
        st.className = 'status-line ok';
        st.textContent = `圆度 ${score}%，核验通过`;
        passLevel();
      }
    };
  }

  // 5. 微信群潜台词翻译
  function levelWechatSubtext(box) {
    const questions = [
      {
        sender: '老板（22:48 发在工作群）',
        msg: '“辛苦大家，这个方案整体不错，就是感觉还差一点意思，明天一早再微调一版吧。”',
        options: [
          '确实只要改两个字就行',
          '准备通宵重写整个方案',
          '老板夸我很棒，早点睡觉'
        ],
        correct: 1,
        err: '在这个语境里，“微调”通常不是微调。'
      },
      {
        sender: '很久没联系的同学',
        msg: '“在吗？最近忙啥呢？”',
        options: [
          '纯粹想关心一下我的近况',
          '大概率要借钱、砍一刀或发结婚请帖',
          '准备约我一起免费旅游'
        ],
        correct: 1,
        err: '这类开场白通常还有后续请求。'
      }
    ];
    if (isHard()) {
      questions.push({
        sender: '领导（单发给你）',
        msg: '“呵呵，好的 🙂”',
        options: [
          '领导心情超好，对我微微一笑',
          '完蛋了，他已经准备找我谈心了',
          '单纯手滑点错了表情'
        ],
        correct: 1,
        err: '这个表情在多数中文语境里不算友好。'
      });
    }

    let qIdx = 0;
    const chatBox = $('div', 'chat-box');
    const senderEl = $('div', 'chat-sender');
    const bubbleEl = $('div', 'chat-bubble');
    chatBox.appendChild(senderEl);
    chatBox.appendChild(bubbleEl);
    box.appendChild(chatBox);

    const list = $('div', 'option-list');
    box.appendChild(list);
    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(box, '按常见中文语境理解，选择最接近真实含义的一项。');

    function renderQ() {
      const q = questions[qIdx];
      senderEl.textContent = `${q.sender}（${qIdx + 1}/${questions.length}）`;
      bubbleEl.textContent = q.msg;
      list.innerHTML = '';
      q.options.forEach((opt, i) => {
        const btn = $('button', 'option-btn chat-option', opt);
        btn.onclick = () => {
          if (btn.disabled) return;
          if (i === q.correct) {
            btn.classList.add('right');
            list.querySelectorAll('button').forEach((b) => { b.disabled = true; });
            qIdx += 1;
            if (qIdx >= questions.length) {
              st.className = 'status-line ok';
              st.textContent = '消息理解核验通过';
              passLevel();
            } else {
              sfx.ok(1);
              st.className = 'status-line ok';
              st.textContent = '回答正确';
              setTimeout(renderQ, 420);
            }
          } else {
            btn.classList.add('wrong');
            btn.disabled = true;
            rescue.recordError(q.err);
          }
        };
        list.appendChild(btn);
      });
    }
    renderQ();
  }

  // 6. 电商满减凑单心算
  function levelDiscountMath(box) {
    box.appendChild($('p', 'captcha-sub', '规则：满 300 元减 50 元。当前购物车 248 元，请选择最省钱且满足门槛的凑单项。'));

    const items = shuffle([
      { label: '凑单纸巾（49 元）→ 合计 297 元', right: false, err: '297 元未达到 300 元门槛。' },
      { label: '凑单垃圾袋（53 元）→ 合计 301 元', right: true },
      { label: '凑单蓝牙耳机（199 元）→ 合计 447 元', right: false, err: '这件商品明显超出凑单所需金额。' },
      { label: '算了不买了，直接关掉购物 App', right: false, err: '这确实省钱，但不符合本题要求。' }
    ]);

    const list = $('div', 'option-list product-list');
    box.appendChild(list);
    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(box, '300 - 248 = 52，选刚好 ≥ 52 元且最便宜的那个。');

    items.forEach((it) => {
      const btn = $('button', 'option-btn product-option');
      const word = it.label.includes('纸巾') ? '纸' : it.label.includes('垃圾袋') ? '袋' : it.label.includes('耳机') ? '机' : '退';
      const parts = it.label.split('→');
      btn.innerHTML = `<span class="product-thumb">${word}</span><span class="product-info"><b>${parts[0].trim()}</b><small>${(parts[1] || '').trim()}</small></span>`;
      btn.onclick = () => {
        if (btn.disabled) return;
        if (it.right) {
          btn.classList.add('right');
          list.querySelectorAll('button').forEach((b) => { b.disabled = true; });
          st.className = 'status-line ok';
          st.textContent = '计算正确，核验通过';
          passLevel();
        } else {
          btn.classList.add('wrong');
          btn.disabled = true;
          rescue.recordError(it.err);
        }
      };
      list.appendChild(btn);
    });
  }

  // 7. 找没有被 AI 味污染的句子
  function levelSpotHumanText(box) {
    box.appendChild($('p', 'captcha-sub', '下面 4 句话中只有一句最像真人所写，请找出来：'));

    const items = shuffle([
      {
        label: '“首先，我们需要对齐颗粒度，赋能业务闭环；其次，打造差异化抓手；综上所述，未来可期。”',
        right: false,
        err: '这句话的模板痕迹过重。'
      },
      {
        label: '“真服了，外卖点了个微辣结果辣得我直喝冰水，明天再也不点这家了。”',
        right: true
      },
      {
        label: '“好的，非常理解您的心情！关于这个问题，我们可以从以下三个维度来拆解探讨：”',
        right: false,
        err: '这更像客服模板，不像日常表达。'
      },
      {
        label: '“在这个充满机遇与挑战的时代，让我们携手共进，书写更加辉煌的篇章。”',
        right: false,
        err: '这更像自动生成的结尾。'
      }
    ]);

    const list = $('div', 'option-list quote-list');
    box.appendChild(list);
    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(box, '选择更像日常表达、模板痕迹最少的一句。');

    items.forEach((it) => {
      const btn = $('button', 'option-btn', it.label);
      btn.onclick = () => {
        if (btn.disabled) return;
        if (it.right) {
          btn.classList.add('right');
          list.querySelectorAll('button').forEach((b) => { b.disabled = true; });
          st.className = 'status-line ok';
          st.textContent = '选择正确，核验通过';
          passLevel();
        } else {
          btn.classList.add('wrong');
          btn.disabled = true;
          rescue.recordError(it.err);
        }
      };
      list.appendChild(btn);
    });
  }

  // 8. 忍耐测试：千万别点红按钮
  function levelDontPress(box) {
    const totalSec = isHard() ? 8 : 5;
    box.appendChild($('p', 'captcha-sub', '等待核验完成。倒计时结束前，不要点击红色按钮。'));

    const timerText = $('div', 'captcha-instruction', `剩余忍耐时间：${totalSec} 秒`);
    timerText.style.textAlign = 'center';
    box.appendChild(timerText);

    const barTrack = $('div', 'countdown-bar-track');
    const barFill = $('div', 'countdown-bar-fill');
    barTrack.appendChild(barFill);
    box.appendChild(barTrack);

    const btn = $('button', 'tempt-btn', '点我直接跳过全关！');
    box.appendChild(btn);

    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(box, `把手从屏幕上移开，等 ${totalSec} 秒倒计时归零就行！`);

    const baits = [
      '点我直接跳过全关！',
      '别人都在点，真的不点吗？',
      '其实点一下立刻给 100% 含人量！',
      '倒计时卡住了？点我刷新！',
      '最后几秒，别忍了快点吧！'
    ];

    let left = totalSec;
    const iv = setInterval(() => {
      left -= 1;
      barFill.style.width = `${Math.max(0, Math.round((left / totalSec) * 100))}%`;
      if (left > 0) {
        sfx.tick();
        timerText.textContent = `剩余忍耐时间：${left} 秒`;
        btn.textContent = baits[(totalSec - left) % baits.length];
      } else {
        clearInterval(iv);
        timerText.textContent = '等待完成，核验通过';
        btn.disabled = true;
        btn.style.opacity = '0.5';
        st.className = 'status-line ok';
        st.textContent = '未检测到异常点击';
        passLevel();
      }
    }, 1000);

    activeCleanup = () => clearInterval(iv);

    btn.onclick = () => {
      left = totalSec;
      barFill.style.width = '100%';
      timerText.textContent = `剩余忍耐时间：${totalSec} 秒（已重置）`;
      btn.textContent = baits[0];
      rescue.recordError(`检测到异常点击，倒计时已重置`);
    };
  }

  // 9. 套娃红绿灯验证码
  function levelNestedTraffic(box) {
    box.appendChild($('p', 'captcha-sub', '点击所有包含“红绿灯”的格子。点中后格子会继续分裂，直到没有红绿灯为止：'));

    const grid = $('div', 'nested-grid');
    box.appendChild(grid);

    const row = $('div', 'verify-row');
    const verifyBtn = $('button', 'primary-btn', '确认全部选完');
    row.appendChild(verifyBtn);
    box.appendChild(row);

    const st = $('div', 'status-line');
    box.appendChild(st);
    const rescue = attachRescue(box, '先展开包含红绿灯的格子，再选中最终的小格子，最后点击确认。');

    // 2x2 树结构：普通分裂 2 格，地狱分裂 3 格
    const tree = [
      isHard()
        ? {
            split: false,
            icon: '🚦',
            children: [
              { icon: '🚗', hasLight: false, sel: false },
              { icon: '🚦', hasLight: true, sel: false },
              { icon: '🚦', hasLight: true, sel: false },
              { icon: '🏢', hasLight: false, sel: false }
            ]
          }
        : { icon: '🚗', hasLight: false },
      {
        split: false,
        icon: '🚦',
        children: [
          { icon: '🚦', hasLight: true, sel: false },
          { icon: '🌳', hasLight: false, sel: false },
          { icon: '🏢', hasLight: false, sel: false },
          { icon: '🚦', hasLight: true, sel: false }
        ]
      },
      {
        split: false,
        icon: '🚦',
        children: [
          { icon: '🚕', hasLight: false, sel: false },
          { icon: '🚦', hasLight: true, sel: false },
          { icon: '🚲', hasLight: false, sel: false },
          { icon: '☁️', hasLight: false, sel: false }
        ]
      },
      { icon: '🌳', hasLight: false }
    ];

    function renderGrid() {
      grid.innerHTML = '';
      tree.forEach((node) => {
        const cell = $('div', 'nested-cell');
        if (!node.children) {
          cell.classList.add('leaf');
          cell.textContent = node.icon;
          if (node.sel) cell.classList.add('selected');
          cell.onclick = () => {
            sfx.click();
            node.sel = !node.sel;
            renderGrid();
          };
        } else if (!node.split) {
          cell.classList.add('leaf');
          cell.innerHTML = `<span>${node.icon}</span><span style="font-size:11px;color:#6b7280;">点击放大</span>`;
          cell.onclick = () => {
            sfx.click();
            node.split = true;
            renderGrid();
          };
        } else {
          cell.classList.add('split');
          node.children.forEach((child) => {
            const subCell = $('div', 'nested-cell leaf');
            subCell.style.fontSize = '20px';
            subCell.textContent = child.icon;
            if (child.sel) subCell.classList.add('selected');
            subCell.onclick = (e) => {
              e.stopPropagation();
              sfx.click();
              child.sel = !child.sel;
              renderGrid();
            };
            cell.appendChild(subCell);
          });
        }
        grid.appendChild(cell);
      });
    }

    renderGrid();

    verifyBtn.onclick = () => {
      const allSplit = tree.every((n) => !n.children || n.split);
      if (!allSplit) {
        rescue.recordError('仍有包含红绿灯的格子未展开');
        return;
      }
      const leaves = [];
      tree.forEach((n) => {
        if (n.children) leaves.push(...n.children);
        else leaves.push(n);
      });
      const ok = leaves.every((l) => Boolean(l.sel) === Boolean(l.hasLight));
      if (ok) {
        st.className = 'status-line ok';
        st.textContent = '红绿灯识别完成';
        passLevel();
      } else {
        rescue.recordError('存在误选或漏选，请检查所有红绿灯格子');
      }
    };
  }

  // 10. 终极人类灵魂拷问
  function levelSoulQuestion(box) {
    box.appendChild($('p', 'captcha-sub', '最后确认：手机电量只剩 1%，又没带充电宝。这时微信弹出重要消息，你会怎么做？'));

    const choices = [
      { label: '赶紧回一句“马上说”，然后眼睁睁看着它关机', tag: '先回消息的人' },
      { label: '盯着屏幕，希望这 1% 能再多撑一会儿', tag: '相信玄学的人' },
      { label: '反正快没电了，不如先看看热搜', tag: '先吃瓜的人' },
      { label: '假装没看见，明天再解释', tag: '明天再解释的人' }
    ];

    const list = $('div', 'option-list scenario-list');
    box.appendChild(list);
    const st = $('div', 'status-line');
    box.appendChild(st);
    attachRescue(box, '这题没有标准答案，选最像你本人干的事就行。');

    choices.forEach((c) => {
      const btn = $('button', 'option-btn', c.label);
      btn.onclick = () => {
        if (btn.disabled) return;
        btn.classList.add('right');
        list.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        state.soulTag = c.tag;
        st.className = 'status-line ok';
        st.textContent = `行为特征已记录，正在生成验证结果…`;
        passLevel();
      };
      list.appendChild(btn);
    });
  }

  function copyTextCompat(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  // ================= 证书结算页（Canvas 2D 原生海报 + 微信群裂变套件） =================

  function renderCertificate(box) {
    clearTimeout(rescueTimer);
    sfx.stamp();

    const isPreview = state.metrics.length === 0;
    const totalTimeSec = isPreview ? null : Math.max(1, Math.round((Date.now() - state.startTime) / 1000));
    const timeLabel = isPreview ? '未计时' : `${totalTimeSec} 秒`;
    const skippedCount = state.metrics.filter((m) => m.skipped).length;
    const hintCount = state.metrics.filter((m) => m.hintUsed).length;

    const hard = isHard();
    const errPenalty = hard ? 6 : 4;
    let humanPct = isPreview
      ? (hard ? 88 : 92)
      : (99 - state.totalErrors * errPenalty - skippedCount * 10 - hintCount * 3);
    if (!isPreview && totalTimeSec < 20) humanPct -= 12;
    humanPct = Math.max(15, Math.min(99, humanPct));

    let rank = hard ? '地狱幸存者' : '纯度很高的活人';
    if (humanPct < 55) rank = '机器人味有点重';
    else if (humanPct < 75) rank = '疑似真人';
    else if (humanPct < 88) rank = hard ? '普通人类，但命硬' : '普通人类';

    let hardest = state.metrics[0] || { title: '人机核验', errors: 0, timeMs: 0 };
    state.metrics.forEach((m) => {
      const scoreM = m.errors * 10000 + m.timeMs;
      const scoreH = hardest.errors * 10000 + hardest.timeMs;
      if (scoreM > scoreH) hardest = m;
    });

    const certSeed = (totalTimeSec || 66) * 73 + state.totalErrors * 19 + humanPct * 11;
    const certNo = `CN-${new Date().getFullYear()}-${String(1000 + (certSeed % 8999))}`;
    const roast = isPreview
      ? '这是证书预览。完整通过 10 项验证后，这里会显示真实结果。'
      : (state.totalErrors === 0
          ? `10 项验证用时 ${totalTimeSec} 秒，没有异常记录。系统暂时找不到反驳证据。`
          : `在「${hardest.title}」出现 ${hardest.errors} 次异常。总体仍像人类，但过程不太稳定。`);

    // 行为维度（按真实关卡异常数计算）
    const getDim = (id, base) => {
      const m = state.metrics.find((x) => x.id === id);
      if (!m) return base;
      if (m.skipped) return 45;
      return Math.max(25, Math.min(99, 96 - m.errors * 18 - (m.hintUsed ? 8 : 0)));
    };
    const dims = [
      { label: '广告识别', val: getDim('fake-close', 88) },
      { label: '滑块稳定性', val: getDim('ticket-slider', 85) },
      { label: '语境理解', val: getDim('wechat-subtext', 90) },
      { label: '冲动控制', val: getDim('dont-press', 82) }
    ];

    // 昵称定制条
    let savedNick = '';
    try { savedNick = localStorage.getItem('not-a-robot-nick') || ''; } catch (_) {}

    if (!isPreview) {
      const recordStatus = saveRecord(hard ? 'hard' : 'normal', humanPct, totalTimeSec);
      if (recordStatus === 'first') {
        box.appendChild($('div', 'new-record-badge', hard ? '首次通关地狱模式' : '首次完成验证'));
      } else if (recordStatus === 'record') {
        box.appendChild($('div', 'new-record-badge', hard ? '刷新地狱模式本地最好成绩' : '刷新本地最好成绩'));
      }
    }

    const nickRow = $('div', 'cert-nick-row');
    const nickInput = $('input', 'cert-nick-input');
    nickInput.type = 'text';
    nickInput.maxLength = 12;
    nickInput.setAttribute('aria-label', '群昵称');
    nickInput.placeholder = '名字（可留空）';
    nickInput.value = savedNick;
    const nickApplyBtn = $('button', 'secondary-btn', '确认');
    nickRow.appendChild(nickInput);
    nickRow.appendChild(nickApplyBtn);
    box.appendChild(nickRow);

    const img = document.createElement('img');
    img.className = 'poster-preview';
    img.decoding = 'async';
    img.alt = '我不是人机认证证书';
    box.appendChild(img);

    let lastDataUrl = '';
    function drawPoster(nickname) {
      const displayName = (nickname || '').trim() || '未署名用户';
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1240;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = hard ? '#090d16' : '#eef2f7';
      ctx.fillRect(0, 0, 720, 1240);

      ctx.fillStyle = hard ? '#111827' : '#ffffff';
      roundRect(ctx, 32, 32, 656, 1176, 28);
      ctx.fill();
      ctx.strokeStyle = hard ? '#d97706' : '#cbd5e1';
      ctx.lineWidth = hard ? 4 : 3;
      ctx.stroke();

      // 顶部验证头
      ctx.fillStyle = hard ? '#1e293b' : '#1a73e8';
      roundRectTop(ctx, 32, 32, 656, 152, 28);
      ctx.fill();

      ctx.fillStyle = hard ? '#fbbf24' : 'rgba(255,255,255,0.88)';
      ctx.font = 'bold 21px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('HUMAN VERIFICATION RESULT', 68, 86);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 40px -apple-system, PingFang SC, sans-serif';
      ctx.fillText(hard ? '我不是人机 · 地狱验证结果' : '我不是人机 · 验证结果', 68, 144);

      // 受测人与编号
      ctx.fillStyle = hard ? '#94a3b8' : '#64748b';
      ctx.font = '22px -apple-system, PingFang SC, sans-serif';
      ctx.fillText(`受测人：${displayName}`, 68, 228);
      ctx.textAlign = 'right';
      ctx.fillText(`编号 ${certNo}`, 652, 228);
      ctx.textAlign = 'left';

      // 含人量主数字
      ctx.fillStyle = hard ? '#cbd5e1' : '#475569';
      ctx.font = '24px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('经 10 项行为核验，含人量为', 68, 274);

      ctx.fillStyle = hard ? '#fbbf24' : '#1a73e8';
      ctx.font = 'bold 120px -apple-system, PingFang SC, sans-serif';
      ctx.fillText(`${humanPct}%`, 64, 398);

      // 认证等级徽章
      ctx.fillStyle = hard ? 'rgba(251,191,36,0.16)' : '#e8f0fe';
      roundRect(ctx, 68, 426, 410, 56, 14);
      ctx.fill();
      ctx.fillStyle = hard ? '#fcd34d' : '#1967d2';
      ctx.font = 'bold 26px -apple-system, PingFang SC, sans-serif';
      ctx.fillText(`认证结论：${rank}`, 88, 463);

      // 双圈印章
      ctx.save();
      ctx.translate(550, 368);
      ctx.rotate(-0.22);
      ctx.strokeStyle = hard ? '#f59e0b' : '#d93025';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 60, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = hard ? '#fbbf24' : '#d93025';
      ctx.font = 'bold 24px -apple-system, PingFang SC, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('非人机', 0, -4);
      ctx.font = 'bold 19px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('核验通过', 0, 25);
      ctx.restore();

      // 三项核心数据条
      ctx.fillStyle = hard ? '#1e293b' : '#f8fafc';
      roundRect(ctx, 68, 506, 584, 124, 16);
      ctx.fill();
      ctx.strokeStyle = hard ? '#334155' : '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.stroke();

      const stats = [
        ['通关耗时', timeLabel],
        ['异常次数', `${state.totalErrors} 次`],
        ['行为特征', state.soulTag]
      ];
      stats.forEach((item, i) => {
        const sx = 94 + i * 190;
        ctx.fillStyle = hard ? '#94a3b8' : '#64748b';
        ctx.font = '20px -apple-system, PingFang SC, sans-serif';
        ctx.fillText(item[0], sx, 548);
        ctx.fillStyle = hard ? '#f8fafc' : '#0f172a';
        ctx.font = 'bold 24px -apple-system, PingFang SC, sans-serif';
        ctx.fillText(item[1], sx, 594);
      });

      // 四维人味诊断进度条
      ctx.fillStyle = hard ? '#fbbf24' : '#0f172a';
      ctx.font = 'bold 24px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('行为维度：', 68, 682);

      dims.forEach((d, i) => {
        const y = 720 + i * 48;
        ctx.fillStyle = hard ? '#cbd5e1' : '#334155';
        ctx.font = '21px -apple-system, PingFang SC, sans-serif';
        ctx.fillText(d.label, 68, y);

        const barX = 250;
        const barW = 320;
        ctx.fillStyle = hard ? '#1e293b' : '#e2e8f0';
        roundRect(ctx, barX, y - 16, barW, 18, 9);
        ctx.fill();

        ctx.fillStyle = hard ? '#f59e0b' : '#1a73e8';
        roundRect(ctx, barX, y - 16, Math.max(24, Math.round((barW * d.val) / 100)), 18, 9);
        ctx.fill();

        ctx.fillStyle = hard ? '#fcd34d' : '#1e293b';
        ctx.font = 'bold 20px -apple-system, PingFang SC, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`${d.val}%`, 648, y);
        ctx.textAlign = 'left';
      });

      // 毒舌评语
      ctx.fillStyle = hard ? '#fbbf24' : '#0f172a';
      ctx.font = 'bold 24px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('系统备注：', 68, 940);
      ctx.fillStyle = hard ? '#e2e8f0' : '#334155';
      ctx.font = '24px -apple-system, PingFang SC, sans-serif';
      wrapText(ctx, roast, 68, 982, 584, 36);

      // 底部真实可扫 QR 与引导（无诱导强制分享）
      const shareUrl = location.href;
      ctx.strokeStyle = hard ? '#334155' : '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(68, 1044);
      ctx.lineTo(652, 1044);
      ctx.stroke();

      ctx.fillStyle = hard ? '#e2e8f0' : '#0f172a';
      ctx.font = 'bold 23px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('扫码或长按识别，打开同一验证', 68, 1096);
      ctx.fillStyle = hard ? '#94a3b8' : '#64748b';
      ctx.font = '18px -apple-system, PingFang SC, sans-serif';
      ctx.fillText('《我不是人机》行为验证结果', 68, 1132);
      const displayUrl = shareUrl.length > 36 ? `${shareUrl.slice(0, 35)}…` : shareUrl;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '15px monospace';
      ctx.fillText(displayUrl, 68, 1166);

      // 纯本地生成真实可扫描 QR 码（白底静区，方便微信长按识别）
      drawQrToCanvas(ctx, shareUrl, 516, 1058, 134);

      lastDataUrl = canvas.toDataURL('image/png');
      img.src = lastDataUrl;
    }

    drawPoster(savedNick);

    const applyNick = () => {
      sfx.click();
      const val = nickInput.value.trim();
      try { localStorage.setItem('not-a-robot-nick', val); } catch (_) {}
      drawPoster(val);
      st.className = 'status-line ok';
      st.textContent = val ? `证书已更新为「${val}」。` : '已恢复默认称呼。';
    };
    nickApplyBtn.onclick = applyNick;
    nickInput.onkeydown = (e) => { if (e.key === 'Enter') applyNick(); };

    box.appendChild($('p', 'poster-tip', '长按图片可保存。朋友扫码会打开同一个验证。'));

    // 3 种群聊风格文案切换（自动附带当前游戏链接）
    const shareUrl = location.href;
    const timeTextForShare = isPreview ? '刚看了一下证书预览' : `用了 ${totalTimeSec} 秒，异常 ${state.totalErrors} 次`;
    const copyTemplates = [
      {
        name: '简短',
        text: () => `这个“我不是人机”测出我的含人量是 ${humanPct}%。你来试试：\n${shareUrl}`
      },
      {
        name: '随意',
        text: () => `刚做完 10 项人类验证，含人量 ${humanPct}%。不算难，就是有点烦。\n${shareUrl}`
      },
      {
        name: '吐槽',
        text: () => `这个“我不是人机”有点离谱${isPreview ? '' : `，我在「${hardest.title}」卡了好几次`}，最后含人量 ${humanPct}%。\n${shareUrl}`
      }
    ];

    let activeCopyIdx = 0;
    const tabs = $('div', 'copy-style-tabs');
    const previewBox = $('div', 'share-preview-box');

    function syncCopyPreview() {
      previewBox.textContent = copyTemplates[activeCopyIdx].text();
      tabs.querySelectorAll('.copy-tab').forEach((t, i) => {
        t.classList.toggle('active', i === activeCopyIdx);
      });
    }

    copyTemplates.forEach((tpl, i) => {
      const tab = $('button', 'copy-tab', tpl.name);
      tab.onclick = () => {
        sfx.click();
        activeCopyIdx = i;
        syncCopyPreview();
      };
      tabs.appendChild(tab);
    });
    box.appendChild(tabs);
    box.appendChild(previewBox);
    syncCopyPreview();

    const actions = $('div', 'poster-actions');
    const copyBtn = $('button', 'primary-btn full-span', '复制上方文案');
    const saveBtn = $('button', 'secondary-btn', '保存证书图片');
    const replayBtn = $('button', 'secondary-btn', hard ? '切回普通模式' : '试试地狱模式');
    actions.appendChild(copyBtn);
    actions.appendChild(saveBtn);
    actions.appendChild(replayBtn);
    box.appendChild(actions);

    const st = $('div', 'status-line');
    box.appendChild(st);

    copyBtn.onclick = async () => {
      sfx.click();
      const txt = copyTemplates[activeCopyIdx].text();
      const ok = await copyTextCompat(txt);
      if (ok) {
        st.className = 'status-line ok';
        st.textContent = '文案已复制。';
      } else {
        st.className = 'status-line';
        st.textContent = '请长按上方虚线框内的文案手动复制。';
      }
    };

    saveBtn.onclick = () => {
      sfx.click();
      try {
        const a = document.createElement('a');
        a.href = lastDataUrl;
        a.download = `我不是人机-${hard ? '地狱验证' : '验证结果'}-${humanPct}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        st.className = 'status-line ok';
        st.textContent = '已触发下载；如微信内无法直接下载，请长按证书图片保存。';
      } catch (_) {
        st.className = 'status-line';
        st.textContent = '请直接长按上方证书图片保存到相册。';
      }
    };

    replayBtn.onclick = () => {
      sfx.click();
      state.difficulty = hard ? 'normal' : 'hard';
      resetGame();
    };
  }

  // ================= 纯本地零依赖 QR 码生成器（ISO/IEC 18004 Byte 模式, ECC L, V1-V10） =================
  const QR_SPEC = [
    null,
    { data: 19, ecc: 7, blocks: [[1, 19]], align: [] },
    { data: 34, ecc: 10, blocks: [[1, 34]], align: [6, 18] },
    { data: 55, ecc: 15, blocks: [[1, 55]], align: [6, 22] },
    { data: 80, ecc: 20, blocks: [[1, 80]], align: [6, 26] },
    { data: 108, ecc: 26, blocks: [[1, 108]], align: [6, 30] },
    { data: 136, ecc: 18, blocks: [[2, 68]], align: [6, 34] },
    { data: 156, ecc: 20, blocks: [[2, 78]], align: [6, 22, 38], vbits: 0x07C94 },
    { data: 194, ecc: 24, blocks: [[2, 97]], align: [6, 24, 42], vbits: 0x085BC },
    { data: 232, ecc: 30, blocks: [[2, 116]], align: [6, 26, 46], vbits: 0x09A99 },
    { data: 274, ecc: 18, blocks: [[2, 68], [2, 69]], align: [6, 28, 50], vbits: 0x0A4D3 }
  ];
  const QR_FMT_L = [0x77C4, 0x72F3, 0x7DAA, 0x789D, 0x662F, 0x6318, 0x6C41, 0x6976];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i += 1) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, eccLen) {
    const gen = rsGenerator(eccLen);
    const buf = data.concat(new Array(eccLen).fill(0));
    for (let i = 0; i < data.length; i += 1) {
      const coef = buf[i];
      if (coef !== 0) {
        for (let j = 1; j < gen.length; j += 1) {
          buf[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return buf.slice(data.length);
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    const out = [];
    for (let i = 0; i < str.length; i += 1) out.push(str.charCodeAt(i) & 0xFF);
    return out;
  }

  function makeQrMatrix(text) {
    const bytes = utf8Bytes(text);
    let ver = 1;
    for (; ver <= 10; ver += 1) {
      const cap = QR_SPEC[ver].data - (ver >= 10 ? 3 : 2);
      if (bytes.length <= cap) break;
    }
    if (ver > 10) return null;
    const spec = QR_SPEC[ver];
    const size = ver * 4 + 17;

    // 构造位流（Byte 模式 0100）
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, ver >= 10 ? 16 : 8);
    bytes.forEach((b) => pushBits(b, 8));
    const maxBits = spec.data * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
      codewords.push(byte);
    }
    let padIdx = 0;
    while (codewords.length < spec.data) {
      codewords.push(padIdx % 2 === 0 ? 0xEC : 0x11);
      padIdx += 1;
    }

    // 分块生成 RS 纠错码并交织
    const dataBlocks = [];
    const eccBlocks = [];
    let offset = 0;
    spec.blocks.forEach(([cnt, len]) => {
      for (let b = 0; b < cnt; b += 1) {
        const slice = codewords.slice(offset, offset + len);
        offset += len;
        dataBlocks.push(slice);
        eccBlocks.push(rsRemainder(slice, spec.ecc));
      }
    });
    const interleaved = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i += 1) {
      dataBlocks.forEach((b) => { if (i < b.length) interleaved.push(b[i]); });
    }
    for (let i = 0; i < spec.ecc; i += 1) {
      eccBlocks.forEach((b) => interleaved.push(b[i]));
    }

    // 初始化矩阵与功能区标记
    const mat = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const setFunc = (r, c, v) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        mat[r][c] = v ? 1 : 0;
        isFunc[r][c] = 1;
      }
    };

    // 定位图形 + 分隔符
    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr += 1) {
        for (let dc = -1; dc <= 7; dc += 1) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r, c, dark ? 1 : 0);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // 时序图形
    for (let i = 8; i < size - 8; i += 1) {
      setFunc(6, i, i % 2 === 0 ? 1 : 0);
      setFunc(i, 6, i % 2 === 0 ? 1 : 0);
    }

    // 对齐图形
    spec.align.forEach((ar) => {
      spec.align.forEach((ac) => {
        if (isFunc[ar][ac]) return;
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(ar + dr, ac + dc, dark ? 1 : 0);
          }
        }
      });
    });

    // 暗模块与格式/版本保留区
    setFunc(size - 8, 8, 1);
    for (let i = 0; i <= 8; i += 1) {
      if (!isFunc[8][i]) setFunc(8, i, 0);
      if (!isFunc[i][8]) setFunc(i, 8, 0);
    }
    for (let i = size - 8; i < size; i += 1) {
      if (!isFunc[8][i]) setFunc(8, i, 0);
      if (!isFunc[i][8]) setFunc(i, 8, 0);
    }
    if (spec.vbits) {
      for (let i = 0; i < 18; i += 1) {
        const bit = (spec.vbits >> i) & 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunc(r, c, bit);
        setFunc(c, r, bit);
      }
    }

    // 按蛇形顺序填入数据位
    let bitIdx = 0;
    const totalBits = interleaved.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = (((right + 1) >> 1) & 1) === 0;
      for (let step = 0; step < size; step += 1) {
        const r = upward ? (size - 1 - step) : step;
        for (let j = 0; j < 2; j += 1) {
          const c = right - j;
          if (isFunc[r][c]) continue;
          let dark = 0;
          if (bitIdx < totalBits) {
            dark = (interleaved[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx += 1;
          }
          mat[r][c] = dark;
        }
      }
    }

    // 评估 8 种掩码，选取罚分最低者
    const maskFn = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    let bestMask = 0;
    let bestPenalty = Infinity;
    let bestMat = null;
    for (let m = 0; m < 8; m += 1) {
      const cand = mat.map((row, r) => row.map((v, c) => (isFunc[r][c] ? v : (v ^ (maskFn[m](r, c) ? 1 : 0)))));
      // 写入格式信息位
      const fmt = QR_FMT_L[m];
      for (let i = 0; i <= 5; i += 1) cand[8][i] = (fmt >> (14 - i)) & 1;
      cand[8][7] = (fmt >> 8) & 1;
      cand[8][8] = (fmt >> 7) & 1;
      cand[7][8] = (fmt >> 6) & 1;
      for (let i = 9; i <= 14; i += 1) cand[14 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i <= 7; i += 1) cand[8][size - 1 - i] = (fmt >> i) & 1;
      for (let i = 0; i <= 6; i += 1) cand[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
      cand[size - 8][8] = 1;

      let penalty = 0;
      let darkCnt = 0;
      for (let r = 0; r < size; r += 1) {
        let runR = 1;
        let runC = 1;
        for (let c = 0; c < size; c += 1) {
          if (cand[r][c]) darkCnt += 1;
          if (c > 0) {
            if (cand[r][c] === cand[r][c - 1]) { runR += 1; if (runR === 5) penalty += 3; else if (runR > 5) penalty += 1; } else runR = 1;
            if (cand[c][r] === cand[c - 1][r]) { runC += 1; if (runC === 5) penalty += 3; else if (runC > 5) penalty += 1; } else runC = 1;
          }
          if (r > 0 && c > 0 && cand[r][c] === cand[r - 1][c] && cand[r][c] === cand[r][c - 1] && cand[r][c] === cand[r - 1][c - 1]) penalty += 3;
        }
      }
      const ratioDiff = Math.abs((darkCnt * 100) / (size * size) - 50);
      penalty += Math.floor(ratioDiff / 5) * 10;
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = m;
        bestMat = cand;
      }
    }
    return bestMat;
  }

  function drawQrToCanvas(ctx, text, x, y, boxSize) {
    const mat = makeQrMatrix(text);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, x, y, boxSize, boxSize, 10);
    ctx.fill();
    if (!mat) return;
    const n = mat.length;
    const quiet = 3;
    const cell = Math.floor(boxSize / (n + quiet * 2));
    const drawW = cell * n;
    const ox = x + Math.floor((boxSize - drawW) / 2);
    const oy = y + Math.floor((boxSize - drawW) / 2);
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (mat[r][c]) ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
      }
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function roundRectTop(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    let line = '';
    let curY = y;
    for (let i = 0; i < text.length; i += 1) {
      const testLine = line + text[i];
      if (ctx.measureText(testLine).width > maxWidth && i > 0) {
        ctx.fillText(line, x, curY);
        line = text[i];
        curY += lineHeight;
      } else {
        line = testLine;
      }
    }
    if (line) ctx.fillText(line, x, curY);
  }

  const levels = [
    { id: 'checkbox', title: '人机核验', sub: '身份验证', fn: levelCheckbox },
    { id: 'fake-close', title: '关闭广告', sub: '广告识别', fn: levelFakeClose },
    { id: 'ticket-slider', title: '滑块核验', sub: '行为验证', fn: levelTicketSlider },
    { id: 'human-circle', title: '绘制圆形', sub: '行为验证', fn: levelHumanCircle },
    { id: 'wechat-subtext', title: '消息理解', sub: '语境验证', fn: levelWechatSubtext },
    { id: 'discount-math', title: '凑单计算', sub: '决策验证', fn: levelDiscountMath },
    { id: 'spot-human', title: '文本甄别', sub: '语言验证', fn: levelSpotHumanText },
    { id: 'dont-press', title: '等待核验', sub: '行为验证', fn: levelDontPress },
    { id: 'nested-traffic', title: '红绿灯识别', sub: '图像验证', fn: levelNestedTraffic },
    { id: 'soul-question', title: '最终确认', sub: '行为确认', fn: levelSoulQuestion }
  ];

  function render() {
    clearTimeout(rescueTimer);
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    root.innerHTML = '';
    updateHeader();

    if (state.idx >= levels.length) {
      const box = createCard('', '');
      renderCertificate(box);
      return;
    }

    state.levelStartTime = Date.now();
    ensureMetric(state.idx);
    const lv = levels[state.idx];
    const box = createCard(lv.sub, lv.title);
    lv.fn(box);
    window.scrollTo(0, 0);
  }

  function resetGame() {
    transitioning = false;
    state.idx = 0;
    state.totalErrors = 0;
    state.streak = 0;
    state.maxStreak = 0;
    state.startTime = Date.now();
    state.metrics = [];
    render();
  }

  let resetConfirmTimer = null;
  let resetArmed = false;
  resetBtn.onclick = () => {
    sfx.click();
    if (state.idx > 0 && state.idx < levels.length && !resetArmed) {
      resetArmed = true;
      resetBtn.textContent = '再点一次重开';
      resetBtn.classList.add('confirm-danger');
      clearTimeout(resetConfirmTimer);
      resetConfirmTimer = setTimeout(() => {
        resetArmed = false;
        resetBtn.textContent = '重开测试';
        resetBtn.classList.remove('confirm-danger');
      }, 3000);
      return;
    }
    resetArmed = false;
    clearTimeout(resetConfirmTimer);
    resetBtn.textContent = '重开测试';
    resetBtn.classList.remove('confirm-danger');
    resetGame();
  };

  soundToggleBtn.onclick = () => {
    soundEnabled = !soundEnabled;
    soundToggleBtn.textContent = `音效：${soundEnabled ? '开' : '关'}`;
    soundToggleBtn.setAttribute('aria-pressed', String(soundEnabled));
    if (soundEnabled) sfx.click();
  };

  // 支持 URL 参数 ?level=1..11&mode=hard 跳关调试
  const qs = new URLSearchParams(location.search);
  if (qs.get('mode') === 'hard') state.difficulty = 'hard';
  const qLv = parseInt(qs.get('level') || '1', 10);
  if (!Number.isNaN(qLv) && qLv >= 1 && qLv <= levels.length + 1) {
    state.idx = qLv - 1;
  }

  try {
    localStorage.setItem(STORAGE_KEY, 'ready');
  } catch (_) {}

  render();
})();

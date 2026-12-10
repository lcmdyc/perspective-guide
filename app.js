// ═══════════════════════════════════════════════════════════════
// 常量配置
// ═══════════════════════════════════════════════════════════════
const VP_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed'];

// 五点透视默认采用以画布中心为球心的标准正圆视野（考虑 16:9 画布宽高比，半径取高度的 44%）
const FISHEYE_R_Y = 0.44;
const FISHEYE_R_X = FISHEYE_R_Y * (9 / 16); // 在 16:9 画布上呈正圆球面

const TYPE_CFG = {
  1: { count: 1, names: ['中心灭点'], pos: [[.5, .5]] },
  2: { count: 2, names: ['左灭点', '右灭点'], pos: [[.12, .5], [.88, .5]] },
  3: { count: 3, names: ['左灭点', '右灭点', '第三灭点'], pos: [[.12, .5], [.88, .5], [.5, .08]] },
  5: {
    count: 5,
    names: ['左灭点(西)', '右灭点(东)', '上灭点(天顶)', '下灭点(天底)', '中心灭点(纵深)'],
    pos: [
      [.5 - FISHEYE_R_X, .5],
      [.5 + FISHEYE_R_X, .5],
      [.5, .5 - FISHEYE_R_Y],
      [.5, .5 + FISHEYE_R_Y],
      [.5, .5]
    ]
  }
};
const TYPE_LABELS = { 1: '一点透视', 2: '两点透视', 3: '三点透视', 5: '五点透视(鱼眼)' };
const HVP_IDX     = { 1: [0], 2: [0, 1], 3: [0, 1], 5: [0, 1] };
const DEF_HAL     = (type = 1, idx = 0) => {
  if (type === 5) {
    // 鱼眼模式下合理的默认密度：外圈半球各 14 条弧线，中心纵深放射线 48 条
    const isCtr = idx === 4;
    return {
      hue: 0,
      alpha: isCtr ? .55 : .68,
      lineWidth: 1,
      density: isCtr ? 48 : 14,
      fadeStart: isCtr ? .18 : .12,
      fadeStrength: isCtr ? .85 : .7
    };
  }
  return { hue: 0, alpha: .7, lineWidth: 1, density: 100, fadeStart: .15, fadeStrength: .8 };
};
const MAX_PINS = 4;
const HINTS = {
  normal:  '点击画布添加灭点 · 拖拽移动 · 左右拖动或滚轮调整数值',
  l2p:     '画线模式：在垫图透视线上拖拽绘线（≥2条） · 拖拽端点可微调线迹',
  measure: '测量模式：拖动灭点沿地平线滑动 · 点击空白处标记参考点（最多4个）'
};

// ═══════════════════════════════════════════════════════════════
// 全局状态
// ═══════════════════════════════════════════════════════════════
const S = {
  mode: 'normal', // 'normal' | 'l2p' | 'measure'
  type: 1, vps: [],
  cw: 1, ch: 1,
  bgImg: null, bgOp: .7, bgSc: 100,
  forceH: false, lockY: false,
  lineLen: 3000, clipFisheye: true,
  expW: 1920, expH: 1080, expFmt: 'png',
  dragging: -1, dragOffNX: 0, dragOffNY: 0
};
let L2P = { vpIdx: -1, lines: [], drawing: false, drawStart: null, drawCur: null, result: null, dragEP: null };
let MS  = { mx: 0, my: 0, selVPs: new Set(), inCanvas: false, dragVP: -1, dragOffNX: 0, dragPin: null, pins: [] };

const setStatus = msg => { $('statusTxt').textContent = msg; };

// ═══════════════════════════════════════════════════════════════
// ★ 统一交互模式切换器
// ═══════════════════════════════════════════════════════════════
function setMode(nextMode, opts = {}) {
  S.mode = nextMode;
  S.dragging = -1;
  MS.dragVP = -1; MS.dragPin = null;
  L2P.drawing = false; L2P.dragEP = null;

  const isL2P = nextMode === 'l2p';
  const isMS  = nextMode === 'measure';

  $('l2pPanel').classList.toggle('active', isL2P);
  $('drawBar').classList.toggle('show', isL2P);
  $('cWrap').classList.toggle('draw-mode', isL2P);

  $('measurePanel').classList.toggle('active', isMS);
  $('measureBar').classList.toggle('show', isMS);
  $('cWrap').classList.toggle('measure-mode', isMS);
  $('measureBtn').classList.toggle('measure-active', isMS);

  $('hitOv').style.cursor = 'crosshair';
  $('hint').textContent   = HINTS[nextMode];

  if (isL2P) {
    L2P = { vpIdx: opts.vpIdx, lines: [], drawing: false, drawStart: null, drawCur: null, result: null, dragEP: null };
    $('l2pVPName').textContent = '— ' + S.vps[opts.vpIdx].name;
    updL2P();
  } else if (isMS) {
    MS.pins = [];
    MS.selVPs = new Set(S.vps.map((_, i) => i).filter(i => S.vps[i].visible));
    renderMVList();
    updPinLabel();
    draw();
  } else {
    draw();
  }
}

// ═══════════════════════════════════════════════════════════════
// ★ 唯一灭点坐标写入口
// ═══════════════════════════════════════════════════════════════
function setVP(idx, nx, ny, { fromScrubX = false, fromScrubY = false, redraw = true } = {}) {
  const vp = S.vps[idx];
  if (!vp) return;

  if (nx !== null) vp.nx = nx;
  if (ny !== null && !S.lockY) vp.ny = ny;

  if (S.forceH && !S.lockY && (S.type === 2 || S.type === 3 || S.type === 5) && S.vps.length >= 2 && ny !== null) {
    const other = idx === 0 ? 1 : idx === 1 ? 0 : -1;
    if (other >= 0 && S.vps[other]) {
      S.vps[other].ny = vp.ny;
      $(`sy_${other}`)?.scrub?.setValue(Math.round(S.vps[other].ny * S.ch), false);
    }
  }

  if (!fromScrubX) $(`sx_${idx}`)?.scrub?.setValue(Math.round(vp.nx * S.cw), false);
  if (!fromScrubY) $(`sy_${idx}`)?.scrub?.setValue(Math.round(vp.ny * S.ch), false);

  updateHorizonInfo();
  if (redraw) draw();
}

// ═══════════════════════════════════════════════════════════════
// 初始化 & 自适应画布
// ═══════════════════════════════════════════════════════════════
function init() {
  resizeCv();
  bindScrub('s_imgOp',   { value: 70,   min: 0,   max: 100,  step: 1,  decimals: 0, suffix: '%',  onChange: v => { S.bgOp = v / 100; draw(); } });
  bindScrub('s_imgSc',   { value: 100,  min: 10,  max: 200,  step: 1,  decimals: 0, suffix: '%',  onChange: v => { S.bgSc = v; draw(); } });
  bindScrub('s_lineLen', { value: 3000, min: 200, max: 8000, step: 10, decimals: 0, suffix: 'px', onChange: v => { S.lineLen = v; draw(); } });
  $('clipFisheye').checked = S.clipFisheye;
  setType(1);
  bindCanvasEvents();
  new ResizeObserver(() => { resizeCv(); draw(); }).observe($('canvasOuter'));
  initTour();
}

function onClipFisheye() {
  S.clipFisheye = $('clipFisheye').checked;
  draw();
}

function resizeCv() {
  const r = $('canvasOuter').getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  let w = r.width, h = w * 9 / 16;
  if (h > r.height) { h = r.height; w = h * 16 / 9; }
  w = Math.floor(w); h = Math.floor(h);
  if (w === S.cw && h === S.ch) return;
  $('cWrap').style.width = w + 'px';
  $('cWrap').style.height = h + 'px';
  $('cv').width = w; $('cv').height = h;
  S.cw = w; S.ch = h;
  S.vps.forEach((vp, i) => {
    $(`sx_${i}`)?.scrub?.setValue(Math.round(vp.nx * w), false);
    $(`sy_${i}`)?.scrub?.setValue(Math.round(vp.ny * h), false);
  });
}

// ═══════════════════════════════════════════════════════════════
// 透视类型 & 灭点管理
// ═══════════════════════════════════════════════════════════════
function makeVP(nx, ny, idx, names, type = S.type) {
  return {
    nx, ny,
    name: names[idx] || `VP${idx + 1}`,
    color: VP_COLORS[idx % VP_COLORS.length],
    visible: true,
    hal: DEF_HAL(type, idx)
  };
}

function setType(t) {
  S.type = t;
  $$('.type-btn').forEach(b => b.classList.toggle('active', +b.dataset.t === t));
  $('statusType').textContent = TYPE_LABELS[t];
  $('fisheyeClipRow').style.display = t === 5 ? 'flex' : 'none';
  if (S.mode === 'l2p') setMode('normal');
  initVPs(t); renderVPList(); draw();
  if (S.mode === 'measure') {
    MS.selVPs = new Set(S.vps.map((_, i) => i));
    renderMVList();
  }
}

function initVPs(t) {
  const c = TYPE_CFG[t];
  S.vps = c.pos.map((p, i) => makeVP(p[0], p[1], i, c.names, t));
}
function resetVPs() { initVPs(S.type); renderVPList(); draw(); setStatus('↺ 灭点已重置'); }
function clearAll() {
  if (S.mode !== 'normal') setMode('normal');   // 先退出画线/测量模式，避免 L2P.vpIdx 悬空
  S.vps = []; renderVPList(); draw(); setStatus('✕ 已清除全部灭点');
}

// ═══════════════════════════════════════════════════════════════
// 地平线计算与联动（五点鱼眼同样拥有穿过左-中-右灭点的主视平线）
// ═══════════════════════════════════════════════════════════════
function calcHorizon() {
  const v = S.vps, t = S.type;
  if (!v.length) return null;
  if (t === 1) return { mode: 'h', ny: v[0].ny };
  if (t === 2 || t === 3) {
    if (v.length < 2) return null;
    if (S.forceH) return { mode: 'h', ny: (v[0].ny + v[1].ny) / 2 };
    return { mode: 'l', nx1: v[0].nx, ny1: v[0].ny, nx2: v[1].nx, ny2: v[1].ny };
  }
  if (t === 5 && v.length >= 5) {
    return { mode: 'fisheye', l: v[0], r: v[1], c: v[4] };
  }
  return null;
}

function updateHorizonInfo() {
  const h = calcHorizon(), el = $('horizonInfo');
  if (!h) { el.textContent = '地平线：未放置足够灭点'; return; }
  if (h.mode === 'fisheye') {
    el.textContent = `鱼眼中心视点 · (${(h.c.nx * 100).toFixed(1)}%, ${(h.c.ny * 100).toFixed(1)}%)`;
    return;
  }
  el.textContent = h.mode === 'h'
    ? `水平地平线 · ${(h.ny * 100).toFixed(1)}%`
    : `倾斜地平线 · 左Y=${(h.ny1 * 100).toFixed(1)}% 右Y=${(h.ny2 * 100).toFixed(1)}%`;
}

function onForceH() {
  S.forceH = $('forceH').checked;
  if (S.forceH && S.vps.length >= 2 && !S.lockY) {
    const ny = (S.vps[0].ny + S.vps[1].ny) / 2;
    setVP(0, null, ny, { redraw: false });
    setVP(1, null, ny, { redraw: false });
  }
  updateHorizonInfo(); draw();
}

function onLockY() {
  S.lockY = $('lockY').checked;
  renderVPList();
  setStatus(S.lockY ? '🔒 Y轴已锁定' : '🔓 Y轴已解锁');
}

// ═══════════════════════════════════════════════════════════════
// 灭点面板渲染
// ═══════════════════════════════════════════════════════════════
const FISHEYE_ROLE_BADGE = {
  0: '左纵弧',
  1: '右纵弧',
  2: '上横弧',
  3: '下横弧',
  4: '一点放射'
};

function renderVPList() {
  const list = $('vpList'); list.innerHTML = ''; updateHorizonInfo();
  S.vps.forEach((vp, i) => {
    const isHVP = (HVP_IDX[S.type] || []).includes(i);
    const isCtr = S.type === 5 && i === 4;
    const roleTag = S.type === 5 ? `<span class="badge ${isCtr ? 'purple' : 'gold'}">${FISHEYE_ROLE_BADGE[i]}</span>` : (isHVP ? '<span class="badge gold">⬌</span>' : '');
    const item  = document.createElement('div');
    item.className = 'vp-item' + (isCtr ? ' cvp' : isHVP ? ' hvp' : '');
    item.innerHTML = `
      <div class="vp-header">
        <div class="vp-label">
          <span class="vp-dot" style="background:${vp.color}"></span>${vp.name}
          ${roleTag}
          ${S.lockY ? '<span class="badge gold">🔒Y</span>' : ''}
          <input type="color" value="${vp.color}" onchange="changeColor(${i},this.value)" title="修改灭点颜色">
        </div>
        <div class="vp-actions">
          <button class="vp-l2p" onclick="startL2P(${i})" title="画透视线自动求交点">由线到点</button>
          <button class="vp-tb" id="vtog_${i}" onclick="toggleVis(${i})" title="显示/隐藏该组参考线">${vp.visible ? '👁' : '隐'}</button>
        </div>
      </div>
      <div class="coord-row">
        <div class="coord-cell"><span class="coord-lbl">X</span><div id="sx_${i}"></div></div>
        <div class="coord-cell"><span class="coord-lbl">Y</span><div id="sy_${i}"></div></div>
      </div>
      <hr class="hal-div">
      <div class="hal-row"><span class="hal-lbl">H色相</span><div id="sh_${i}"></div></div>
      <div class="hal-row"><span class="hal-lbl">A透明</span><div id="sa_${i}"></div></div>
      <div class="hal-row"><span class="hal-lbl">L线宽</span><div id="slw_${i}"></div></div>
      <hr class="hal-div">
      <div class="hal-row"><span class="hal-lbl">疏密</span><div id="sdn_${i}"></div></div>
      <div class="hal-row"><span class="hal-lbl">渐隐点</span><div id="sfs_${i}"></div></div>
      <div class="hal-row"><span class="hal-lbl">渐隐强</span><div id="sft_${i}"></div></div>`;
    list.appendChild(item);

    bindScrub(`sx_${i}`, { value: Math.round(vp.nx * S.cw), min: -9999, max: 99999, step: 1, decimals: 0, onChange: v => setVP(i, v / S.cw, null, { fromScrubX: true }) });
    const ys = bindScrub(`sy_${i}`, { value: Math.round(vp.ny * S.ch), min: -9999, max: 99999, step: 1, decimals: 0, onChange: v => setVP(i, null, v / S.ch, { fromScrubY: true }) });
    if (S.lockY) ys?.setLocked(true);

    const maxDensity = (S.type === 5 && !isCtr) ? 64 : 180;
    const halSpecs = [
      [`sh_${i}`,  vp.hal.hue,                         -180, 180,        1,  0, '',  v => { vp.hal.hue = v; }],
      [`sa_${i}`,  Math.round(vp.hal.alpha * 100),        0, 100,        1,  0, '%', v => { vp.hal.alpha = v / 100; }],
      [`slw_${i}`, vp.hal.lineWidth,                     .1,  10,       .1,  1, '',  v => { vp.hal.lineWidth = v; }],
      [`sdn_${i}`, vp.hal.density,                        2, maxDensity, 1,  0, '',  v => { vp.hal.density = v; }],
      [`sfs_${i}`, Math.round(vp.hal.fadeStart * 100),    0, 100,        1,  0, '%', v => { vp.hal.fadeStart = v / 100; }],
      [`sft_${i}`, Math.round(vp.hal.fadeStrength * 100), 0, 100,        1,  0, '%', v => { vp.hal.fadeStrength = v / 100; }]
    ];
    halSpecs.forEach(([id, val, min, max, step, decimals, suffix, apply]) => {
      bindScrub(id, { value: val, min, max, step, decimals, suffix, onChange: v => { apply(v); draw(); } });
    });
  });
}

function toggleVis(i)     { S.vps[i].visible = !S.vps[i].visible; $(`vtog_${i}`).textContent = S.vps[i].visible ? '👁' : '隐'; draw(); }
function changeColor(i,c) { S.vps[i].color = c; renderVPList(); draw(); }
function toggleSec(id, a) { const b = $(id), open = b.style.maxHeight !== '0px'; b.style.maxHeight = open ? '0px' : '4000px'; $(a).classList.toggle('open', !open); }

// ═══════════════════════════════════════════════════════════════
// 参考图片与导出
// ═══════════════════════════════════════════════════════════════
function onDrop(e) {
  e.preventDefault(); $('dropZone').classList.remove('dragover');
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) loadFile(f);
}
function loadImg(e) { const f = e.target.files[0]; if (f) loadFile(f); }
function loadFile(file) {
  const r = new FileReader();
  r.onload = ev => {
    const img = new Image();
    img.onload = () => {
      S.bgImg = img;
      $('imgName').textContent = file.name;
      $('imgName').style.color = 'var(--accent)';
      setStatus(`🖼 已加载图片：${file.name}`);
      draw();
    };
    img.src = ev.target.result;
  };
  r.readAsDataURL(file);
}
function clearImg() {
  S.bgImg = null;
  $('imgName').textContent = '未加载图片';
  $('imgName').style.color = 'var(--text-dimmer)';
  $('imgFile').value = '';
  draw();
}

function selExpSz(b) {
  activateBtnGroup('.exp-sz-btn', b);
  S.expW = +b.dataset.w; S.expH = +b.dataset.h;
}
function selExpFmt(b) {
  activateBtnGroup('.exp-fmt-btn', b);
  S.expFmt = b.dataset.f;
  const cb = $('expTrans');
  if (S.expFmt === 'jpeg') { cb.checked = false; cb.disabled = true; }
  else cb.disabled = false;
}
function exportImg() {
  setStatus('⏳ 正在渲染高清透视图...');
  setTimeout(() => {
    const off = document.createElement('canvas');
    off.width = S.expW; off.height = S.expH;
    renderTo(off, S.expW, S.expH, false);
    const mime = S.expFmt === 'jpeg' ? 'image/jpeg' : S.expFmt === 'webp' ? 'image/webp' : 'image/png';
    const a = document.createElement('a');
    a.href = off.toDataURL(mime, S.expFmt !== 'png' ? 0.95 : undefined);
    a.download = `perspective_guide_${S.expW}x${S.expH}.${S.expFmt === 'jpeg' ? 'jpg' : S.expFmt}`;
    a.click();
    setStatus(`✅ 已导出 ${S.expW}×${S.expH}`);
  }, 40);
}

// ═══════════════════════════════════════════════════════════════
// 由线到点 (L2P) & 测量模式 (Measure)
// ═══════════════════════════════════════════════════════════════
function startL2P(vi)  { setMode('l2p', { vpIdx: vi }); }
function cancelL2P()   { setMode('normal'); }
function confirmL2P() {
  if (!L2P.result) return;
  const idx = L2P.vpIdx, name = S.vps[idx].name;
  setVP(idx, L2P.result.nx, L2P.result.ny, { redraw: false });
  setMode('normal');
  renderVPList(); draw();
  setStatus(`✅ ${name} 已精准移至交点`);
}
function updL2P() {
  const n = L2P.lines.length;
  $('l2pStatus').textContent = n === 0 ? '请在画布上拖拽绘制第 1 条线段…' : n === 1 ? '已绘制 1 条，再画 1 条即可计算交点' : `已绘制 ${n} 条参考线`;
  const ll = $('l2pLines'); ll.innerHTML = '';
  L2P.lines.forEach((ln, i) => {
    const d = document.createElement('div'); d.className = 'l2p-line';
    d.innerHTML = `<span>线段${i + 1}: (${Math.round(ln.x1)},${Math.round(ln.y1)}) → (${Math.round(ln.x2)},${Math.round(ln.y2)})</span><span class="l2p-del" onclick="delL2PLine(${i})">✕</span>`;
    ll.appendChild(d);
  });
  const re = $('l2pResult'), cb = $('l2pConfirm');
  const pt = n >= 2 ? Geo.leastSquaresIntersection(L2P.lines) : null;
  if (pt) {
    L2P.result = { nx: pt.px / S.cw, ny: pt.py / S.ch };
    re.style.display = 'block';
    re.textContent = `✓ 最优交点：(${Math.round(pt.px)}, ${Math.round(pt.py)}) px`;
    cb.disabled = false;
  } else {
    L2P.result = null; re.style.display = 'none'; cb.disabled = true;
  }
  draw();
}
function delL2PLine(i) { L2P.lines.splice(i, 1); updL2P(); }

function toggleMeasure() { setMode(S.mode === 'measure' ? 'normal' : 'measure'); }
function renderMVList() {
  const el = $('mvList'); el.innerHTML = '';
  S.vps.forEach((vp, i) => {
    const item = document.createElement('div');
    item.className = 'mv-item' + (MS.selVPs.has(i) ? ' sel' : '');
    item.innerHTML = `<span class="mv-dot" style="background:${vp.color}"></span><span>${vp.name}</span>`;
    item.onclick = () => {
      MS.selVPs.has(i) ? MS.selVPs.delete(i) : MS.selVPs.add(i);
      item.classList.toggle('sel', MS.selVPs.has(i));
      draw();
    };
    el.appendChild(item);
  });
}
function updPinLabel() {
  $('pinLabel').textContent = `标记点：${MS.pins.length} / ${MAX_PINS}`;
  $('hideRow').style.display = MS.pins.length > 0 ? 'flex' : 'none';
}
function clearPins() { MS.pins = []; updPinLabel(); draw(); }

// ═══════════════════════════════════════════════════════════════
// 画布统一 Pointer 事件
// ═══════════════════════════════════════════════════════════════
function ov2cv(e) {
  const cR = $('cWrap').getBoundingClientRect();
  const px = (e.clientX - cR.left) * S.cw / cR.width;
  const py = (e.clientY - cR.top)  * S.ch / cR.height;
  return { px, py, nx: px / S.cw, ny: py / S.ch, inBounds: px >= 0 && px <= S.cw && py >= 0 && py <= S.ch };
}
function hitVP(px, py) {
  for (let i = S.vps.length - 1; i >= 0; i--) {
    if (Geo.dist(S.vps[i].nx * S.cw, S.vps[i].ny * S.ch, px, py) < 16) return i;
  }
  return -1;
}
function hitEP(px, py) {
  for (let i = 0; i < L2P.lines.length; i++) {
    const l = L2P.lines[i];
    if (Geo.dist(px, py, l.x1, l.y1) < 10) return { i, e: 's' };
    if (Geo.dist(px, py, l.x2, l.y2) < 10) return { i, e: 'e' };
  }
  return null;
}
function hitPin(px, py) {
  for (let i = MS.pins.length - 1; i >= 0; i--) {
    const p = MS.pins[i];
    if (Geo.dist(p.nx * S.cw, p.ny * S.ch, px, py) < 10) return i;
  }
  return -1;
}

function bindCanvasEvents() {
  const ov = $('hitOv');

  ov.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    ov.setPointerCapture(e.pointerId);
    const { px, py, nx, ny, inBounds } = ov2cv(e);

    if (S.mode === 'measure') {
      const hv = hitVP(px, py);
      if (hv >= 0) { MS.dragVP = hv; MS.dragOffNX = S.vps[hv].nx - nx; ov.style.cursor = 'ew-resize'; return; }
      const hp = hitPin(px, py);
      if (hp >= 0) { MS.dragPin = hp; ov.style.cursor = 'grabbing'; return; }
      if (inBounds) {
        if (MS.pins.length < MAX_PINS) { MS.pins.push({ nx, ny }); updPinLabel(); draw(); }
        else setStatus('⚠️ 最多标记 4 个参考点');
      }
      return;
    }

    if (S.mode === 'l2p') {
      const ep = hitEP(px, py);
      if (ep) { L2P.dragEP = ep; ov.style.cursor = 'grabbing'; return; }
      L2P.drawing = true; L2P.drawStart = { px, py }; L2P.drawCur = { px, py };
      return;
    }

    const hv = hitVP(px, py);
    if (hv >= 0) {
      S.dragging = hv; S.dragOffNX = S.vps[hv].nx - nx; S.dragOffNY = S.vps[hv].ny - ny;
      ov.style.cursor = 'grabbing';
    } else if (inBounds) {
      const cfg = TYPE_CFG[S.type];
      if (S.vps.length < cfg.count) {
        S.vps.push(makeVP(nx, ny, S.vps.length, cfg.names));
        renderVPList(); draw();
      }
    }
  });

  ov.addEventListener('pointermove', e => {
    const { px, py, nx, ny, inBounds } = ov2cv(e);

    if (S.mode === 'measure') {
      MS.mx = px; MS.my = py; MS.inCanvas = inBounds;
      if (MS.dragVP >= 0) { setVP(MS.dragVP, Geo.clamp(nx + MS.dragOffNX, -2, 3), null); return; }
      if (MS.dragPin !== null) { MS.pins[MS.dragPin] = { nx: Geo.clamp(nx, 0, 1), ny: Geo.clamp(ny, 0, 1) }; draw(); return; }
      ov.style.cursor = hitVP(px, py) >= 0 ? 'ew-resize' : hitPin(px, py) >= 0 ? 'grab' : 'crosshair';
      draw(); return;
    }

    if (S.mode === 'l2p') {
      if (L2P.dragEP) {
        const l = L2P.lines[L2P.dragEP.i];
        if (L2P.dragEP.e === 's') { l.x1 = px; l.y1 = py; } else { l.x2 = px; l.y2 = py; }
        updL2P(); return;
      }
      if (L2P.drawing) { L2P.drawCur = { px, py }; draw(); return; }
      ov.style.cursor = hitEP(px, py) ? 'grab' : 'crosshair';
      return;
    }

    if (S.dragging >= 0) {
      setVP(S.dragging, nx + S.dragOffNX, ny + S.dragOffNY);
    } else {
      ov.style.cursor = hitVP(px, py) >= 0 ? (S.lockY ? 'ew-resize' : 'grab') : 'crosshair';
    }
  });

  const onEnd = e => {
    if (ov.hasPointerCapture(e.pointerId)) ov.releasePointerCapture(e.pointerId);
    const { px, py } = ov2cv(e);

    if (S.mode === 'measure') { MS.dragVP = -1; MS.dragPin = null; ov.style.cursor = 'crosshair'; return; }
    if (S.mode === 'l2p') {
      if (L2P.dragEP) { L2P.dragEP = null; ov.style.cursor = 'crosshair'; return; }
      if (L2P.drawing) {
        L2P.drawing = false;
        if (L2P.drawStart && Geo.dist(L2P.drawStart.px, L2P.drawStart.py, px, py) > 8) {
          L2P.lines.push({ x1: L2P.drawStart.px, y1: L2P.drawStart.py, x2: px, y2: py });
        }
        L2P.drawStart = null; L2P.drawCur = null;
        updL2P();
      }
      return;
    }
    S.dragging = -1; ov.style.cursor = 'crosshair';
  };

  ov.addEventListener('pointerup', onEnd);
  ov.addEventListener('pointercancel', onEnd);
  ov.addEventListener('pointerleave', () => {
    if (S.mode === 'measure' && MS.dragVP < 0 && MS.dragPin === null) { MS.inCanvas = false; draw(); }
  });
}

// ═══════════════════════════════════════════════════════════════
// Canvas 渲染管线
// ═══════════════════════════════════════════════════════════════
function draw() { renderTo($('cv'), S.cw, S.ch, true); }

function renderTo(tc, cw, ch, markers) {
  const c = tc.getContext('2d');
  c.clearRect(0, 0, cw, ch);

  const transp = !markers && $('expTrans')?.checked && S.expFmt !== 'jpeg';
  if (!transp) { c.fillStyle = '#fff'; c.fillRect(0, 0, cw, ch); }

  if (S.bgImg && (markers || $('expBg')?.checked)) {
    Draw.withCtx(c, () => {
      c.globalAlpha = S.bgOp;
      const iw = S.bgImg.width, ih = S.bgImg.height;
      const sc = Math.min(cw / iw, ch / ih) * (S.bgSc / 100);
      c.drawImage(S.bgImg, (cw - iw * sc) / 2, (ch - ih * sc) / 2, iw * sc, ih * sc);
    });
  }

  if (markers) {
    const gridColor = S.bgImg ? 'rgba(100,100,100,.08)' : 'rgba(0,0,0,.04)';
    for (let x = 0; x < cw; x += 20) Draw.line(c, x, 0, x, ch, { color: gridColor, width: .5 });
    for (let y = 0; y < ch; y += 20) Draw.line(c, 0, y, cw, y, { color: gridColor, width: .5 });
  }

  const scale = cw / Math.max(1, S.cw);
  const hideL = S.mode === 'measure' && MS.pins.length > 0 && $('hideLines')?.checked;
  if (!hideL) {
    if (S.type === 5) drawFisheye(c, cw, ch, scale);
    else S.vps.forEach((vp, i) => { if (vp.visible) drawLines(c, cw, ch, vp, i, scale); });
  }

  const h = calcHorizon();
  if (h) drawHorizon(c, cw, ch, h, markers);
  if (markers) S.vps.forEach((vp, i) => drawMarker(c, cw, ch, vp, i));
  if (markers && S.mode === 'l2p')     drawL2POv(c, cw, ch);
  if (markers && S.mode === 'measure') drawMSOv(c, cw, ch);
}

/**
 * 放射直线渲染器（复用服务于：1点透视、2点透视、3点透视，以及 5点鱼眼透视的第5中心纵深灭点）
 * @param {Object} opts.rayMode - 'omni' 为从灭点向 360° 单向发射射线（确保中心渐隐精确落在灭点处）
 */
function drawLines(c, cw, ch, vp, idx, scale = 1, { forceOmni = false } = {}) {
  Draw.withCtx(c, () => {
    c.setLineDash([]);
    const vpx = vp.nx * cw, vpy = vp.ny * ch, rgb = Color.vpHalRgb(vp), n = vp.hal.density;
    const ba = vp.hal.alpha, ma = ba * (1 - vp.hal.fadeStrength);
    const maxReach = S.lineLen * scale;

    const angles = [];
    const isOmni = forceOmni || S.type === 1 || (S.type === 3 && idx === 2) || (S.type === 5 && idx === 4);
    if (isOmni) {
      for (let i = 0; i < n; i++) angles.push((i / n) * Math.PI * 2);
    } else {
      const sa = idx === 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let i = 0; i <= n; i++) angles.push(sa + (i / n) * Math.PI);
    }

    angles.forEach(a => {
      const dx = Math.cos(a), dy = Math.sin(a);
      const iv = Geo.cvInterval(vpx, vpy, dx, dy, cw, ch);
      if (!iv) return;
      let [tE, tX] = iv;
      // 从灭点 (t=0) 向外发射射线，使得所有透视模式下的中心渐隐(fadeStart)都精准以灭点为圆心向外显现
      tE = Math.max(tE, 0);
      tX = Math.min(tX, maxReach);
      if (tE > tX - 1e-9) return;

      const sx = vpx + dx * tE, sy = vpy + dy * tE;
      const ex = vpx + dx * tX, ey = vpy + dy * tX;
      if (Geo.dist(vpx, vpy, ex, ey) < 1e-3) return;

      const g = c.createLinearGradient(vpx, vpy, ex, ey);
      g.addColorStop(0, Color.rgbaStr(rgb, ma));
      g.addColorStop(Math.min(vp.hal.fadeStart, .99), Color.rgbaStr(rgb, ba));
      g.addColorStop(1, Color.rgbaStr(rgb, ba));
      c.strokeStyle = g;
      c.lineWidth = vp.hal.lineWidth * scale;
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke();
    });
  });
}

/**
 * 构造五点鱼眼视野的外边界闭合路径（由 左->上->右 与 左->下->右 两段精确球面圆弧围成）
 * 供球面外圈描边与中心放射线 Clip 裁剪复用
 */
function buildFisheyeBoundaryPath(c, L, R, T, B) {
  const topArc = Geo.arcThrough3Pts(L, T, R);
  const botArc = Geo.arcThrough3Pts(R, B, L);
  if (!topArc || !botArc) return false;

  c.beginPath();
  if (topArc.type === 'line') {
    c.moveTo(L.x, L.y); c.lineTo(R.x, R.y);
  } else {
    c.arc(topArc.cx, topArc.cy, topArc.r, topArc.startAngle, topArc.endAngle, topArc.anticlockwise);
  }
  if (botArc.type === 'line') {
    c.lineTo(L.x, L.y);
  } else {
    c.arc(botArc.cx, botArc.cy, botArc.r, botArc.startAngle, botArc.endAngle, botArc.anticlockwise);
  }
  c.closePath();
  return true;
}

/**
 * ★ 真·五点鱼眼透视渲染：
 *  1. 第 5 灭点 (vps[4] 中心)：Z 轴纵深方向的一点透视 360° 直线放射束（直接复用 drawLines）
 *  2. 上灭点 (vps[2]) / 下灭点 (vps[3])：分别控制上半球、下半球的横向球面圆弧族（穿过 L -> 轴点 -> R）
 *  3. 左灭点 (vps[0]) / 右灭点 (vps[1])：分别控制左半球、右半球的纵向球面圆弧族（穿过 T -> 轴点 -> B）
 *  4. 鱼眼球面外框基准环：严格穿过 L - T - R - B 四大外围灭点
 */
function drawFisheye(c, cw, ch, scale = 1) {
  if (S.vps.length < 5) return;
  const [vpL, vpR, vpT, vpB, vpC] = S.vps;
  const L = { x: vpL.nx * cw, y: vpL.ny * ch };
  const R = { x: vpR.nx * cw, y: vpR.ny * ch };
  const T = { x: vpT.nx * cw, y: vpT.ny * ch };
  const B = { x: vpB.nx * cw, y: vpB.ny * ch };
  const C = { x: vpC.nx * cw, y: vpC.ny * ch };

  // ① 绘制第 5 灭点（中心灭点）的一点透视纵深放射直线（可选裁剪在鱼眼球面内）
  if (vpC.visible) {
    Draw.withCtx(c, () => {
      if (S.clipFisheye && buildFisheyeBoundaryPath(c, L, R, T, B)) {
        c.clip();
      }
      drawLines(c, cw, ch, vpC, 4, scale, { forceOmni: true });
    });
  }

  // 通用半球圆弧族绘制器（pStart -> 插值采样点 -> pEnd，使用正弦球面分布让越靠近外圈越自然密集）
  const drawHemisphereArcs = (pStart, pEnd, pCenter, pPole, vp, includeAxis = false) => {
    if (!vp.visible) return;
    const n = Math.max(1, vp.hal.density);
    const grad = Color.dualEndFadeGradient(c, pStart, pEnd, vp);
    const lw = vp.hal.lineWidth * scale;

    for (let i = includeAxis ? 0 : 1; i <= n; i++) {
      // 球面投影分布：sin((i/n)*π/2) 模拟真实三维球面经纬线投影到平面的疏密透视感
      const u = Math.sin((i / n) * (Math.PI / 2));
      const mid = Geo.lerpPt(pCenter, pPole, u);
      Draw.arc3(c, pStart, mid, pEnd, { stroke: grad, width: i === n ? lw * 1.35 : lw });
    }
  };

  // ② 横向纬线（X轴）：上半球由「上灭点」控制，下半球由「下灭点」控制（共享中心主轴）
  drawHemisphereArcs(L, R, C, T, vpT, true);
  drawHemisphereArcs(L, R, C, B, vpB, !vpT.visible);

  // ③ 纵向经线（Y轴）：左半球由「左灭点」控制，右半球由「右灭点」控制（共享中心主轴）
  drawHemisphereArcs(T, B, C, L, vpL, true);
  drawHemisphereArcs(T, B, C, R, vpR, !vpL.visible);

  // ④ 鱼眼镜头边界参考虚线环
  Draw.withCtx(c, () => {
    if (buildFisheyeBoundaryPath(c, L, R, T, B)) {
      c.strokeStyle = 'rgba(15, 23, 42, 0.22)';
      c.lineWidth = 1.2 * scale;
      c.setLineDash([6 * scale, 4 * scale]);
      c.stroke();
    }
  });
}

function drawHorizon(c, cw, ch, h, showLabel = true) {
  if (h.mode === 'fisheye') {
    const L = { x: h.l.nx * cw, y: h.l.ny * ch };
    const R = { x: h.r.nx * cw, y: h.r.ny * ch };
    const C = { x: h.c.nx * cw, y: h.c.ny * ch };
    Draw.arc3(c, L, C, R, { stroke: 'rgba(217,119,6,.6)', width: 1.6, dash: [6, 4] });
    if (showLabel) Draw.badge(c, '主视平线', C.x + 12, C.y + 18);
    return;
  }
  if (h.mode === 'h') {
    const py = h.ny * ch;
    Draw.withCtx(c, () => {
      const g = c.createLinearGradient(0, 0, cw, 0);
      g.addColorStop(0, 'rgba(217,119,6,0)'); g.addColorStop(.08, 'rgba(217,119,6,.55)');
      g.addColorStop(.92, 'rgba(217,119,6,.55)'); g.addColorStop(1, 'rgba(217,119,6,0)');
      Draw.line(c, 0, py, cw, py, { color: g, width: 1.5, dash: [6, 4] });
    });
    if (showLabel) Draw.badge(c, '地平线', 6, py - 2);
  } else {
    const x1 = h.nx1 * cw, y1 = h.ny1 * ch, x2 = h.nx2 * cw, y2 = h.ny2 * ch;
    let sx, sy, ex, ey;
    if (Math.abs(x2 - x1) < .001) { sx = x1; sy = 0; ex = x1; ey = ch; }
    else { const k = (y2 - y1) / (x2 - x1), b = y1 - k * x1; sx = -300; sy = k * sx + b; ex = cw + 300; ey = k * ex + b; }
    Draw.line(c, sx, sy, ex, ey, { color: 'rgba(217,119,6,.5)', width: 1.5, dash: [6, 4] });
    if (showLabel) Draw.badge(c, '地平线', (x1 + x2) / 2 - 22, (y1 + y2) / 2 - 2);
  }
}

function drawMarker(c, cw, ch, vp, idx) {
  const x = vp.nx * cw, y = vp.ny * ch;
  const isHVP = (HVP_IDX[S.type] || []).includes(idx), isCtr = S.type === 5 && idx === 4;

  if (x < -2 || x > cw + 2 || y < -2 || y > ch + 2) {
    const ax = Geo.clamp(x, 14, cw - 14), ay = Geo.clamp(y, 14, ch - 14);
    const ang = Math.atan2(y - ch / 2, x - cw / 2);
    Draw.withCtx(c, () => {
      c.fillStyle = vp.color; c.globalAlpha = .9;
      c.translate(ax, ay); c.rotate(ang);
      c.beginPath(); c.moveTo(10, 0); c.lineTo(-6, -5); c.lineTo(-6, 5); c.closePath(); c.fill();
    });
    Draw.withCtx(c, () => {
      c.fillStyle = vp.color; c.font = Draw.FONT_LABEL;
      c.fillText(vp.name + '↗', Geo.clamp(x > cw ? cw - 72 : 6, 6, cw - 72), Geo.clamp(y < 0 ? 14 : ch - 6, 14, ch - 6));
    });
    return;
  }

  if (S.mode === 'l2p' && L2P.vpIdx === idx)      Draw.ring(c, x, y, 19, { stroke: '#16a34a', width: 2.5, dash: [3, 2] });
  if (S.mode === 'measure' && MS.selVPs.has(idx)) Draw.ring(c, x, y, 16, { stroke: 'rgba(124,58,237,.7)', width: 2, dash: [2, 2] });
  if (isHVP)   Draw.ring(c, x, y, 13, { stroke: 'rgba(217,119,6,.65)', width: 2, dash: [3, 2] });
  if (S.lockY) Draw.line(c, x - 10, y, x + 10, y, { color: 'rgba(217,119,6,.8)', width: 1.5, dash: [2, 2] });
  if (isCtr) {
    Draw.ring(c, x, y, 20, { stroke: vp.color, width: 1.5, dash: [2, 2] });
    Draw.crosshair(c, x, y, 14, { color: vp.color, width: 1.2 });
  }

  Draw.withCtx(c, () => {
    const grd = c.createRadialGradient(x, y, 2, x, y, 16);
    grd.addColorStop(0, vp.color + '55'); grd.addColorStop(1, vp.color + '00');
    Draw.ring(c, x, y, 16, { fill: grd });
  });
  Draw.ring(c, x, y, 7, { stroke: vp.color, width: 2 });
  Draw.dot(c, x, y, 3, vp.color);
  if (!isCtr) Draw.crosshair(c, x, y, 6, { color: 'rgba(0,0,0,.22)', width: 1, drawY: !S.lockY });
  Draw.withCtx(c, () => { c.fillStyle = vp.color; c.font = Draw.FONT_LABEL; c.fillText(vp.name, x + 10, y - 8); });
}

function drawL2POv(c, cw, ch) {
  const vc = L2P.vpIdx >= 0 ? S.vps[L2P.vpIdx].color : '#16a34a';
  L2P.lines.forEach(ln => {
    const dx = ln.x2 - ln.x1, dy = ln.y2 - ln.y1, len = Math.hypot(dx, dy);
    if (len > 0) {
      const ux = dx / len, uy = dy / len;
      Draw.line(c, ln.x1 - ux * 4000, ln.y1 - uy * 4000, ln.x2 + ux * 4000, ln.y2 + uy * 4000, { color: vc, width: 1, dash: [4, 6], alpha: .2 });
    }
    Draw.line(c, ln.x1, ln.y1, ln.x2, ln.y2, { color: vc, width: 2, dash: [5, 3], alpha: .9 });
    [[ln.x1, ln.y1], [ln.x2, ln.y2]].forEach(([ex, ey]) => {
      Draw.dot(c, ex, ey, 6, '#fff', vc, 2);
      Draw.dot(c, ex, ey, 3, vc);
    });
  });
  if (L2P.drawing && L2P.drawStart && L2P.drawCur) {
    Draw.line(c, L2P.drawStart.px, L2P.drawStart.py, L2P.drawCur.px, L2P.drawCur.py, { color: vc, width: 2, dash: [4, 3], alpha: .65 });
  }
  if (L2P.result) {
    const rx = L2P.result.nx * cw, ry = L2P.result.ny * ch;
    Draw.ring(c, rx, ry, 11, { fill: 'rgba(22,163,74,.15)', stroke: '#16a34a', width: 2 });
    Draw.crosshair(c, rx, ry, 8, { color: '#16a34a', width: 2 });
  }
}

function drawMSOv(c, cw, ch) {
  const pins = MS.pins;
  if (pins.length >= 2) {
    const ordered = pins.length === 4 ? (() => {
      const cx = pins.reduce((s, p) => s + p.nx, 0) / 4, cy = pins.reduce((s, p) => s + p.ny, 0) / 4;
      return [...pins].sort((a, b) => Math.atan2(a.ny - cy, a.nx - cx) - Math.atan2(b.ny - cy, b.nx - cx));
    })() : pins;

    Draw.withCtx(c, () => {
      c.beginPath();
      ordered.forEach((p, i) => { const x = p.nx * cw, y = p.ny * ch; i === 0 ? c.moveTo(x, y) : c.lineTo(x, y); });
      if (pins.length >= 3) c.closePath();
      if (pins.length === 4) { c.fillStyle = 'rgba(239,68,68,.18)'; c.fill(); }
      c.strokeStyle = 'rgba(239,68,68,.58)'; c.lineWidth = 1.5; c.setLineDash([4, 3]); c.stroke();
    });
  }

  const connectToSelectedVPs = (px, py, alpha, width, dash) => {
    MS.selVPs.forEach(i => {
      const vp = S.vps[i];
      if (!vp || !vp.visible) return;
      Draw.line(c, px, py, vp.nx * cw, vp.ny * ch, { color: Color.rgbaStr(Color.hexToRgb(vp.color), alpha), width, dash });
    });
  };

  pins.forEach(pin => {
    const px = pin.nx * cw, py = pin.ny * ch;
    connectToSelectedVPs(px, py, .65, 1.5, [5, 4]);
    Draw.dot(c, px, py, 5, 'rgba(239,68,68,.9)', '#fff', 2);
  });

  if (MS.inCanvas) {
    Draw.line(c, MS.mx, 0, MS.mx, ch, { color: 'rgba(124,58,237,.22)', width: 1, dash: [4, 5] });
    Draw.line(c, 0, MS.my, cw, MS.my, { color: 'rgba(124,58,237,.22)', width: 1, dash: [4, 5] });
    connectToSelectedVPs(MS.mx, MS.my, .85, 2, []);
    Draw.dot(c, MS.mx, MS.my, 4, 'rgba(124,58,237,.9)', '#fff', 1.5);
  }
}

document.addEventListener('DOMContentLoaded', init);

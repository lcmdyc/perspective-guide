/**
 * tour.js — 首次访问交互式新手引导（Spotlight + 自适应气泡 + 键盘导航）
 */
const TOUR_STORAGE_KEY = 'pg_onboarding_seen_v1';

const TOUR_STEPS = [
  {
    target: '#cWrap',
    title: '👋 欢迎使用「透视尺参考线」',
    desc: '这是一款专为插画师、概念设计师打造的透视辅助工具。直接在画布上拖拽圆形灭点即可实时调整透视网格；灭点拖出画布外也能通过边缘箭头继续追踪。'
  },
  {
    target: '#cardType',
    title: '🔲 四种经典透视模式（含真·五点鱼眼）',
    desc: '支持「一点、两点、三点透视」以及完整的「五点鱼眼透视」——同时包含左/右/上/下球面经纬圆弧与第 5 点中心一点透视纵深放射线！'
  },
  {
    target: '#cardImg',
    title: '🖼 导入垫图，逆向分析透视',
    desc: '支持点击或直接拖入参考画作/照片，配合透明度与缩放滑块，轻松校对画面结构或临摹分析名作透视。'
  },
  {
    target: '#vpList .vp-item',
    title: '📏「由线到点」与 HAL 视觉控制',
    desc: '每个灭点都支持独立设置色相(H)、透明度(A)、线宽(L)、疏密与中心渐隐。点击灭点卡片上的「由线到点」，在垫图上沿建筑边缘画2条以上线段，即可自动算出精准交点！'
  },
  {
    target: '#vpList .vp-item',
    title: '🎛 丝滑的数值拖拽框 (Scrubber)',
    desc: '所有数值框均支持三种操作：① 按住左右拖动快速调节；② 鼠标滚轮微调（按住 Shift 加速 10 倍，Ctrl 精细 0.1 倍）；③ 单击直接输入精确数字。'
  },
  {
    target: '#measureBtn',
    title: '🔍 测量与透视检查模式',
    desc: '开启后可沿地平线平滑滑动灭点，并在画布上点击打下最多 4 个参考图钉（自动连成透视平面），用来检验画面中局部物体的透视是否准确。'
  },
  {
    target: '#sbFooter',
    title: '⬇ 高清无损导出',
    desc: '调整满意后，最高支持导出 4K (4096×2304) 分辨率的 PNG / WEBP 透明背景透视线稿，直接拖入 Photoshop、CSP 或 Procreate 建立图层即可开画！'
  }
];

let tourIdx = 0;

function initTour() {
  if (!localStorage.getItem(TOUR_STORAGE_KEY)) {
    setTimeout(() => startTour(false), 360);
  }
  window.addEventListener('resize', () => {
    if ($('tourOverlay').classList.contains('active')) renderTourStep();
  });
  document.addEventListener('keydown', e => {
    if (!$('tourOverlay').classList.contains('active')) return;
    if (e.key === 'Escape') endTour();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') stepTour(1);
    else if (e.key === 'ArrowLeft') stepTour(-1);
  });
}

function startTour(manual = false) {
  tourIdx = 0;
  $('tourOverlay').classList.add('active');
  $('tourOverlay').setAttribute('aria-hidden', 'false');
  if (manual) $('tourDontShow').checked = !!localStorage.getItem(TOUR_STORAGE_KEY);
  renderTourStep();
}

function endTour() {
  $('tourOverlay').classList.remove('active');
  $('tourOverlay').setAttribute('aria-hidden', 'true');
  if ($('tourDontShow').checked) localStorage.setItem(TOUR_STORAGE_KEY, '1');
  else localStorage.removeItem(TOUR_STORAGE_KEY);
}

function stepTour(delta) {
  if (tourIdx + delta >= TOUR_STEPS.length) { endTour(); return; }
  tourIdx = Geo.clamp(tourIdx + delta, 0, TOUR_STEPS.length - 1);
  renderTourStep();
}

function jumpTour(i) {
  tourIdx = Geo.clamp(i, 0, TOUR_STEPS.length - 1);
  renderTourStep();
}

function renderTourStep() {
  const step = TOUR_STEPS[tourIdx];
  const el   = document.querySelector(step.target);
  if (!el) return;

  el.scrollIntoView({ block: 'nearest' });

  requestAnimationFrame(() => {
    const pad  = 6;
    const rect = el.getBoundingClientRect();
    const sp   = $('tourSpotlight');
    sp.style.top    = (rect.top - pad) + 'px';
    sp.style.left   = (rect.left - pad) + 'px';
    sp.style.width  = (rect.width + pad * 2) + 'px';
    sp.style.height = (rect.height + pad * 2) + 'px';

    $('tourStepBadge').textContent = `${tourIdx + 1} / ${TOUR_STEPS.length}`;
    $('tourTitle').textContent     = step.title;
    $('tourDesc').textContent      = step.desc;
    $('tourPrevBtn').style.visibility = tourIdx === 0 ? 'hidden' : 'visible';
    $('tourNextBtn').textContent      = tourIdx === TOUR_STEPS.length - 1 ? '开始使用 ✓' : '下一步 →';

    const dots = $('tourDots');
    dots.innerHTML = '';
    TOUR_STEPS.forEach((_, i) => {
      const d = document.createElement('span');
      d.className = 'tour-dot' + (i === tourIdx ? ' active' : '');
      d.onclick = () => jumpTour(i);
      dots.appendChild(d);
    });

    const pop = $('tourPopover');
    const pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 210;
    const vw = window.innerWidth, vh = window.innerHeight, gap = 16;

    let left = rect.right + gap, top = rect.top;
    if (left + pw > vw - 12) left = rect.left - pw - gap;
    if (left < 12) {
      left = Geo.clamp(rect.left + rect.width / 2 - pw / 2, 12, vw - pw - 12);
      top  = rect.bottom + gap;
      if (top + ph > vh - 12) top = Math.max(12, rect.top - ph - gap);
    }
    top = Geo.clamp(top, 12, vh - ph - 12);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top  = Math.round(top) + 'px';
  });
}

/**
 * scrubber.js — 数值拖拽控件
 * 使用：makeScrubber(containerEl, opts)
 * opts: { value, min, max, step, decimals, suffix, onChange }
 * 返回 api，同时挂在 container.scrub 上
 */
function makeScrubber(container, opts) {
  const { min=-Infinity, max=Infinity, step=1, decimals=0, suffix='', onChange } = opts;
  let val = +opts.value;

  const wrap  = document.createElement('div'); wrap.className = 'scrub-wrap';
  const fill  = document.createElement('div'); fill.className = 'scrub-fill';
  const cline = document.createElement('div'); cline.className = 'scrub-center';
  const inp   = document.createElement('input');
  inp.type = 'number'; inp.className = 'scrub-input';
  inp.step = step;
  if (isFinite(min)) inp.min = min;
  if (isFinite(max)) inp.max = max;
  wrap.append(fill, cline, inp);
  container.innerHTML = '';
  container.appendChild(wrap);

  const clamp = v => Math.min(isFinite(max)?max:v, Math.max(isFinite(min)?min:v, v));
  const fmt   = v => v.toFixed(decimals) + suffix;

  const api = {
    setValue(v, fire = true) {
      val = clamp(parseFloat((+v).toFixed(decimals)));
      inp.value = fmt(val);
      if (fire) onChange(val);
    },
    getValue() { return val; },
    setLocked(b) { wrap.classList.toggle('locked', b); }
  };
  // ★ 挂在 container 上，外部通过 container.scrub 访问
  container.scrub = api;
  inp.value = fmt(val);

  // fill helpers
  const setFill = lo => {
    const tw = wrap.offsetWidth, px = Math.min(Math.abs(lo/step)*4, tw/2);
    if (lo >= 0) { fill.style.left='50%'; fill.style.right='auto'; fill.style.width=px+'px'; }
    else         { fill.style.right='50%'; fill.style.left='auto'; fill.style.width=px+'px'; }
  };
  const clrFill = () => fill.style.width = '0';

  // wheel
  let wt = null;
  wrap.addEventListener('wheel', e => {
    if (wrap.classList.contains('editing') || wrap.classList.contains('locked')) return;
    e.preventDefault(); e.stopPropagation();
    const dir = e.deltaY > 0 ? -1 : 1;
    const m = e.shiftKey ? 10 : (e.ctrlKey || e.metaKey) ? 0.1 : 1;
    api.setValue(val + dir * step * m);
    wrap.classList.add('wflash');
    clearTimeout(wt); wt = setTimeout(() => wrap.classList.remove('wflash'), 120);
  }, { passive: false });

  // drag
  let dragging=false, lastX=0, moved=false, accum=0, logOff=0;
  const spd = o => { const a=Math.abs(o); return a<40?1:a<100?1+(a-40)/30:3+(a-100)/40; };
  const dStart = cx => { dragging=true; moved=false; lastX=cx; accum=0; logOff=0; wrap.classList.add('dragging'); clrFill(); };
  const dMove  = cx => {
    const dx = cx - lastX; if (Math.abs(dx) < .5) return; lastX = cx;
    accum += (dx/6) * spd(Math.abs(logOff));
    const steps = Math.trunc(accum); if (!steps) return;
    accum -= steps; logOff += steps*step; api.setValue(val + steps*step); setFill(logOff); moved = true;
  };
  const dEnd = () => {
    if (!dragging) return; dragging=false; wrap.classList.remove('dragging'); clrFill(); accum=0; logOff=0;
    if (!moved) enterEdit();
  };
  const enterEdit = () => { wrap.classList.add('editing'); wrap.style.cursor='text'; inp.style.pointerEvents='auto'; inp.focus(); inp.select(); };
  const exitEdit  = () => {
    wrap.classList.remove('editing'); wrap.style.cursor='ew-resize'; inp.style.pointerEvents='none';
    const v = parseFloat(inp.value.replace(suffix,''));
    if (!isNaN(v)) api.setValue(v); else inp.value = fmt(val);
  };

  wrap.addEventListener('mousedown', e => {
    if (wrap.classList.contains('editing') || wrap.classList.contains('locked')) return;
    e.preventDefault(); dStart(e.clientX);
    const mv = e2 => dMove(e2.clientX);
    const up = () => { dEnd(); document.removeEventListener('mousemove',mv); document.removeEventListener('mouseup',up); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
  wrap.addEventListener('touchstart', e => {
    if (wrap.classList.contains('editing') || wrap.classList.contains('locked')) return;
    e.preventDefault(); dStart(e.touches[0].clientX);
    const mv = e2 => { e2.preventDefault(); dMove(e2.touches[0].clientX); };
    const en = () => { dEnd(); document.removeEventListener('touchmove',mv); document.removeEventListener('touchend',en); };
    document.addEventListener('touchmove', mv, {passive:false}); document.addEventListener('touchend', en);
  }, { passive: false });

  inp.addEventListener('blur', exitEdit);
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') inp.blur();
    if (e.key === 'Escape') { inp.value = fmt(val); inp.blur(); }
  });
  inp.addEventListener('mousedown', e => { if (wrap.classList.contains('editing')) e.stopPropagation(); });

  return api;
}
/**
 * scrubber.js — 数值拖拽微调控件（Pointer Events 统一鼠标/触控/压感笔）
 */
function makeScrubber(container, opts) {
  const { min = -Infinity, max = Infinity, step = 1, decimals = 0, suffix = '', onChange } = opts;
  let val = +opts.value;

  const wrap  = document.createElement('div'); wrap.className = 'scrub-wrap';
  const fill  = document.createElement('div'); fill.className = 'scrub-fill';
  const cline = document.createElement('div'); cline.className = 'scrub-center';
  const inp   = document.createElement('input');
  inp.type = 'text'; inp.inputMode = 'decimal'; inp.className = 'scrub-input';
  wrap.append(fill, cline, inp);
  container.innerHTML = '';
  container.appendChild(wrap);

  const clamp = v => Geo.clamp(v, min, max);
  const fmt   = v => v.toFixed(decimals) + suffix;

  const api = {
    setValue(v, fire = true) {
      val = clamp(parseFloat((+v).toFixed(decimals)));
      inp.value = fmt(val);
      if (fire && onChange) onChange(val);
    },
    getValue: () => val,
    setLocked: b => wrap.classList.toggle('locked', b)
  };
  container.scrub = api;
  inp.value = fmt(val);

  const setFill = lo => {
    const tw = wrap.offsetWidth, px = Math.min(Math.abs(lo / step) * 4, tw / 2);
    fill.style.left  = lo >= 0 ? '50%' : 'auto';
    fill.style.right = lo >= 0 ? 'auto' : '50%';
    fill.style.width = px + 'px';
  };
  const clrFill = () => { fill.style.width = '0'; };

  let wt = null;
  wrap.addEventListener('wheel', e => {
    if (wrap.classList.contains('editing') || wrap.classList.contains('locked')) return;
    e.preventDefault(); e.stopPropagation();
    const dir = e.deltaY > 0 ? -1 : 1;
    const mul = e.shiftKey ? 10 : (e.ctrlKey || e.metaKey) ? 0.1 : 1;
    api.setValue(val + dir * step * mul);
    wrap.classList.add('wflash');
    clearTimeout(wt);
    wt = setTimeout(() => wrap.classList.remove('wflash'), 120);
  }, { passive: false });

  let dragging = false, lastX = 0, moved = false, accum = 0, logOff = 0;
  const speed = o => (o < 40 ? 1 : o < 100 ? 1 + (o - 40) / 30 : 3 + (o - 100) / 40);

  const enterEdit = () => {
    wrap.classList.add('editing');
    inp.value = val.toFixed(decimals);
    inp.focus(); inp.select();
  };
  const exitEdit = () => {
    wrap.classList.remove('editing');
    const parsed = parseFloat(inp.value.replace(suffix, ''));
    if (!isNaN(parsed)) api.setValue(parsed);
    else inp.value = fmt(val);
  };

  wrap.addEventListener('pointerdown', e => {
    if (wrap.classList.contains('editing') || wrap.classList.contains('locked')) return;
    e.preventDefault();
    wrap.setPointerCapture(e.pointerId);
    dragging = true; moved = false; lastX = e.clientX; accum = 0; logOff = 0;
    wrap.classList.add('dragging'); clrFill();
  });

  wrap.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    if (Math.abs(dx) < 0.5) return;
    lastX = e.clientX;
    accum += (dx / 6) * speed(Math.abs(logOff));
    const steps = Math.trunc(accum);
    if (!steps) return;
    accum -= steps;
    logOff += steps * step;
    api.setValue(val + steps * step);
    setFill(logOff);
    moved = true;
  });

  const endPointer = e => {
    if (!dragging) return;
    dragging = false;
    if (wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
    wrap.classList.remove('dragging'); clrFill();
    if (!moved) enterEdit();
  };
  wrap.addEventListener('pointerup', endPointer);
  wrap.addEventListener('pointercancel', endPointer);

  inp.addEventListener('blur', exitEdit);
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') inp.blur();
    if (e.key === 'Escape') { inp.value = fmt(val); inp.blur(); }
  });
  inp.addEventListener('pointerdown', e => { if (wrap.classList.contains('editing')) e.stopPropagation(); });

  return api;
}

function bindScrub(id, opts) {
  const el = $(id);
  return el ? makeScrubber(el, opts) : null;
}

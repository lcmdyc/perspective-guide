// ═══════════════════════════════════════════════════════════════
// 常量
// ═══════════════════════════════════════════════════════════════
const VP_COLORS = ['#2563eb','#dc2626','#16a34a','#d97706','#7c3aed'];
const TYPE_CFG = {
  1:{count:1,names:['中心灭点'],pos:[[.5,.5]]},
  2:{count:2,names:['左灭点','右灭点'],pos:[[.12,.5],[.88,.5]]},
  3:{count:3,names:['左灭点','右灭点','第三灭点'],pos:[[.12,.5],[.88,.5],[.5,.08]]},
  5:{count:5,names:['左','右','上','下','中心'],pos:[[.08,.5],[.92,.5],[.5,.06],[.5,.94],[.5,.5]]}
};
const TYPE_LABELS = {1:'一点透视',2:'两点透视',3:'三点透视',5:'五点透视(鱼眼)'};
const HVP_IDX    = {1:[0],2:[0,1],3:[0,1],5:[]};
const DEF_HAL    = () => ({hue:0,alpha:.7,lineWidth:1,density:100,fadeStart:.15,fadeStrength:.8});
const MAX_PINS   = 4;

// ═══════════════════════════════════════════════════════════════
// 全局状态
// ═══════════════════════════════════════════════════════════════
let S = {
  type:1, vps:[],
  cw:1, ch:1,
  bgImg:null, bgOp:.7, bgSc:100,
  forceH:false, lockY:false,
  lineLen:3000,
  expW:1920, expH:1080, expFmt:'png',
  dragging:-1, dragOffNX:0, dragOffNY:0
};
let L2P = { active:false, vpIdx:-1, lines:[], drawing:false, drawStart:null, drawCur:null, result:null, dragEP:null };
let MS  = { active:false, mx:0, my:0, selVPs:new Set(), inCanvas:false, dragVP:-1, dragOffNX:0, dragPin:null, pins:[] };

const $ = id => document.getElementById(id);
const setStatus = msg => $('statusTxt').textContent = msg;

// ═══════════════════════════════════════════════════════════════
// ★ 唯一坐标写入口
// ═══════════════════════════════════════════════════════════════
function setVP(idx, nx, ny, { fromScrubX=false, fromScrubY=false, redraw=true } = {}) {
  const vp = S.vps[idx]; if (!vp) return;

  if (nx !== null) vp.nx = nx;
  if (ny !== null && !S.lockY) vp.ny = ny;

  // 强制水平联动
  if (S.forceH && !S.lockY && (S.type===2||S.type===3) && S.vps.length>=2 && ny !== null) {
    const other = idx===0?1:idx===1?0:-1;
    if (other >= 0 && S.vps[other]) {
      S.vps[other].ny = vp.ny;
      const oel = $(`sy_${other}`);
      if (oel && oel.scrub) oel.scrub.setValue(Math.round(S.vps[other].ny * S.ch), false);
    }
  }

  // 同步 scrubber 显示（不触发 onChange）
  if (!fromScrubX) { const el=$(`sx_${idx}`); if(el&&el.scrub) el.scrub.setValue(Math.round(vp.nx*S.cw), false); }
  if (!fromScrubY) { const el=$(`sy_${idx}`); if(el&&el.scrub) el.scrub.setValue(Math.round(vp.ny*S.ch), false); }

  updateHorizonInfo();
  if (redraw) draw();
}

// ═══════════════════════════════════════════════════════════════
// 初始化
// ═══════════════════════════════════════════════════════════════
function init() {
  resizeCv();
  makeScrubber($('s_imgOp'),  {value:70,  min:0,   max:100,  step:1,   decimals:0, suffix:'%', onChange:v=>{S.bgOp=v/100;draw();}});
  makeScrubber($('s_imgSc'),  {value:100, min:10,  max:200,  step:1,   decimals:0, suffix:'%', onChange:v=>{S.bgSc=v;draw();}});
  makeScrubber($('s_lineLen'),{value:3000,min:200, max:8000, step:10,  decimals:0,             onChange:v=>{S.lineLen=v;draw();}});
  setType(1);
  bindEvents();
  new ResizeObserver(() => { resizeCv(); draw(); }).observe($('canvasOuter'));
}

function resizeCv() {
  const r = $('canvasOuter').getBoundingClientRect();
  if (r.width<1||r.height<1) return;
  let w=r.width, h=w*9/16;
  if (h>r.height) { h=r.height; w=h*16/9; }
  w=Math.floor(w); h=Math.floor(h);
  if (w===S.cw&&h===S.ch) return;
  $('cWrap').style.width=w+'px'; $('cWrap').style.height=h+'px';
  $('cv').width=w; $('cv').height=h;
  S.cw=w; S.ch=h;
}

// ═══════════════════════════════════════════════════════════════
// 透视类型 & 灭点
// ═══════════════════════════════════════════════════════════════
function setType(t) {
  S.type = t;
  document.querySelectorAll('.type-btn').forEach(b => b.classList.toggle('active', +b.dataset.t===t));
  $('statusType').textContent = TYPE_LABELS[t];
  initVPs(t); renderVPList(); draw();
  if (MS.active) renderMVList();
}
function initVPs(t) {
  const c = TYPE_CFG[t];
  S.vps = c.pos.map((p,i) => ({nx:p[0],ny:p[1],name:c.names[i],color:VP_COLORS[i],visible:true,hal:DEF_HAL()}));
}
function resetVPs() { initVPs(S.type); renderVPList(); draw(); setStatus('↺ 灭点已重置'); }
function clearAll()  { S.vps=[]; renderVPList(); draw(); setStatus('✕ 已清除全部'); }

// ═══════════════════════════════════════════════════════════════
// 地平线
// ═══════════════════════════════════════════════════════════════
function calcHorizon() {
  const v=S.vps, t=S.type; if (!v.length) return null;
  if (t===1) return {mode:'h', ny:v[0].ny};
  if (t===2||t===3) {
    if (v.length<2) return null;
    if (S.forceH) return {mode:'h', ny:(v[0].ny+v[1].ny)/2};
    return {mode:'l', nx1:v[0].nx,ny1:v[0].ny, nx2:v[1].nx,ny2:v[1].ny};
  }
  return null;
}
function updateHorizonInfo() {
  const h=calcHorizon(), el=$('horizonInfo');
  if (!h) { el.textContent='地平线：无（鱼眼模式）'; return; }
  if (h.mode==='h') el.textContent=`水平地平线 · ${(h.ny*100).toFixed(1)}%`;
  else el.textContent=`倾斜地平线 · 左Y=${(h.ny1*100).toFixed(1)}% 右Y=${(h.ny2*100).toFixed(1)}%`;
}
function onForceH() {
  S.forceH = $('forceH').checked;
  if (S.forceH && S.vps.length>=2 && !S.lockY) {
    const ny = (S.vps[0].ny+S.vps[1].ny)/2;
    S.vps[0].ny=ny; S.vps[1].ny=ny;
    const e0=$('sy_0'), e1=$('sy_1');
    if (e0&&e0.scrub) e0.scrub.setValue(Math.round(ny*S.ch), false);
    if (e1&&e1.scrub) e1.scrub.setValue(Math.round(ny*S.ch), false);
  }
  updateHorizonInfo(); draw();
}
function onLockY() {
  S.lockY = $('lockY').checked;
  S.vps.forEach((_,i) => { const el=$(`sy_${i}`); if(el&&el.scrub) el.scrub.setLocked(S.lockY); });
  updateHorizonInfo(); setStatus(S.lockY ? '🔒 Y轴已锁定' : '🔓 Y轴已解锁');
}

// ═══════════════════════════════════════════════════════════════
// VP 列表渲染
// ═══════════════════════════════════════════════════════════════
function renderVPList() {
  const list = $('vpList'); list.innerHTML = ''; updateHorizonInfo();
  S.vps.forEach((vp, i) => {
    const isHVP = (HVP_IDX[S.type]||[]).includes(i);
    const isCtr = S.type===5 && i===4;
    const item  = document.createElement('div'); item.className='vp-item'+(isHVP?' hvp':'');
    item.innerHTML = `
      <div class="vp-header">
        <div class="vp-label">
          <span class="vp-dot" style="background:${vp.color}"></span>${vp.name}
          ${isHVP?'<span class="badge gold">⬌</span>':''}
          ${isCtr?'<span class="badge purple">中心</span>':''}
          ${S.lockY?'<span class="badge gold">🔒Y</span>':''}
          <input type="color" value="${vp.color}" onchange="changeColor(${i},this.value)">
        </div>
        <div class="vp-actions">
          <button class="vp-l2p" onclick="startL2P(${i})">由线到点</button>
          <button class="vp-tb" id="vtog_${i}" onclick="toggleVis(${i})">${vp.visible?'👁':'隐'}</button>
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

    // ★ X/Y scrubber 的 onChange 走 setVP，标记来源避免循环
    makeScrubber($(`sx_${i}`), {
      value: Math.round(vp.nx*S.cw), min:-9999, max:99999, step:1, decimals:0,
      onChange: v => setVP(i, v/S.cw, null, {fromScrubX:true})
    });
    const ys = makeScrubber($(`sy_${i}`), {
      value: Math.round(vp.ny*S.ch), min:-9999, max:99999, step:1, decimals:0,
      onChange: v => setVP(i, null, v/S.ch, {fromScrubY:true})
    });
    if (S.lockY) ys.setLocked(true);

    makeScrubber($(`sh_${i}`),  {value:vp.hal.hue,                        min:-180,max:180, step:1,  decimals:0,             onChange:v=>{vp.hal.hue=v;draw();}});
    makeScrubber($(`sa_${i}`),  {value:Math.round(vp.hal.alpha*100),       min:0,   max:100, step:1,  decimals:0, suffix:'%', onChange:v=>{vp.hal.alpha=v/100;draw();}});
    makeScrubber($(`slw_${i}`), {value:vp.hal.lineWidth,                   min:.1,  max:10,  step:.1, decimals:1,             onChange:v=>{vp.hal.lineWidth=v;draw();}});
    makeScrubber($(`sdn_${i}`), {value:vp.hal.density,                     min:3,   max:128, step:1,  decimals:0,             onChange:v=>{vp.hal.density=v;draw();}});
    makeScrubber($(`sfs_${i}`), {value:Math.round(vp.hal.fadeStart*100),   min:0,   max:100, step:1,  decimals:0, suffix:'%', onChange:v=>{vp.hal.fadeStart=v/100;draw();}});
    makeScrubber($(`sft_${i}`), {value:Math.round(vp.hal.fadeStrength*100),min:0,   max:100, step:1,  decimals:0, suffix:'%', onChange:v=>{vp.hal.fadeStrength=v/100;draw();}});
  });
}
function toggleVis(i)    { S.vps[i].visible=!S.vps[i].visible; $(`vtog_${i}`).textContent=S.vps[i].visible?'👁':'隐'; draw(); }
function changeColor(i,c){ S.vps[i].color=c; renderVPList(); draw(); }
function toggleSec(id,aid){ const b=$(id),a=$(aid),open=b.style.maxHeight!=='0px'; b.style.maxHeight=open?'0px':'4000px'; a.classList.toggle('open',!open); }

// ═══════════════════════════════════════════════════════════════
// 图片
// ═══════════════════════════════════════════════════════════════
function onDrop(e)  { e.preventDefault(); $('dropZone').classList.remove('dragover'); const f=e.dataTransfer.files[0]; if(f&&f.type.startsWith('image/'))loadFile(f); }
function loadImg(e) { const f=e.target.files[0]; if(f) loadFile(f); }
function loadFile(file) {
  const r=new FileReader(); r.onload=ev=>{const img=new Image();img.onload=()=>{S.bgImg=img;$('imgName').textContent=file.name;$('imgName').style.color='var(--accent)';draw();};img.src=ev.target.result;}; r.readAsDataURL(file);
}
function clearImg() { S.bgImg=null; $('imgName').textContent='未加载图片'; $('imgName').style.color='var(--text-dimmer)'; $('imgFile').value=''; draw(); }

// ═══════════════════════════════════════════════════════════════
// 导出
// ═══════════════════════════════════════════════════════════════
function selExpSz(b)  { document.querySelectorAll('.exp-sz-btn').forEach(x=>x.classList.remove('active')); b.classList.add('active'); S.expW=+b.dataset.w; S.expH=+b.dataset.h; }
function selExpFmt(b) { document.querySelectorAll('.exp-fmt-btn').forEach(x=>x.classList.remove('active')); b.classList.add('active'); S.expFmt=b.dataset.f; const cb=$('expTrans'); if(S.expFmt==='jpeg'){cb.checked=false;cb.disabled=true;}else cb.disabled=false; }
function exportImg() {
  setStatus('⏳ 正在渲染...');
  setTimeout(() => {
    const off=document.createElement('canvas'); off.width=S.expW; off.height=S.expH;
    renderTo(off, S.expW, S.expH, false);
    const mime=S.expFmt==='jpeg'?'image/jpeg':S.expFmt==='webp'?'image/webp':'image/png';
    const a=document.createElement('a'); a.href=off.toDataURL(mime,S.expFmt!=='png'?.95:undefined);
    a.download=`perspective_guide_${S.expW}x${S.expH}.${S.expFmt==='jpeg'?'jpg':S.expFmt}`; a.click();
    setStatus(`✅ 已导出 ${S.expW}×${S.expH}`);
  }, 50);
}

// ═══════════════════════════════════════════════════════════════
// 由线到点
// ═══════════════════════════════════════════════════════════════
function lsq(lines) {
  let A00=0,A01=0,A11=0,b0=0,b1=0;
  for (const l of lines) {
    const dx=l.x2-l.x1,dy=l.y2-l.y1,len=Math.sqrt(dx*dx+dy*dy); if(len<1)continue;
    const a=dy/len,b=-dx/len,c=a*l.x1+b*l.y1;
    A00+=a*a;A01+=a*b;A11+=b*b;b0+=a*c;b1+=b*c;
  }
  const det=A00*A11-A01*A01; if(Math.abs(det)<1e-10)return null;
  return {px:(b0*A11-b1*A01)/det, py:(b1*A00-b0*A01)/det};
}
function startL2P(vi) {
  if (MS.active) toggleMeasure(); if (L2P.active) cancelL2P();
  L2P = {active:true,vpIdx:vi,lines:[],drawing:false,drawStart:null,drawCur:null,result:null,dragEP:null};
  $('l2pVPName').textContent = '— '+S.vps[vi].name;
  $('l2pPanel').classList.add('active'); $('cWrap').classList.add('draw-mode'); $('drawBar').classList.add('show');
  $('hitOv').style.cursor='crosshair'; $('hint').textContent='画线模式：拖拽绘线 · 拖拽端点修改线迹';
  updL2P();
}
function cancelL2P() {
  L2P.active=false; $('l2pPanel').classList.remove('active'); $('cWrap').classList.remove('draw-mode'); $('drawBar').classList.remove('show');
  $('hint').textContent='点击画布添加灭点 · 拖拽移动 · 左右拖动或滚轮调整数值'; draw();
}
function confirmL2P() {
  if (!L2P.result) return;
  setVP(L2P.vpIdx, L2P.result.nx, L2P.result.ny, {redraw:false});
  const name=S.vps[L2P.vpIdx].name; cancelL2P(); renderVPList(); draw();
  setStatus(`✅ ${name} 已移动到交点`);
}
function updL2P() {
  const n=L2P.lines.length;
  $('l2pStatus').textContent = n===0?'请在画布上拖拽绘制第 1 条线段…':n===1?'已绘制 1 条，再画 1 条即可计算交点':`已绘制 ${n} 条线`;
  const ll=$('l2pLines'); ll.innerHTML='';
  L2P.lines.forEach((ln,i)=>{
    const d=document.createElement('div'); d.className='l2p-line';
    d.innerHTML=`<span>线段${i+1}:(${Math.round(ln.x1)},${Math.round(ln.y1)})→(${Math.round(ln.x2)},${Math.round(ln.y2)})</span><span class="l2p-del" onclick="delL2PLine(${i})">✕</span>`;
    ll.appendChild(d);
  });
  const re=$('l2pResult'), cb=$('l2pConfirm');
  if (n>=2) {
    const pt=lsq(L2P.lines);
    if (pt) { L2P.result={nx:pt.px/S.cw,ny:pt.py/S.ch}; re.style.display='block'; re.textContent=`✓ 最优交点：(${Math.round(pt.px)}, ${Math.round(pt.py)}) px`; cb.disabled=false; }
    else    { L2P.result=null; re.style.display='none'; cb.disabled=true; }
  } else { L2P.result=null; re.style.display='none'; cb.disabled=true; }
  draw();
}
function delL2PLine(i) { L2P.lines.splice(i,1); updL2P(); }

// ═══════════════════════════════════════════════════════════════
// 测量模式
// ═══════════════════════════════════════════════════════════════
function toggleMeasure() {
  if (MS.active) {
    MS.active=false; MS.pins=[]; MS.dragVP=-1; MS.dragPin=null;
    $('measurePanel').classList.remove('active'); $('cWrap').classList.remove('measure-mode'); $('measureBar').classList.remove('show');
    $('measureBtn').classList.remove('measure-active');
    $('hint').textContent='点击画布添加灭点 · 拖拽移动 · 左右拖动或滚轮调整数值'; draw();
  } else {
    if (L2P.active) cancelL2P();
    MS.active=true; MS.pins=[]; MS.dragVP=-1; MS.dragPin=null;
    MS.selVPs = new Set(S.vps.map((_,i)=>i).filter(i=>S.vps[i].visible));
    $('measurePanel').classList.add('active'); $('cWrap').classList.add('measure-mode'); $('measureBar').classList.add('show');
    $('measureBtn').classList.add('measure-active');
    $('hint').textContent='测量模式：拖动灭点沿地平线滑动 · 点击空白处标记参考点';
    renderMVList(); updPinLabel(); draw();
  }
}
function renderMVList() {
  const el=$('mvList'); el.innerHTML='';
  S.vps.forEach((vp,i)=>{
    const item=document.createElement('div'); item.className='mv-item'+(MS.selVPs.has(i)?' sel':'');
    item.innerHTML=`<span class="mv-dot" style="background:${vp.color}"></span><span>${vp.name}</span>`;
    item.onclick=()=>{ MS.selVPs.has(i)?MS.selVPs.delete(i):MS.selVPs.add(i); item.classList.toggle('sel',MS.selVPs.has(i)); draw(); };
    el.appendChild(item);
  });
}
function updPinLabel() { $('pinLabel').textContent=`标记点：${MS.pins.length} / ${MAX_PINS}`; $('hideRow').style.display=MS.pins.length>0?'flex':'none'; }
function clearPins()   { MS.pins=[]; updPinLabel(); draw(); }

// ═══════════════════════════════════════════════════════════════
// 画布事件
// ═══════════════════════════════════════════════════════════════
function bindEvents() {
  const ov=$('hitOv');
  ov.addEventListener('mousedown',  onMD);
  ov.addEventListener('mousemove',  onMM);
  ov.addEventListener('mouseup',    onMU);
  ov.addEventListener('mouseleave', onML);
  ov.addEventListener('touchstart', onTS, {passive:false});
  ov.addEventListener('touchmove',  onTM, {passive:false});
  ov.addEventListener('touchend',   onTE);
}
function ov2cv(e) {
  const oR=$('hitOv').getBoundingClientRect(), cR=$('cWrap').getBoundingClientRect();
  const px=(e.clientX-oR.left-(cR.left-oR.left))*S.cw/cR.width;
  const py=(e.clientY-oR.top-(cR.top-oR.top))*S.ch/cR.height;
  return {px, py, nx:px/S.cw, ny:py/S.ch};
}
function hitVP(nx,ny)   { for(let i=S.vps.length-1;i>=0;i--){const v=S.vps[i],dx=(v.nx-nx)*S.cw,dy=(v.ny-ny)*S.ch;if(Math.sqrt(dx*dx+dy*dy)<16)return i;}return -1; }
function hitEP(px,py)   { for(let i=0;i<L2P.lines.length;i++){const l=L2P.lines[i];if(Math.sqrt((px-l.x1)**2+(py-l.y1)**2)<10)return{i,e:'s'};if(Math.sqrt((px-l.x2)**2+(py-l.y2)**2)<10)return{i,e:'e'};}return null; }
function hitPin(px,py)  { for(let i=MS.pins.length-1;i>=0;i--){const p=MS.pins[i];if(Math.sqrt((p.nx*S.cw-px)**2+(p.ny*S.ch-py)**2)<10)return i;}return -1; }

function onMD(e) {
  const {px,py,nx,ny}=ov2cv(e);
  if (MS.active) {
    const hv=hitVP(nx,ny); if(hv>=0){MS.dragVP=hv;MS.dragOffNX=S.vps[hv].nx-nx;$('hitOv').style.cursor='ew-resize';return;}
    const hp=hitPin(px,py); if(hp>=0){MS.dragPin=hp;$('hitOv').style.cursor='grabbing';return;}
    if(nx>=0&&nx<=1&&ny>=0&&ny<=1){if(MS.pins.length<MAX_PINS){MS.pins.push({nx,ny});updPinLabel();draw();}else setStatus('⚠️ 最多标记 4 个点');}
    return;
  }
  if (L2P.active) { const ep=hitEP(px,py); if(ep){L2P.dragEP=ep;return;} L2P.drawing=true;L2P.drawStart={px,py};L2P.drawCur={px,py};return; }
  const hv=hitVP(nx,ny);
  if (hv>=0) { S.dragging=hv;S.dragOffNX=S.vps[hv].nx-nx;S.dragOffNY=S.vps[hv].ny-ny;$('hitOv').style.cursor='grabbing'; }
  else if (nx>=0&&nx<=1&&ny>=0&&ny<=1) {
    const c=TYPE_CFG[S.type];
    if (S.vps.length<c.count) { const idx=S.vps.length; S.vps.push({nx,ny,name:c.names[idx]||`VP${idx+1}`,color:VP_COLORS[idx%VP_COLORS.length],visible:true,hal:DEF_HAL()}); renderVPList(); draw(); }
  }
}
function onMM(e) {
  const {px,py,nx,ny}=ov2cv(e);
  if (MS.active) {
    MS.mx=px;MS.my=py;MS.inCanvas=(nx>=0&&nx<=1&&ny>=0&&ny<=1);
    if(MS.dragVP>=0){setVP(MS.dragVP,Math.max(-2,Math.min(3,nx+MS.dragOffNX)),null);return;}
    if(MS.dragPin!=null){MS.pins[MS.dragPin]={nx:Math.max(0,Math.min(1,nx)),ny:Math.max(0,Math.min(1,ny))};draw();return;}
    $('hitOv').style.cursor=hitVP(nx,ny)>=0?'ew-resize':hitPin(px,py)>=0?'grab':'crosshair'; draw(); return;
  }
  if(L2P.active&&L2P.dragEP){const l=L2P.lines[L2P.dragEP.i];if(L2P.dragEP.e==='s'){l.x1=px;l.y1=py;}else{l.x2=px;l.y2=py;}updL2P();return;}
  if(L2P.active&&L2P.drawing){L2P.drawCur={px,py};draw();return;}
  if(L2P.active){$('hitOv').style.cursor=hitEP(px,py)?'grab':'crosshair';return;}
  if(S.dragging>=0){setVP(S.dragging,nx+S.dragOffNX,ny+S.dragOffNY);}
  else{$('hitOv').style.cursor=hitVP(nx,ny)>=0?(S.lockY?'ew-resize':'grab'):'crosshair';}
}
function onMU(e) {
  const {px,py}=ov2cv(e);
  if(MS.active){MS.dragVP=-1;MS.dragPin=null;$('hitOv').style.cursor='crosshair';return;}
  if(L2P.active&&L2P.dragEP){L2P.dragEP=null;$('hitOv').style.cursor='crosshair';return;}
  if(L2P.active&&L2P.drawing){
    L2P.drawing=false;
    const s=L2P.drawStart,dx=px-s.px,dy=py-s.py;
    if(Math.sqrt(dx*dx+dy*dy)>8)L2P.lines.push({x1:s.px,y1:s.py,x2:px,y2:py});
    L2P.drawStart=null;L2P.drawCur=null;updL2P();return;
  }
  S.dragging=-1;$('hitOv').style.cursor='crosshair';
}
function onML() {
  if(MS.active){
    MS.inCanvas=false;
    if(MS.dragVP>=0){document.addEventListener('mousemove',_dmv);document.addEventListener('mouseup',_dmu);}
    if(MS.dragPin!=null){document.addEventListener('mousemove',_dmp);document.addEventListener('mouseup',_dmpu);}
    draw();return;
  }
  if(L2P.active&&L2P.drawing){L2P.drawing=false;L2P.drawStart=null;L2P.drawCur=null;draw();return;}
  if(L2P.active&&L2P.dragEP){document.addEventListener('mousemove',_dep);document.addEventListener('mouseup',_deu);return;}
  if(S.dragging>=0){document.addEventListener('mousemove',_ddrag);document.addEventListener('mouseup',_ddragup);}
}
const _dmv    = e=>{if(MS.dragVP>=0){const{nx}=ov2cv(e);setVP(MS.dragVP,Math.max(-2,Math.min(3,nx+MS.dragOffNX)),null);}};
const _dmu    = ()=>{MS.dragVP=-1;document.removeEventListener('mousemove',_dmv);document.removeEventListener('mouseup',_dmu);};
const _dmp    = e=>{if(MS.dragPin!=null){const{nx,ny}=ov2cv(e);MS.pins[MS.dragPin]={nx:Math.max(0,Math.min(1,nx)),ny:Math.max(0,Math.min(1,ny))};draw();}};
const _dmpu   = ()=>{MS.dragPin=null;document.removeEventListener('mousemove',_dmp);document.removeEventListener('mouseup',_dmpu);};
const _ddrag  = e=>{if(S.dragging>=0){const{nx,ny}=ov2cv(e);setVP(S.dragging,nx+S.dragOffNX,ny+S.dragOffNY);}};
const _ddragup= ()=>{S.dragging=-1;$('hitOv').style.cursor='crosshair';document.removeEventListener('mousemove',_ddrag);document.removeEventListener('mouseup',_ddragup);};
const _dep    = e=>{if(!L2P.dragEP)return;const{px,py}=ov2cv(e);const l=L2P.lines[L2P.dragEP.i];if(L2P.dragEP.e==='s'){l.x1=px;l.y1=py;}else{l.x2=px;l.y2=py;}updL2P();};
const _deu    = ()=>{L2P.dragEP=null;document.removeEventListener('mousemove',_dep);document.removeEventListener('mouseup',_deu);};

function onTS(e) {
  e.preventDefault();const t=e.touches[0];const{px,py,nx,ny}=ov2cv(t);
  if(MS.active){const hv=hitVP(nx,ny);if(hv>=0){MS.dragVP=hv;MS.dragOffNX=S.vps[hv].nx-nx;return;}const hp=hitPin(px,py);if(hp>=0){MS.dragPin=hp;return;}if(nx>=0&&nx<=1&&ny>=0&&ny<=1&&MS.pins.length<MAX_PINS){MS.pins.push({nx,ny});updPinLabel();draw();}return;}
  if(L2P.active){const ep=hitEP(px,py);if(ep){L2P.dragEP=ep;return;}L2P.drawing=true;L2P.drawStart={px,py};L2P.drawCur={px,py};return;}
  const hv=hitVP(nx,ny);
  if(hv>=0){S.dragging=hv;S.dragOffNX=S.vps[hv].nx-nx;S.dragOffNY=S.vps[hv].ny-ny;}
  else if(nx>=0&&nx<=1&&ny>=0&&ny<=1){const c=TYPE_CFG[S.type];if(S.vps.length<c.count){const idx=S.vps.length;S.vps.push({nx,ny,name:c.names[idx]||`VP${idx+1}`,color:VP_COLORS[idx%VP_COLORS.length],visible:true,hal:DEF_HAL()});renderVPList();draw();}}
}
function onTM(e) {
  e.preventDefault();const t=e.touches[0];const{px,py,nx,ny}=ov2cv(t);
  if(MS.active){MS.mx=px;MS.my=py;MS.inCanvas=(nx>=0&&nx<=1&&ny>=0&&ny<=1);if(MS.dragVP>=0){setVP(MS.dragVP,Math.max(-2,Math.min(3,nx+MS.dragOffNX)),null);return;}if(MS.dragPin!=null){MS.pins[MS.dragPin]={nx:Math.max(0,Math.min(1,nx)),ny:Math.max(0,Math.min(1,ny))};draw();return;}draw();return;}
  if(L2P.active&&L2P.dragEP){const l=L2P.lines[L2P.dragEP.i];if(L2P.dragEP.e==='s'){l.x1=px;l.y1=py;}else{l.x2=px;l.y2=py;}updL2P();return;}
  if(L2P.active&&L2P.drawing){L2P.drawCur={px,py};draw();return;}
  if(S.dragging>=0)setVP(S.dragging,nx+S.dragOffNX,ny+S.dragOffNY);
}
function onTE(e) {
  if(MS.active){MS.dragVP=-1;MS.dragPin=null;return;}
  if(L2P.active&&L2P.dragEP){L2P.dragEP=null;return;}
  if(L2P.active&&L2P.drawing){
    L2P.drawing=false;
    if(L2P.drawStart&&L2P.drawCur){const s=L2P.drawStart,en=L2P.drawCur,dx=en.px-s.px,dy=en.py-s.py;if(Math.sqrt(dx*dx+dy*dy)>8){L2P.lines.push({x1:s.px,y1:s.py,x2:en.px,y2:en.py});updL2P();}}
    L2P.drawStart=null;L2P.drawCur=null;draw();return;
  }
  S.dragging=-1;
}

// ═══════════════════════════════════════════════════════════════
// 绘制
// ═══════════════════════════════════════════════════════════════
function draw() { renderTo($('cv'), S.cw, S.ch, true); }

function renderTo(tc, cw, ch, markers) {
  const c=tc.getContext('2d'); c.clearRect(0,0,cw,ch);
  const transp=!markers&&$('expTrans')?.checked&&S.expFmt!=='jpeg';
  if(!transp){c.fillStyle='#fff';c.fillRect(0,0,cw,ch);}
  if(S.bgImg&&(markers||$('expBg')?.checked)){
    c.save();c.globalAlpha=S.bgOp;
    const iw=S.bgImg.width,ih=S.bgImg.height,sc=Math.min(cw/iw,ch/ih)*(S.bgSc/100);
    c.drawImage(S.bgImg,(cw-iw*sc)/2,(ch-ih*sc)/2,iw*sc,ih*sc);c.restore();
  }
  if(markers){
    c.strokeStyle=S.bgImg?'rgba(100,100,100,.08)':'rgba(0,0,0,.04)';c.lineWidth=.5;
    for(let x=0;x<cw;x+=20){c.beginPath();c.moveTo(x,0);c.lineTo(x,ch);c.stroke();}
    for(let y=0;y<ch;y+=20){c.beginPath();c.moveTo(0,y);c.lineTo(cw,y);c.stroke();}
  }
  const hideL=MS.active&&MS.pins.length>0&&$('hideLines')?.checked;
  if(!hideL){
    if(S.type===5)drawFisheye(c,cw,ch);
    else S.vps.forEach((vp,i)=>{if(vp.visible)drawLines(c,cw,ch,vp,i);});
  }
  const h=calcHorizon(); if(h)drawHorizon(c,cw,ch,h);
  if(markers)S.vps.forEach((vp,i)=>drawMarker(c,cw,ch,vp,i));
  if(markers&&L2P.active)drawL2POv(c,cw,ch);
  if(markers&&MS.active)drawMSOv(c,cw,ch);
}

// 直线与画布矩形求交区间 [tEnter, tExit]
function cvInterval(ax,ay,dx,dy,cw,ch){
  let tMin=-Infinity,tMax=Infinity;
  if(Math.abs(dx)<1e-9){if(ax<0||ax>cw)return null;}
  else{const t1=(0-ax)/dx,t2=(cw-ax)/dx;tMin=Math.max(tMin,Math.min(t1,t2));tMax=Math.min(tMax,Math.max(t1,t2));}
  if(Math.abs(dy)<1e-9){if(ay<0||ay>ch)return null;}
  else{const t1=(0-ay)/dy,t2=(ch-ay)/dy;tMin=Math.max(tMin,Math.min(t1,t2));tMax=Math.min(tMax,Math.max(t1,t2));}
  return tMin>tMax-1e-9?null:[tMin,tMax];
}

// 颜色工具
function hexRgb(h){return{r:parseInt(h.slice(1,3),16),g:parseInt(h.slice(3,5),16),b:parseInt(h.slice(5,7),16)};}
function rgbHsl(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b);let h,s,l=(mx+mn)/2;if(mx===mn){h=s=0;}else{const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);switch(mx){case r:h=(g-b)/d+(g<b?6:0);break;case g:h=(b-r)/d+2;break;case b:h=(r-g)/d+4;break;}h/=6;}return{h,s,l};}
function hslRgb(h,s,l){let r,g,b;if(s===0){r=g=b=l;}else{const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q,f=(p,q,t)=>{if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p;};r=f(p,q,h+1/3);g=f(p,q,h);b=f(p,q,h-1/3);}return{r:Math.round(r*255),g:Math.round(g*255),b:Math.round(b*255)};}
function halColor(vp){const b=hexRgb(vp.color),hs=rgbHsl(b.r,b.g,b.b);hs.h=((hs.h+vp.hal.hue/360)%1+1)%1;return hslRgb(hs.h,hs.s,hs.l);}

function drawLines(c,cw,ch,vp,idx){
  c.save();c.setLineDash([]);
  const vpx=vp.nx*cw,vpy=vp.ny*ch,rgb=halColor(vp),n=vp.hal.density;
  const ba=vp.hal.alpha,ma=ba*(1-vp.hal.fadeStrength);
  let angles=[];
  if(S.type===1){for(let i=0;i<n;i++)angles.push(i/n*Math.PI*2);}
  else if(S.type===2){const sa=idx===0?-Math.PI/2:Math.PI/2,ea=idx===0?Math.PI/2:Math.PI*3/2;for(let i=0;i<=n;i++)angles.push(sa+i/n*(ea-sa));}
  else if(S.type===3){if(idx===0){for(let i=0;i<=n;i++)angles.push(-Math.PI/2+i/n*Math.PI);}else if(idx===1){for(let i=0;i<=n;i++)angles.push(Math.PI/2+i/n*Math.PI);}else{for(let i=0;i<n;i++)angles.push(i/n*Math.PI*2);}}
  const full=S.type===1||(S.type===3&&idx===2);
  angles.forEach(a=>{
    const dx=Math.cos(a),dy=Math.sin(a);
    const iv=cvInterval(vpx,vpy,dx,dy,cw,ch); if(!iv)return;
    let[tE,tX]=iv;
    if(!full){tE=Math.max(tE,0);if(tE>tX-1e-9)return;}
    const sx=vpx+dx*tE,sy=vpy+dy*tE,ex=vpx+dx*tX,ey=vpy+dy*tX;
    const gx0=vpx+dx*Math.max(tE,0),gy0=vpy+dy*Math.max(tE,0);
    const g=c.createLinearGradient(gx0,gy0,ex,ey);
    g.addColorStop(0,`rgba(${rgb.r},${rgb.g},${rgb.b},${ma.toFixed(3)})`);
    g.addColorStop(Math.min(vp.hal.fadeStart,.99),`rgba(${rgb.r},${rgb.g},${rgb.b},${ba.toFixed(3)})`);
    g.addColorStop(1,`rgba(${rgb.r},${rgb.g},${rgb.b},${ba.toFixed(3)})`);
    c.strokeStyle=g;c.lineWidth=vp.hal.lineWidth;c.beginPath();c.moveTo(sx,sy);c.lineTo(ex,ey);c.stroke();
  });
  c.restore();
}

function drawFisheye(c,cw,ch){
  if(S.vps.length<5)return;
  const L={x:S.vps[0].nx*cw,y:S.vps[0].ny*ch},R={x:S.vps[1].nx*cw,y:S.vps[1].ny*ch};
  const T={x:S.vps[2].nx*cw,y:S.vps[2].ny*ch},B={x:S.vps[3].nx*cw,y:S.vps[3].ny*ch};
  const C={x:S.vps[4].nx*cw,y:S.vps[4].ny*ch};
  const nH=S.vps[0].hal.density,nV=S.vps[2].hal.density;
  const curve=(p0,ctrl,p1,vp,g0,g1)=>{
    const rgb=halColor(vp),ba=vp.hal.alpha,ma=ba*(1-vp.hal.fadeStrength);
    const g=c.createLinearGradient(g0.x,g0.y,g1.x,g1.y);
    g.addColorStop(0,`rgba(${rgb.r},${rgb.g},${rgb.b},${ma.toFixed(3)})`);
    g.addColorStop(Math.min(vp.hal.fadeStart,.45),`rgba(${rgb.r},${rgb.g},${rgb.b},${ba.toFixed(3)})`);
    g.addColorStop(1-Math.min(vp.hal.fadeStart,.45),`rgba(${rgb.r},${rgb.g},${rgb.b},${ba.toFixed(3)})`);
    g.addColorStop(1,`rgba(${rgb.r},${rgb.g},${rgb.b},${ma.toFixed(3)})`);
    c.save();c.strokeStyle=g;c.lineWidth=vp.hal.lineWidth;c.setLineDash([]);
    c.beginPath();c.moveTo(p0.x,p0.y);c.quadraticCurveTo(ctrl.x,ctrl.y,p1.x,p1.y);c.stroke();c.restore();
  };
  for(let i=0;i<=nH;i++){const t=i/nH,by=T.y+t*(B.y-T.y);curve(L,{x:C.x,y:by},R,S.vps[0],L,R);}
  for(let i=0;i<=nV;i++){const t=i/nV,bx=L.x+t*(R.x-L.x);curve(T,{x:bx,y:C.y},B,S.vps[2],T,B);}
}

function drawHorizon(c,cw,ch,h){
  c.save();c.setLineDash([6,4]);c.lineWidth=1.5;
  if(h.mode==='h'){
    const py=h.ny*ch,g=c.createLinearGradient(0,0,cw,0);
    g.addColorStop(0,'rgba(217,119,6,0)');g.addColorStop(.08,'rgba(217,119,6,.55)');g.addColorStop(.92,'rgba(217,119,6,.55)');g.addColorStop(1,'rgba(217,119,6,0)');
    c.strokeStyle=g;c.beginPath();c.moveTo(0,py);c.lineTo(cw,py);c.stroke();
    c.setLineDash([]);c.fillStyle='rgba(217,119,6,.12)';c.fillRect(4,py-14,44,14);c.fillStyle='rgba(180,100,0,.9)';c.font='bold 9px Arial';c.fillText('地平线',6,py-3);
  }else{
    const x1=h.nx1*cw,y1=h.ny1*ch,x2=h.nx2*cw,y2=h.ny2*ch;
    let sx,sy,ex,ey;
    if(Math.abs(x2-x1)<.001){sx=x1;sy=0;ex=x1;ey=ch;}
    else{const k=(y2-y1)/(x2-x1),b=y1-k*x1;sx=-300;sy=k*sx+b;ex=cw+300;ey=k*ex+b;}
    c.strokeStyle='rgba(217,119,6,.5)';c.beginPath();c.moveTo(sx,sy);c.lineTo(ex,ey);c.stroke();
    const mx=(x1+x2)/2,my=(y1+y2)/2;c.setLineDash([]);c.fillStyle='rgba(217,119,6,.12)';c.fillRect(mx-22,my-14,44,14);c.fillStyle='rgba(180,100,0,.9)';c.font='bold 9px Arial';c.fillText('地平线',mx-20,my-3);
  }
  c.restore();
}

function drawMarker(c,cw,ch,vp,idx){
  const x=vp.nx*cw,y=vp.ny*ch;
  const isHVP=(HVP_IDX[S.type]||[]).includes(idx),isCtr=S.type===5&&idx===4;
  const outside=x<-2||x>cw+2||y<-2||y>ch+2;
  if(outside){
    const ax=Math.max(14,Math.min(cw-14,x)),ay=Math.max(14,Math.min(ch-14,y)),ang=Math.atan2(y-ch/2,x-cw/2);
    c.save();c.fillStyle=vp.color;c.globalAlpha=.9;c.translate(ax,ay);c.rotate(ang);
    c.beginPath();c.moveTo(10,0);c.lineTo(-6,-5);c.lineTo(-6,5);c.closePath();c.fill();c.restore();
    c.save();c.fillStyle=vp.color;c.font='bold 9px Arial';
    c.fillText(vp.name+'↗',Math.max(4,Math.min(cw-52,x>cw?cw-52:4)),Math.max(12,Math.min(ch-4,y<0?12:ch-4)));c.restore();
    return;
  }
  c.save();
  if(L2P.active&&L2P.vpIdx===idx){c.strokeStyle='#16a34a';c.lineWidth=2.5;c.setLineDash([3,2]);c.beginPath();c.arc(x,y,19,0,Math.PI*2);c.stroke();c.setLineDash([]);}
  if(MS.active&&MS.selVPs.has(idx)){c.strokeStyle='rgba(124,58,237,.7)';c.lineWidth=2;c.setLineDash([2,2]);c.beginPath();c.arc(x,y,16,0,Math.PI*2);c.stroke();c.setLineDash([]);}
  if(isHVP){c.strokeStyle='rgba(217,119,6,.65)';c.lineWidth=2;c.setLineDash([3,2]);c.beginPath();c.arc(x,y,13,0,Math.PI*2);c.stroke();c.setLineDash([]);}
  if(S.lockY){c.strokeStyle='rgba(217,119,6,.8)';c.lineWidth=1.5;c.setLineDash([2,2]);c.beginPath();c.moveTo(x-10,y);c.lineTo(x+10,y);c.stroke();c.setLineDash([]);}
  if(isCtr){c.strokeStyle=vp.color;c.lineWidth=1.5;c.setLineDash([2,2]);c.beginPath();c.arc(x,y,20,0,Math.PI*2);c.stroke();c.setLineDash([]);c.beginPath();c.moveTo(x-14,y);c.lineTo(x+14,y);c.moveTo(x,y-14);c.lineTo(x,y+14);c.stroke();}
  const grd=c.createRadialGradient(x,y,2,x,y,16);grd.addColorStop(0,vp.color+'55');grd.addColorStop(1,vp.color+'00');
  c.fillStyle=grd;c.beginPath();c.arc(x,y,16,0,Math.PI*2);c.fill();
  c.strokeStyle=vp.color;c.lineWidth=2;c.setLineDash([]);c.beginPath();c.arc(x,y,7,0,Math.PI*2);c.stroke();
  c.fillStyle=vp.color;c.beginPath();c.arc(x,y,3,0,Math.PI*2);c.fill();
  if(!isCtr){c.strokeStyle='rgba(0,0,0,.2)';c.lineWidth=1;c.beginPath();c.moveTo(x-6,y);c.lineTo(x+6,y);if(!S.lockY){c.moveTo(x,y-6);c.lineTo(x,y+6);}c.stroke();}
  c.fillStyle=vp.color;c.font='bold 9px Arial';c.fillText(vp.name,x+10,y-8);
  c.restore();
}

function drawL2POv(c,cw,ch){
  const vc=L2P.vpIdx>=0?S.vps[L2P.vpIdx].color:'#16a34a';
  L2P.lines.forEach(ln=>{
    const dx=ln.x2-ln.x1,dy=ln.y2-ln.y1,len=Math.sqrt(dx*dx+dy*dy);
    if(len>0){const ux=dx/len,uy=dy/len;c.save();c.strokeStyle=vc;c.lineWidth=1;c.globalAlpha=.18;c.setLineDash([4,6]);c.beginPath();c.moveTo(ln.x1-ux*4000,ln.y1-uy*4000);c.lineTo(ln.x2+ux*4000,ln.y2+uy*4000);c.stroke();c.restore();}
    c.save();c.strokeStyle=vc;c.lineWidth=2;c.globalAlpha=.9;c.setLineDash([5,3]);c.beginPath();c.moveTo(ln.x1,ln.y1);c.lineTo(ln.x2,ln.y2);c.stroke();c.restore();
    [[ln.x1,ln.y1],[ln.x2,ln.y2]].forEach(([ex,ey])=>{c.save();c.fillStyle='#fff';c.strokeStyle=vc;c.lineWidth=2;c.globalAlpha=.95;c.beginPath();c.arc(ex,ey,6,0,Math.PI*2);c.fill();c.stroke();c.fillStyle=vc;c.beginPath();c.arc(ex,ey,3,0,Math.PI*2);c.fill();c.restore();});
  });
  if(L2P.drawing&&L2P.drawStart&&L2P.drawCur){c.save();c.strokeStyle=vc;c.lineWidth=2;c.globalAlpha=.65;c.setLineDash([4,3]);c.beginPath();c.moveTo(L2P.drawStart.px,L2P.drawStart.py);c.lineTo(L2P.drawCur.px,L2P.drawCur.py);c.stroke();c.restore();}
  if(L2P.result){const rx=L2P.result.nx*cw,ry=L2P.result.ny*ch;c.save();c.strokeStyle='#16a34a';c.lineWidth=2;c.globalAlpha=.95;c.setLineDash([]);c.beginPath();c.arc(rx,ry,11,0,Math.PI*2);c.stroke();c.beginPath();c.moveTo(rx-8,ry);c.lineTo(rx+8,ry);c.moveTo(rx,ry-8);c.lineTo(rx,ry+8);c.stroke();c.fillStyle='rgba(22,163,74,.15)';c.beginPath();c.arc(rx,ry,11,0,Math.PI*2);c.fill();c.restore();}
}

function drawMSOv(c,cw,ch){
  const pins=MS.pins;
  if(pins.length===4){
    const cx=pins.reduce((s,p)=>s+p.nx,0)/4,cy=pins.reduce((s,p)=>s+p.ny,0)/4;
    const sorted=[...pins].sort((a,b)=>Math.atan2(a.ny-cy,a.nx-cx)-Math.atan2(b.ny-cy,b.nx-cx));
    c.save();c.beginPath();sorted.forEach((p,i)=>{const x=p.nx*cw,y=p.ny*ch;i===0?c.moveTo(x,y):c.lineTo(x,y);});c.closePath();c.fillStyle='rgba(239,68,68,0.18)';c.fill();c.strokeStyle='rgba(239,68,68,0.6)';c.lineWidth=1.5;c.setLineDash([4,3]);c.stroke();c.setLineDash([]);c.restore();
  }else if(pins.length>=2){
    c.save();c.beginPath();pins.forEach((p,i)=>{const x=p.nx*cw,y=p.ny*ch;i===0?c.moveTo(x,y):c.lineTo(x,y);});if(pins.length===3)c.closePath();c.strokeStyle='rgba(239,68,68,0.5)';c.lineWidth=1.5;c.setLineDash([4,3]);c.stroke();c.setLineDash([]);c.restore();
  }
  pins.forEach(pin=>{
    const px=pin.nx*cw,py=pin.ny*ch;
    MS.selVPs.forEach(i=>{if(i>=S.vps.length)return;const vp=S.vps[i];if(!vp.visible)return;const rgb=hexRgb(vp.color);c.save();c.strokeStyle=`rgba(${rgb.r},${rgb.g},${rgb.b},0.65)`;c.lineWidth=1.5;c.setLineDash([5,4]);c.beginPath();c.moveTo(px,py);c.lineTo(vp.nx*cw,vp.ny*ch);c.stroke();c.restore();});
    c.save();c.fillStyle='rgba(239,68,68,0.9)';c.strokeStyle='#fff';c.lineWidth=2;c.beginPath();c.arc(px,py,5,0,Math.PI*2);c.fill();c.stroke();c.restore();
  });
  if(MS.inCanvas){
    const mx=MS.mx,my=MS.my;
    c.save();c.strokeStyle='rgba(124,58,237,.22)';c.lineWidth=1;c.setLineDash([4,5]);c.beginPath();c.moveTo(mx,0);c.lineTo(mx,ch);c.stroke();c.beginPath();c.moveTo(0,my);c.lineTo(cw,my);c.stroke();c.setLineDash([]);c.restore();
    MS.selVPs.forEach(i=>{if(i>=S.vps.length)return;const vp=S.vps[i];if(!vp.visible)return;const rgb=hexRgb(vp.color);c.save();c.strokeStyle=`rgba(${rgb.r},${rgb.g},${rgb.b},0.85)`;c.lineWidth=2;c.setLineDash([]);c.beginPath();c.moveTo(mx,my);c.lineTo(vp.nx*cw,vp.ny*ch);c.stroke();c.restore();});
    c.save();c.fillStyle='rgba(124,58,237,.9)';c.beginPath();c.arc(mx,my,4,0,Math.PI*2);c.fill();c.strokeStyle='#fff';c.lineWidth=1.5;c.beginPath();c.arc(mx,my,4,0,Math.PI*2);c.stroke();c.restore();
  }
  const hvps=HVP_IDX[S.type]||[];
  if(hvps.length>=1&&S.vps.length>hvps[hvps.length-1]){const hy=S.vps[hvps[0]].ny*ch;c.save();c.strokeStyle='rgba(217,119,6,.3)';c.lineWidth=1.5;c.setLineDash([3,4]);c.beginPath();c.moveTo(0,hy);c.lineTo(cw,hy);c.stroke();c.setLineDash([]);c.restore();}
}

document.addEventListener('DOMContentLoaded', init);
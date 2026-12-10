/**
 * utils.js — 通用工具集（DOM / 数学几何 / 色彩转换 / Canvas 绘图原语）
 */
const $  = id => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ── 数学与几何工具 ─────────────────────────────────────────────
const Geo = {
  clamp: (v, min, max) => Math.min(max, Math.max(min, v)),
  dist:  (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
  lerp:  (a, b, t) => a + (b - a) * t,
  lerpPt:(p0, p1, t) => ({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t }),

  /** 射线 P(t) = (ax,ay) + t*(dx,dy) 与矩形 [0,cw]×[0,ch] 的交集参数区间 [tMin, tMax] */
  cvInterval(ax, ay, dx, dy, cw, ch) {
    let tMin = -Infinity, tMax = Infinity;
    if (Math.abs(dx) < 1e-9) {
      if (ax < 0 || ax > cw) return null;
    } else {
      const t1 = -ax / dx, t2 = (cw - ax) / dx;
      tMin = Math.max(tMin, Math.min(t1, t2));
      tMax = Math.min(tMax, Math.max(t1, t2));
    }
    if (Math.abs(dy) < 1e-9) {
      if (ay < 0 || ay > ch) return null;
    } else {
      const t1 = -ay / dy, t2 = (ch - ay) / dy;
      tMin = Math.max(tMin, Math.min(t1, t2));
      tMax = Math.min(tMax, Math.max(t1, t2));
    }
    return tMin > tMax - 1e-9 ? null : [tMin, tMax];
  },

  /**
   * 求严格穿过三点 p1 -> pm -> p2 的精确圆弧参数（用于鱼眼五点透视球面经纬线）
   * 若三点近似共线或半径过大，返回 { type: 'line', p1, p2 } 平滑退化为直线段
   */
  arcThrough3Pts(p1, pm, p2) {
    const d12 = Geo.dist(p1.x, p1.y, p2.x, p2.y);
    if (d12 < 1e-3) return null;

    const x1 = p1.x, y1 = p1.y, x2 = pm.x, y2 = pm.y, x3 = p2.x, y3 = p2.y;
    const D = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
    if (Math.abs(D) < 1e-3) return { type: 'line', p1, p2 };

    const s1 = x1 * x1 + y1 * y1, s2 = x2 * x2 + y2 * y2, s3 = x3 * x3 + y3 * y3;
    const cx = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / D;
    const cy = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / D;
    const r  = Math.hypot(x1 - cx, y1 - cy);

    if (!isFinite(r) || r > 1e6) return { type: 'line', p1, p2 };

    const a1 = Math.atan2(y1 - cy, x1 - cx);
    const am = Math.atan2(y2 - cy, x2 - cx);
    const a2 = Math.atan2(y3 - cy, x3 - cx);

    const normCCW = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const spanCCW = normCCW(a2 - a1);
    const midCCW  = normCCW(am - a1);
    // 若中间点 pm 不在 a1->a2 的逆时针弧段上，则需要顺时针绘制 (ccw = true 在 Canvas 2D 坐标系中为逆时针角度递减)
    const anticlockwise = midCCW > spanCCW;

    return { type: 'arc', cx, cy, r, startAngle: a1, endAngle: a2, anticlockwise };
  },

  /** 最小二乘法求多条线段所在直线的最优交点 */
  leastSquaresIntersection(lines) {
    let A00 = 0, A01 = 0, A11 = 0, b0 = 0, b1 = 0;
    for (const l of lines) {
      const dx = l.x2 - l.x1, dy = l.y2 - l.y1, len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const a = dy / len, b = -dx / len, c = a * l.x1 + b * l.y1;
      A00 += a * a; A01 += a * b; A11 += b * b;
      b0  += a * c; b1  += b * c;
    }
    const det = A00 * A11 - A01 * A01;
    if (Math.abs(det) < 1e-10) return null;
    return { px: (b0 * A11 - b1 * A01) / det, py: (b1 * A00 - b0 * A01) / det };
  }
};

// ── 色彩转换工具 ───────────────────────────────────────────────
const Color = {
  hexToRgb(hex) {
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16)
    };
  },
  rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      switch (mx) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h, s, l };
  },
  hslToRgb(h, s, l) {
    if (s === 0) {
      const v = Math.round(l * 255);
      return { r: v, g: v, b: v };
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const hue2rgb = t => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return {
      r: Math.round(hue2rgb(h + 1 / 3) * 255),
      g: Math.round(hue2rgb(h) * 255),
      b: Math.round(hue2rgb(h - 1 / 3) * 255)
    };
  },
  rgbaStr(rgb, a = 1) {
    return `rgba(${rgb.r},${rgb.g},${rgb.b},${(+a).toFixed(3)})`;
  },
  vpHalRgb(vp) {
    const base = Color.hexToRgb(vp.color);
    const hsl  = Color.rgbToHsl(base.r, base.g, base.b);
    hsl.h = ((hsl.h + vp.hal.hue / 360) % 1 + 1) % 1;
    return Color.hslToRgb(hsl.h, hsl.s, hsl.l);
  },
  /** 生成两端向灭点渐隐、中段清晰的线性渐变（供鱼眼圆弧复用） */
  dualEndFadeGradient(c, p0, p1, vp) {
    const rgb = Color.vpHalRgb(vp);
    const ba  = vp.hal.alpha;
    const ma  = ba * (1 - vp.hal.fadeStrength);
    const fs  = Math.min(vp.hal.fadeStart, 0.48);
    const g   = c.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
    g.addColorStop(0, Color.rgbaStr(rgb, ma));
    g.addColorStop(fs, Color.rgbaStr(rgb, ba));
    g.addColorStop(1 - fs, Color.rgbaStr(rgb, ba));
    g.addColorStop(1, Color.rgbaStr(rgb, ma));
    return g;
  }
};

// ── Canvas 绘图原语 ────────────────────────────────────────────
const Draw = {
  FONT_LABEL: 'bold 10px "LXGW 975 Gothic SC", sans-serif',

  withCtx(c, fn) {
    c.save();
    try { fn(c); } finally { c.restore(); }
  },

  line(c, x1, y1, x2, y2, { color = '#000', width = 1, dash = [], alpha = 1 } = {}) {
    Draw.withCtx(c, () => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.globalAlpha = alpha;
      c.setLineDash(dash);
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    });
  },

  /** 绘制穿过 p1 -> pm -> p2 的精确圆弧（自动处理共线退化） */
  arc3(c, p1, pm, p2, { stroke = '#000', width = 1, dash = [], alpha = 1 } = {}) {
    const geom = Geo.arcThrough3Pts(p1, pm, p2);
    if (!geom) return;
    Draw.withCtx(c, () => {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.globalAlpha = alpha;
      c.setLineDash(dash);
      c.beginPath();
      if (geom.type === 'line') {
        c.moveTo(p1.x, p1.y);
        c.lineTo(p2.x, p2.y);
      } else {
        c.arc(geom.cx, geom.cy, geom.r, geom.startAngle, geom.endAngle, geom.anticlockwise);
      }
      c.stroke();
    });
  },

  ring(c, x, y, r, { stroke = null, fill = null, width = 1.5, dash = [], alpha = 1 } = {}) {
    Draw.withCtx(c, () => {
      c.globalAlpha = alpha;
      c.setLineDash(dash);
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      if (fill)   { c.fillStyle = fill; c.fill(); }
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
    });
  },

  dot(c, x, y, r, fill, stroke = null, strokeWidth = 1.5) {
    Draw.ring(c, x, y, r, { fill, stroke, width: strokeWidth });
  },

  crosshair(c, x, y, arm, { color = '#000', width = 1, dash = [], drawY = true } = {}) {
    Draw.withCtx(c, () => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.setLineDash(dash);
      c.beginPath();
      c.moveTo(x - arm, y); c.lineTo(x + arm, y);
      if (drawY) { c.moveTo(x, y - arm); c.lineTo(x, y + arm); }
      c.stroke();
    });
  },

  badge(c, text, x, y, { bg = 'rgba(217,119,6,.14)', fg = 'rgba(180,100,0,.95)' } = {}) {
    Draw.withCtx(c, () => {
      c.font = Draw.FONT_LABEL;
      const w = Math.ceil(c.measureText(text).width) + 10;
      c.fillStyle = bg;
      c.fillRect(x, y - 14, w, 15);
      c.fillStyle = fg;
      c.fillText(text, x + 5, y - 3);
    });
  }
};

function activateBtnGroup(selector, activeEl) {
  $$(selector).forEach(el => el.classList.toggle('active', el === activeEl));
}

// Shared drawing helpers: one Card is one self-contained SVG.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const FONT = Object.fromEntries(
  [400, 700].map((w) => [w, readFileSync(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`))]),
);

export const CHAR = 0.6; // JetBrains Mono advance width, in em

// The plain attributes always describe the finished card. These only run when
// motion is welcome, and `both` hides an element until its turn comes.
const MOTION = {
  pop: '0%{transform:scale(0)}3%{transform:scale(1.18)}4.5%,88%{transform:scale(1)}91%,to{transform:scale(0)}',
  fade: '0%{opacity:0}3%,88%{opacity:1}91%,to{opacity:0}',
  drop: '0%{transform:translateY(-70px);opacity:0}4%,88%{transform:none;opacity:1}91%,to{transform:none;opacity:0}',
  flip: '0%{transform:scaleX(0)}4%,88%{transform:scaleX(1)}91%,to{transform:scaleX(0)}',
  draw: '0%{transform:scaleY(0);animation-timing-function:linear}20%,90%{transform:scaleY(1);opacity:1}93%{transform:scaleY(1);opacity:0}to{transform:scaleY(0);opacity:0}',
  noise: '0%{opacity:0}3%,14%{opacity:1}26%,88%{opacity:.16}91%,to{opacity:0}',
  sweep: '0%,30%{transform:translateX(0);opacity:1}44%,to{transform:translateX(var(--go));opacity:1}',
  grow: '0%{transform:scaleY(0)}5%{transform:scaleY(1.06)}6.5%,88%{transform:scaleY(1)}91%,to{transform:scaleY(0)}',
};

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const n = (v) => +v.toFixed(2);

/** Rounded squares as one compact path: a smaller square with a round-joined stroke. */
export function squares(points, size, radius = size * 0.18) {
  const inner = n(size - radius * 2);
  return {
    d: points.map(([x, y]) => `M${n(x + radius)} ${n(y + radius)}h${inner}v${inner}h-${inner}z`).join(''),
    stroke: n(radius * 2),
  };
}

export class Card {
  constructor(width, height, colors, label) {
    Object.assign(this, { width, height, colors, label });
    this.loop = 12; // seconds: build, hold, clear
    this.rules = []; // extra CSS that only applies when motion is welcome
    this.frames = []; // extra @keyframes
    this.body = [];
    this.defs = [];
    this.delays = new Set();
    this.motions = new Set();
    this.chars = { 400: new Set(), 700: new Set() };
  }

  add(markup) {
    this.body.push(markup);
    return this;
  }

  /** Attribute that starts `motion` after `delay` seconds in every loop. */
  anim(motion, delay = 0) {
    if (!motion) return '';
    const step = Math.round(delay * 20);
    this.motions.add(motion);
    this.delays.add(step);
    return ` class="${motion} d${step}"`;
  }

  text(x, y, value, { size = 20, weight = 400, fill = this.colors.text, anchor, motion, delay } = {}) {
    for (const c of String(value)) this.chars[weight].add(c);
    return this.add(
      `<text x="${n(x)}" y="${n(y)}" font-size="${size}"${weight === 700 ? ' font-weight="700"' : ''} fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ''}${this.anim(motion, delay)}>${esc(value)}</text>`,
    );
  }

  square(x, y, size, fill, { motion = 'pop', delay = 0, extra = '' } = {}) {
    return this.add(`<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(size * 0.18)}" fill="${fill}"${extra}${this.anim(motion, delay)}/>`);
  }

  /** Many squares of one colour that appear together. */
  patch(points, size, fill, motion, delay) {
    if (points.length === 0) return this;
    const { d, stroke } = squares(points, size);
    return this.add(`<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="${stroke}"${this.anim(motion, delay)}/>`);
  }

  heading(value, note) {
    this.square(32, 31, 16, this.colors.squares[4], { motion: null });
    this.text(60, 46, value, { size: 20, weight: 700 });
    if (note) this.text(this.width - 32, 46, note, { size: 17, fill: this.colors.muted, anchor: 'end' });
    return this;
  }

  async render() {
    const { width, height, colors } = this;
    const faces = [];
    for (const weight of [400, 700]) {
      if (this.chars[weight].size === 0) continue;
      const font = await subsetFont(FONT[weight], [...this.chars[weight]].sort().join(''), { targetFormat: 'woff2' });
      faces.push(`@font-face{font-family:J;font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')})}`);
    }
    const motions = [...this.motions].sort();
    const motionCss = motions.length || this.rules.length
      ? `@media (prefers-reduced-motion:no-preference){${motions.map((m) => `.${m}{animation:${m} ${this.loop}s infinite both}`).join('')}${[...this.delays].sort((a, b) => a - b).map((d) => `.d${d}{animation-delay:${n(d / 20)}s}`).join('')}${this.rules.join('')}}${motions.map((m) => `@keyframes ${m}{${MOTION[m]}}`).join('')}${this.frames.join('')}`
      : '';
    const css = `${faces.join('')}text{font-family:J,ui-monospace,monospace;font-variant-ligatures:none;white-space:pre}path{stroke-linejoin:round}.pop,.flip,.draw,.grow,.type{transform-box:fill-box;transform-origin:center}.draw{transform-origin:50% 0}.grow{transform-origin:50% 100%}.type{transform-origin:0 50%}${motionCss}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(this.label)}"><style>${css}</style>${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="16" fill="${colors.card}" stroke="${colors.border}" stroke-width="2"/>${this.body.join('')}</svg>\n`;
  }
}

/** Small repeatable random numbers, so an unchanged card is an unchanged file. */
export function random(seed) {
  let a = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mix(a, b, t) {
  const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [from, to] = [parse(a), parse(b)];
  return `#${from.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Moves a colour towards the text colour until it stands out from the card.
 * Light cards ask for less, or yellow turns to mud. Every use has a text label beside it.
 */
export function visible(color, { card, text }) {
  const contrast = (hex) => {
    const [a, b] = [luminance(hex), luminance(card)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  };
  const enough = luminance(card) > 0.5 ? 1.6 : 3;
  for (let t = 0; t < 1; t += 0.05) if (contrast(mix(color, text, t)) >= enough) return mix(color, text, t);
  return text;
}

export const cut = (value, length) => (value.length > length ? `${value.slice(0, length - 3).trimEnd()}...` : value);

export function wrap(value, columns) {
  const lines = [''];
  for (const word of value.split(' ')) {
    const last = lines.at(-1);
    if (last && last.length + 1 + word.length > columns) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}

const GLYPHS = {
  A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010',
  G: '0E11101711110F', H: '1111111F111111', I: '0E04040404040E', J: '0702020202120C', K: '11121418141211', L: '1010101010101F',
  M: '111B1515111111', N: '11111915131111', O: '0E11111111110E', P: '1E11111E101010', Q: '0E11111115120D', R: '1E11111E141211',
  S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '11111111110A04', W: '1111111515150A', X: '11110A040A1111',
  Y: '1111110A040404', Z: '1F01020408101F',
  0: '0E11131519110E', 1: '040C040404040E', 2: '0E11010204081F', 3: '1F02040201110E', 4: '02060A121F0202', 5: '1F101E0101110E',
  6: '0608101E11110E', 7: '1F010204080808', 8: '0E11110E11110E', 9: '0E11110F01020C',
};

/** [column, row] of each lit square when `name` is written in a 5x7 pixel font. */
export function pixelText(name) {
  const cells = [];
  [...name.toUpperCase()].forEach((letter, index) => {
    if (letter === ' ') return;
    const glyph = GLYPHS[letter];
    if (!glyph) throw new Error(`The pixel font has no "${letter}". Use A-Z and 0-9 for "name" in profile/config.json.`);
    for (let row = 0; row < 7; row++) {
      const bits = parseInt(glyph.slice(row * 2, row * 2 + 2), 16);
      for (let col = 0; col < 5; col++) if (bits & (16 >> col)) cells.push([index * 6 + col, row]);
    }
  });
  return cells;
}

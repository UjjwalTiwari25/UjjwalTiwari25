// What each card looks like. Every function draws one finished card onto `c`.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as icons from 'simple-icons';
import sharp from 'sharp';
import { achievements, config, data, facts, latest, percentages, punch, real, weekOf, weekday, weeks, WEEKDAYS } from './data.mjs';
import { CHAR, cut, mix, pixelText, random, visible, wrap } from './svg.mjs';

const r2 = (v) => +v.toFixed(2);
const number = (v) => v.toLocaleString('en-US');
const plural = (n, word) => `${number(n)} ${word}${n === 1 ? '' : 's'}`;
const format = (iso, options) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const monthName = (iso) => format(iso, { month: 'short' }).slice(0, 3);
const shortDate = (iso) => `${Number(iso.slice(8, 10))} ${monthName(iso)}`;
const monthYear = (iso) => `${monthName(iso)} ${iso.slice(0, 4)}`;
const range = (run) => (run.length === 0 ? 'none yet' : `${run.length === 1 ? '' : `${shortDate(run[0].date)} to `}${shortDate(run.at(-1).date)} ${run.at(-1).date.slice(0, 4)}`);
const sampleNote = real ? '' : 'Sample data';
const quartile = (value, most) => (value === 0 ? 0 : Math.min(4, Math.ceil((value / most) * 4)));

const LINE_ICONS = {
  linkedin: 'M3 3h18v18H3zM8 11v6M8 7v.1M12 17v-6M12 13.5c0-3.3 4.5-3.3 4.5 0V17',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4l-5.6 3 1.1-6.3L3 9.7l6.2-.9z',
  fork: 'M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM12 20.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6 8.500v1.500a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8.500M12 12v3.500',
  commit: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 12h6M16 12h6',
  other: 'M3 3h18v18H3zM8 9l3 3-3 3M13 15h3',
};

function icon(c, name, x, y, size, fill) {
  const found = icons[`si${name[0].toUpperCase()}${name.slice(1)}`];
  const place = `transform="translate(${r2(x)} ${r2(y)}) scale(${r2(size / 24)})"`;
  if (found) return c.add(`<path ${place} d="${found.path}" fill="${fill}"/>`);
  return c.add(`<path ${place} d="${LINE_ICONS[name] ?? LINE_ICONS.other}" fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round"/>`);
}

/** The photo as 40x40 brightness values from 0 to 1, or null where the background shows. */
async function readFace() {
  const { file, crop } = config.photo;
  const source = sharp(readFileSync(new URL(file, import.meta.url))).ensureAlpha();
  const { width, height } = await source.metadata();
  const side = Math.round(crop.size * Math.min(width, height));
  const px = await source
    .extract({ left: Math.round(crop.left * width), top: Math.round(crop.top * height), width: side, height: side })
    .resize(40, 40, { kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  const pixels = Array.from({ length: 1600 }, (_, i) => [...px.subarray(i * 4, i * 4 + 4)]);
  // A photo without transparency: treat colours close to the top corners as background.
  const cutOut = pixels.some(([, , , a]) => a < 128);
  const isBackground = ([r, g, b, a]) => (cutOut ? a < 128 : [pixels[0], pixels[39]].some((p) => Math.hypot(p[0] - r, p[1] - g, p[2] - b) < 42));
  const light = pixels.map((p) => (isBackground(p) ? null : (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255));
  const sorted = light.filter((v) => v !== null).sort((a, b) => a - b);
  const [low, high] = [sorted[Math.floor(sorted.length * 0.03)], sorted[Math.floor(sorted.length * 0.97)]];
  return light.map((v) => (v === null ? null : Math.min(1, Math.max(0, (v - low) / (high - low || 1)))));
}
let face;

export async function header(c, theme) {
  face ??= readFace();
  const { squares: ramp, muted, text, card, border } = c.colors;
  const next = random(config.username);
  c.defs.push(`<clipPath id="card"><rect x="2" y="2" width="${c.width - 4}" height="${c.height - 4}" rx="15"/></clipPath>`);

  // Contribution rain behind everything. It only exists while it moves.
  let rain = '';
  for (let i = 0; i < 24; i++) {
    const x = 440 + Math.floor(next() * 41) * 20;
    const seconds = r2(5 + next() * 6);
    const trail = [0, 1, 2, 3, 4].map((k) => `<rect x="${x}" y="${k * 20 - 110}" width="14" height="14" rx="3" fill="${ramp[k === 4 ? 4 : 3]}" opacity="${r2((k + 1) * 0.055)}"/>`).join('');
    rain += `<g class="rain" opacity="0" style="animation-duration:${seconds}s;animation-delay:-${r2(next() * seconds)}s">${trail}</g>`;
  }
  c.add(`<g clip-path="url(#card)">${rain}</g>`);
  c.rules.push('.rain{animation:rain linear infinite;opacity:1}');
  c.frames.push(`@keyframes rain{from{transform:none}to{transform:translateY(${c.height + 130}px)}}`);

  // The photo: 7 shades, with the darkest and brightest swapped between themes.
  const shades = Array.from({ length: 7 }, (_, i) => {
    const p = (i / 6) * (ramp.length - 1);
    const low = Math.min(Math.floor(p), ramp.length - 2);
    return mix(ramp[low], ramp[low + 1], p - low);
  });
  const empty = [];
  const groups = new Map();
  (await face).forEach((value, i) => {
    const [col, row] = [i % 40, Math.floor(i / 40)];
    const point = [36 + col * 9.6, 38 + row * 9.6];
    if (value === null) return empty.push(point);
    const shade = Math.round((theme === 'dark' ? value : 1 - value) * 6);
    const key = `${Math.min(27, Math.floor((col + row + next() * 6) / 3))}|${shade}`;
    groups.set(key, [...(groups.get(key) ?? []), point]);
  });
  c.patch(empty, 8.1, ramp[0]);
  for (const [key, points] of groups) {
    const [wave, shade] = key.split('|').map(Number);
    c.patch(points, 8.1, shades[shade], 'fade', wave * 0.08);
  }
  c.defs.push(`<clipPath id="face"><rect x="36" y="38" width="384" height="384"/></clipPath><linearGradient id="scan" x2="0" y2="1"><stop stop-color="${ramp[4]}" stop-opacity="0"/><stop offset="1" stop-color="${ramp[4]}" stop-opacity=".45"/></linearGradient>`);
  c.add(`<g clip-path="url(#face)"><rect class="scan" x="36" y="-52" width="384" height="90" fill="url(#scan)"/></g>`);
  c.rules.push('.scan{animation:scan 6s ease-in-out 3s infinite}');
  c.frames.push('@keyframes scan{0%{transform:none}55%,to{transform:translateY(480px)}}');

  // The name: a random contribution graph that turns into letters.
  const left = 456;
  const lit = pixelText(config.name);
  const cols = Math.max(...lit.map(([col]) => col)) + 5;
  const pitch = Math.min(20, 788 / cols);
  const size = pitch * 0.82;
  const top = 82;
  const rows = 11;
  const at = ([col, row]) => [left + col * pitch, top + row * pitch];
  const cells = lit.map(([col, row]) => [col + 2, row + 2]);
  const taken = new Set(cells.map(String));
  const all = Array.from({ length: cols * rows }, (_, i) => [i % cols, Math.floor(i / cols)]);
  c.text(left, 58, '$', { size: 20, weight: 700, fill: ramp[4] }).text(left + 24, 58, 'whoami', { size: 20, fill: muted });
  c.patch(all.map(at), size, ramp[0]);
  const noise = [[], [], [], []];
  for (const cell of all) {
    const level = Math.floor(next() * 7) - 2;
    if (level > 0 && !taken.has(String(cell))) noise[level - 1].push(cell);
  }
  noise.forEach((group, level) => {
    if (group.length) c.add(`<g opacity=".16"${c.anim('noise', level * 0.1)}>`).patch(group.map(at), size, ramp[level + 1]).add('</g>');
  });
  for (const cell of cells) c.square(...at(cell), size, next() < 0.3 ? ramp[3] : ramp[4], { delay: 1.2 + (cell[0] / cols) * 1.5 + cell[1] * 0.02 });
  c.defs.push(
    `<clipPath id="name"><path d="${cells.map(at).map(([x, y]) => `M${r2(x)} ${r2(y)}h${r2(size)}v${r2(size)}h-${r2(size)}z`).join('')}"/></clipPath>`,
    '<linearGradient id="shine"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>',
  );
  c.add(`<g clip-path="url(#name)"><rect x="${left - 220}" y="${top}" width="200" height="${rows * pitch}" fill="url(#shine)" opacity="0" style="--go:${Math.round(cols * pitch + 240)}px"${c.anim('sweep')}/></g>`);

  // Roles, typed one after another.
  const roles = config.roles;
  const letter = Math.min(27, 760 / (Math.max(...roles.map((r) => r.length)) * CHAR));
  const y = 348;
  const slot = 100 / roles.length;
  let cursor = '';
  c.text(left, y, '>', { size: letter, weight: 700, fill: ramp[4] });
  roles.forEach((role, i) => {
    const width = r2(role.length * letter * CHAR);
    const [start, typed, hold, gone] = [i * slot, (i + 0.34) * slot, (i + 0.86) * slot, (i + 0.97) * slot].map(r2);
    const steps = `animation-timing-function:steps(${role.length})`;
    c.defs.push(`<clipPath id="role${i}"><rect class="type role${i}" x="${left + 30}" y="${y - 32}" width="${width}" height="44"${i ? ' transform="scale(0 1)"' : ''}/></clipPath>`);
    c.add(`<g clip-path="url(#role${i})">`).text(left + 30, y, role, { size: letter, weight: 700 }).add('</g>');
    c.rules.push(`.role${i}{animation:role${i} ${roles.length * 4}s infinite both}`);
    c.frames.push(`@keyframes role${i}{0%{transform:scaleX(0)}${start}%{transform:scaleX(0);${steps}}${typed}%,${hold}%{transform:scaleX(1);${steps}}${gone}%,to{transform:scaleX(0)}}`);
    cursor += `${start}%{transform:none;${steps}}${typed}%,${hold}%{transform:translateX(${width}px);${steps}}${gone}%{transform:none}`;
  });
  c.add(`<rect class="cursor" x="${left + 34}" y="${y - 23}" width="13" height="29" rx="2" fill="${ramp[4]}" opacity="0"/>`);
  c.rules.push(`.cursor{opacity:1;animation:cursor ${roles.length * 4}s infinite both}`);
  c.frames.push(`@keyframes cursor{${cursor}to{transform:none}}`);

  // Pills with real facts.
  let x = left;
  for (const label of [config.location, `${plural(facts.yearsOnGitHub, 'year')} on GitHub`, plural(data.stats.commits, 'commit'), plural(data.stats.repos, 'repo')]) {
    const width = label.length * 18 * CHAR + 48;
    if (x + width > c.width - 30) break;
    c.add(`<rect x="${r2(x)}" y="382" width="${r2(width)}" height="40" rx="20" fill="${card}" stroke="${border}" stroke-width="2"/>`);
    c.square(x + 17, 396, 12, ramp[4], { motion: null }).text(x + 36, 408, label, { size: 18, fill: text });
    x += width + 12;
  }
}

export function about(c) {
  const { squares: ramp, muted, text } = c.colors;
  c.heading('git log --graph --oneline', config.username);
  const [top, step, size] = [104, 50, 21];
  c.add(`<rect x="46" y="${top}" width="4" height="${(config.about.length - 1) * step}" fill="${ramp[2]}"${c.anim('draw', 0.1)}/>`);
  config.about.forEach(({ message, date }, i) => {
    const y = top + i * step;
    const delay = 0.2 + i * 0.42;
    c.square(38, y - 10, 20, i === 0 ? ramp[4] : ramp[3], { delay });
    c.text(84, y + 7, createHash('sha1').update(message).digest('hex').slice(0, 7), { size, fill: muted, motion: 'fade', delay });
    let x = 84 + 9 * size * CHAR;
    if (i === 0) {
      const label = '(HEAD -> main)';
      c.text(x, y + 7, label, { size, weight: 700, fill: ramp[4], motion: 'fade', delay: delay + 0.1 });
      x += (label.length + 1) * size * CHAR;
    }
    c.text(x, y + 7, message, { size, fill: text, motion: 'fade', delay: delay + 0.1 });
    c.text(1248, y + 7, date, { size: 18, fill: muted, anchor: 'end', motion: 'fade', delay: delay + 0.2 });
  });
}

/** Every week since the account opened, as a 3D block. One row per year, height = contributions. */
export function skyline(c) {
  const { squares: ramp, muted, text } = c.colors;
  c.loop = 14;
  c.heading(`Every week since ${weeks[0]?.year ?? ''}`, sampleNote);
  const count = Math.max(1, weeks.length);
  const week = [18, 4.7];
  const year = [-150 / count, 92 / count];
  const origin = [226, 196];
  const most = Math.max(1, facts.bestWeek.count);
  const tall = 150;
  const point = (w, y, h = 0) => [origin[0] + w * week[0] + y * year[0], origin[1] + w * week[1] + y * year[1] - h];
  const path = (points) => `M${points.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L')}z`;
  const [w1, y1] = [0.86, 0.8]; // block size inside its tile, so neighbours stay apart

  const tile = (w, y, h = 0) => [point(w, y, h), point(w + w1, y, h), point(w + w1, y + y1, h), point(w, y + y1, h)];
  let floor = '';
  weeks.forEach(({ totals }, y) => {
    for (let w = 0; w < 53; w++) if (!totals[w]?.count) floor += path(tile(w, y));
  });
  c.add(`<path d="${floor}" fill="${ramp[0]}"/>`);
  weeks.forEach(({ year: name, totals }, y) => {
    const [x0, y0] = point(53, y + 0.6);
    c.text(x0 + 12, y0 + 4, name, { size: 17, fill: muted });
    for (const item of totals) {
      if (!item?.count) continue;
      const w = item.week;
      const height = Math.max(4, (item.count / most) * tall);
      const color = ramp[quartile(item.count, most)];
      const [, right, front, leftCorner] = tile(w, y);
      const [, rightTop, frontTop, leftTop] = tile(w, y, height);
      const delay = 0.2 + w * 0.045 + y * 0.12;
      c.add(
        `<g${c.anim('grow', delay)}><path d="${path([leftCorner, front, frontTop, leftTop])}" fill="${mix(color, '#000000', 0.22)}"/><path d="${path([front, right, rightTop, frontTop])}" fill="${mix(color, '#000000', 0.42)}"/><path d="${path(tile(w, y, height))}" fill="${color}"/></g>`,
      );
    }
  });
  ['Jan', 'Apr', 'Jul', 'Oct'].forEach((name, i) => {
    const [x, y] = point(i * 13, weeks.length);
    c.text(x, y + 24, name, { size: 17, fill: muted });
  });

  [
    [number(facts.total), 'contributions', 'all time'],
    [number(facts.bestWeek.count), 'best week', monthYear(facts.bestWeek.first)],
    [number(facts.bestDay.count), 'best day', `${shortDate(facts.bestDay.date)} ${facts.bestDay.date.slice(0, 4)}`],
  ].forEach(([value, label, when], i) => {
    const x = 760 + i * 176;
    c.text(x, 108, value, { size: 34, weight: 700, fill: text, motion: 'fade', delay: 0.4 + i * 0.4 });
    c.text(x, 134, label, { size: 17, fill: muted }).text(x, 156, when, { size: 15, fill: muted });
  });
}

export function stats(c) {
  const { squares: ramp, muted } = c.colors;
  c.heading('Stats', sampleNote);
  const values = [['Commits', data.stats.commits], ['PRs', data.stats.pullRequests], ['Issues', data.stats.issues], ['Stars', data.stats.stars], ['Repos', data.stats.repos]];
  const most = Math.max(1, ...values.map(([, v]) => v));
  values.forEach(([label, value], i) => {
    const x = 42 + i * 114;
    // A log scale, so small numbers still show beside big ones.
    const height = value === 0 ? 0 : Math.max(1, Math.round((Math.log10(value + 1) / Math.log10(most + 1)) * 10));
    const at = (level) => 354 - level * 24;
    const line = (level) => [0, 1, 2].map((k) => [x + 9 + k * 24, at(level)]);
    if (height === 0) c.patch(line(0), 20, ramp[0]);
    for (let level = 0; level < height; level++) c.patch(line(level), 20, ramp[level < height / 3 ? 2 : level < (height * 2) / 3 ? 3 : 4], 'drop', 0.1 + i * 0.25 + level * 0.1);
    c.text(x + 43, at(Math.max(height, 1)) + 10, number(value), { size: 23, weight: 700, anchor: 'middle', motion: 'fade', delay: 0.3 + i * 0.25 + height * 0.1 });
    c.text(x + 43, 402, label, { size: 18, fill: muted, anchor: 'middle' });
  });
}

const languageColor = (name, colors) => (data.languages[name]?.color ? visible(data.languages[name].color, colors) : colors.border);
export const languageShares = () => percentages(Object.fromEntries(Object.entries(data.languages).map(([name, l]) => [name, l.size])));

export function languages(c) {
  c.heading('Languages', sampleNote);
  const parts = languageShares();
  let index = 0;
  parts.forEach(({ name, percent }, i) => {
    const fill = languageColor(name, c.colors);
    const delay = 0.1 + index * 0.026;
    for (let k = 0; k < percent; k++, index++) c.square(32 + (index % 10) * 32, 82 + Math.floor(index / 10) * 32, 27, fill, { delay: 0.1 + index * 0.026 });
    const y = 100 + i * 52;
    c.square(384, y - 14, 18, fill, { delay });
    c.text(414, y, name, { size: Math.min(19, 126 / (name.length * CHAR)), motion: 'fade', delay });
    c.text(598, y, `${percent}%`, { size: 19, weight: 700, anchor: 'end', motion: 'fade', delay });
  });
  if (parts.length === 0) c.text(32, 100, 'No public code yet', { fill: c.colors.muted });
}

/** A snake eats the squares of the busiest year. */
export function snake(c) {
  const { squares: ramp, muted, text, accent } = c.colors;
  const busy = facts.busiest ?? { year: '', list: [], count: 0 };
  c.loop = 20;
  c.heading(`My busiest year: ${busy.year}`, sampleNote);
  const pitch = 16.6;
  const at = (col, row) => [32 + col * pitch, 112 + row * pitch];
  const food = new Map();
  const empty = [];
  let labelled = '';
  for (const d of busy.list) {
    const [col, row] = [weekOf(d.date), weekday(d.date)];
    empty.push(at(col, row));
    if (d.count > 0) food.set(`${col},${row}`, { col, row, level: d.level });
    if (monthName(d.date) !== labelled && Number(d.date.slice(8)) <= 7) {
      labelled = monthName(d.date);
      if (col < 51) c.text(at(col, 0)[0], 98, labelled, { size: 16, fill: muted });
    }
  }
  c.patch(empty, 13.6, ramp[0]);

  // Walk to the nearest square that still has food, one step at a time.
  const steps = [[-7, 3]];
  const left = new Map(food);
  const eaten = [];
  const walk = (col, row) => {
    const move = (axis, goal) => {
      while (steps.at(-1)[axis] !== goal) {
        const step = [...steps.at(-1)];
        step[axis] += Math.sign(goal - step[axis]);
        steps.push(step);
        const key = String(step);
        if (left.has(key)) {
          eaten.push({ ...left.get(key), step: steps.length - 1 });
          left.delete(key);
        }
      }
    };
    move(0, col);
    move(1, row);
  };
  while (left.size) {
    const [col, row] = steps.at(-1);
    // Slightly prefer food on the left, so the snake crosses the year once.
    const goal = [...left.values()].reduce((best, f) => {
      const cost = Math.abs(f.col - col) + Math.abs(f.row - row) + f.col * 0.6;
      return !best || cost < best.cost ? { ...f, cost } : best;
    }, null);
    walk(goal.col, goal.row);
  }
  walk(61, 3);

  const end = 94; // percent of the loop spent moving
  const percent = (step) => r2((step / (steps.length - 1)) * end);
  for (const { col, row, level, step } of eaten) {
    c.square(...at(col, row), 13.6, ramp[level], { motion: null, extra: ` class="f${step}"` });
    const p = percent(step);
    c.rules.push(`.f${step}{animation:f${step} ${c.loop}s infinite}`);
    c.frames.push(`@keyframes f${step}{0%,${p}%{opacity:1}${r2(p + 0.1)}%,97%{opacity:0}99%,to{opacity:1}}`);
  }

  // Only the corners matter: between them the snake moves in a straight line.
  const corners = steps.filter((s, i) => i === 0 || i === steps.length - 1 || steps[i - 1][0] + steps[i + 1][0] !== 2 * s[0] || steps[i - 1][1] + steps[i + 1][1] !== 2 * s[1]);
  const index = new Map(steps.map((s, i) => [s, i]));
  c.frames.push(
    `@keyframes slide{${corners.map((s) => `${percent(index.get(s))}%{transform:translate(${r2(s[0] * pitch)}px,${r2(s[1] * pitch)}px)}`).join('')}to{transform:translate(${r2(61 * pitch)}px,${r2(3 * pitch)}px)}}`,
  );
  c.rules.push(`.snake{opacity:1;animation:slide ${c.loop}s linear infinite both}`);
  c.defs.push(`<clipPath id="field"><rect x="26" y="104" width="${r2(53 * pitch + 10)}" height="${r2(7 * pitch + 14)}"/></clipPath>`);
  const pace = (c.loop * end) / 100 / (steps.length - 1);
  let body = '';
  for (let i = 5; i >= 0; i--) {
    const size = 15.6 - i * 1.3;
    const [x, y] = at(0, 0).map((v) => r2(v + 6.8 - size / 2));
    const eyes = i === 0 ? `<circle cx="${r2(x + 5)}" cy="${r2(y + 5)}" r="1.900" fill="${c.colors.card}"/><circle cx="${r2(x + 11)}" cy="${r2(y + 5)}" r="1.900" fill="${c.colors.card}"/>` : '';
    body += `<g class="snake" opacity="0" style="animation-delay:${r2(i * pace)}s"><rect x="${x}" y="${y}" width="${r2(size)}" height="${r2(size)}" rx="4" fill="${accent}"/>${eyes}</g>`;
  }
  c.add(`<g clip-path="url(#field)">${body}</g>`);

  // Progress: how much of the year has been eaten.
  c.add(`<rect x="32" y="252" width="${r2(53 * pitch - 3)}" height="8" rx="4" fill="${ramp[0]}"/>`);
  if (eaten.length) {
    c.add(`<rect class="type bar" x="32" y="252" width="${r2(53 * pitch - 3)}" height="8" rx="4" fill="${accent}" opacity="0"/>`);
    c.rules.push(`.bar{opacity:1;animation:bar ${c.loop}s linear infinite}`);
    c.frames.push(`@keyframes bar{0%{transform:scaleX(0)}${eaten.map((e, i) => `${percent(e.step)}%{transform:scaleX(${r2((i + 1) / eaten.length)})}`).filter((_, i) => i % Math.ceil(eaten.length / 40) === 0).join('')}${end}%,97%{transform:scaleX(1)}98%,to{transform:scaleX(0)}}`);
  }

  [
    [number(busy.count), `contributions in ${busy.year}`],
    [plural(facts.longest.length, 'day'), `longest streak, ${range(facts.longest)}`],
    [plural(facts.current.length, 'day'), `current streak, ${range(facts.current)}`],
  ].forEach(([value, label], i) => {
    const y = 94 + i * 66;
    c.add(`<rect x="946" y="${y - 20}" width="4" height="50" rx="2" fill="${ramp[3]}"/>`);
    c.text(966, y, value, { size: 25, weight: 700, fill: text }).text(966, y + 25, label, { size: Math.min(15, 282 / (label.length * CHAR)), fill: muted });
  });
}

const hourName = (h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const hourTotals = Array.from({ length: 24 }, (_, h) => punch.reduce((sum, day) => sum + day[h], 0));
export const peakHour = hourTotals.indexOf(Math.max(...hourTotals));

/** When commits happen: bars by hour on top, hour by weekday below, on one shared axis. */
export function hours(c) {
  const { squares: ramp, muted } = c.colors;
  c.heading('When I code', sampleNote || `${number(data.commits.length)} commits, India time`);
  const [x0, pitch, size] = [74, 21.9, 18];
  const most = Math.max(1, ...hourTotals);
  hourTotals.forEach((total, h) => {
    const height = r2((total / most) * 96);
    const x = r2(x0 + h * pitch);
    if (total) c.add(`<rect x="${x}" y="${r2(176 - height)}" width="${size}" height="${height}" rx="3" fill="${h === peakHour ? ramp[4] : ramp[2]}"${c.anim('grow', 0.1 + h * 0.05)}/>`);
  });
  const peakX = Math.max(x0 + 70, Math.min(598 - 70, x0 + peakHour * pitch + size / 2));
  c.text(peakX, 72, `${hourName(peakHour)}: ${plural(hourTotals[peakHour], 'commit')}`, { size: 16, weight: 700, anchor: 'middle' });
  const cellMost = Math.max(1, ...punch.flat());
  punch.forEach((day, d) => {
    const y = 188 + d * pitch;
    c.text(32, y + 14, WEEKDAYS[d], { size: 16, fill: muted });
    for (let level = 0; level <= 4; level++) {
      day.forEach((n, h) => {
        if (quartile(n, cellMost) === level) c.square(x0 + h * pitch, y, size, ramp[level], level ? { delay: 0.4 + (h + d) * 0.05 } : { motion: null });
      });
    }
  });
  for (const h of [0, 6, 12, 18]) c.text(x0 + h * pitch, 360, hourName(h), { size: 15, fill: muted });
}

export function commits(c) {
  const { squares: ramp, muted, text } = c.colors;
  c.heading('Latest commits', sampleNote || 'one per repo');
  const list = latest.slice(0, 5);
  if (list.length > 1) c.add(`<rect x="39" y="92" width="3" height="${(list.length - 1) * 60}" fill="${ramp[2]}"${c.anim('draw', 0.1)}/>`);
  list.forEach(({ repo, message, date, oid }, i) => {
    const y = 92 + i * 60;
    const delay = 0.2 + i * 0.3;
    c.square(32, y - 9, 17, i === 0 ? ramp[4] : ramp[3], { delay });
    c.text(66, y + 3, cut(repo, 30), { size: 19, weight: 700, fill: text, motion: 'fade', delay });
    c.text(598, y + 3, monthYear(date), { size: 16, fill: muted, anchor: 'end', motion: 'fade', delay });
    c.text(66, y + 27, `${oid} ${cut(message, 46)}`, { size: 16, fill: muted, motion: 'fade', delay: delay + 0.1 });
  });
  if (list.length === 0) c.text(32, 100, 'No public commits yet', { fill: muted });
}

export function badges(c) {
  const { squares: ramp, muted, border, card } = c.colors;
  c.heading('Achievements', sampleNote || `${achievements.reduce((n, a) => n + a.level, 0)} levels earned`);
  achievements.forEach(({ name, unit, value, icon: bitmap, level, goal }, i) => {
    const x = 32 + (i % 4) * 307;
    const y = 76 + Math.floor(i / 4) * 136;
    const delay = 0.1 + i * 0.2;
    c.add(`<rect x="${x}" y="${y}" width="295" height="122" rx="12" fill="${card}" stroke="${border}" stroke-width="2"/>`);
    const lit = [];
    bitmap.forEach((bits, row) => {
      for (let col = 0; col < 8; col++) if (bits & (128 >> col)) lit.push([x + 18 + col * 8, y + 18 + row * 8]);
    });
    c.add(`<g${c.anim('flip', delay)}>`).patch(lit, 7, level ? ramp[Math.min(4, level + 1)] : ramp[0]).add('</g>');
    c.text(x + 98, y + 34, name, { size: 19, weight: 700 }).text(x + 277, y + 34, level ? `L${level}` : '-', { size: 17, weight: 700, fill: muted, anchor: 'end' });
    c.text(x + 98, y + 60, `${number(value)} ${unit}`, { size: 16, fill: muted });
    // Ten squares show the way to the next level.
    const done = goal ? Math.min(9, Math.floor((value / goal) * 10)) : 10;
    for (let k = 0; k < 10; k++) c.square(x + 98 + k * 18, y + 74, 14, k < done ? ramp[3] : ramp[0], k < done ? { delay: delay + 0.2 + k * 0.05 } : { motion: null });
    c.text(x + 98, y + 109, goal ? `next level at ${number(goal)}` : 'top level', { size: 14, fill: muted });
  });
}

export function stack(c) {
  c.heading('Stack');
  config.stack.forEach(({ name, icon: logo }, i) => {
    const x = 32 + (i % 8) * 154;
    const y = 76 + Math.floor(i / 8) * 154;
    c.add(`<g${c.anim('flip', 0.1 + i * 0.13)}><rect x="${x}" y="${y}" width="138" height="138" rx="14" fill="${c.colors.squares[0]}"/>`);
    icon(c, logo, x + 45, y + 28, 48, c.colors.text);
    c.text(x + 69, y + 112, name, { size: Math.min(18, 126 / (name.length * CHAR)), anchor: 'middle' }).add('</g>');
  });
}

export function projects(c) {
  const { squares: ramp, muted } = c.colors;
  c.heading('Projects').text(188, 46, 'live numbers, updated daily', { size: 18, fill: muted });
  for (let i = 0; i < 24; i++) c.square(1248 - (24 - i) * 22 + 4, 31, 17, ramp[1 + ((i * 7) % 4)], { delay: i * 0.06 });
}

export const project = (item, index) => (c) => {
  const { squares: ramp, muted, text } = c.colors;
  const live = data.repos.find((r) => r.name === item.url.split('/').at(-1));
  const start = index * 0.15;
  for (let i = 0; i < 10; i++) c.square(598 - (5 - (i % 5)) * 18 + 4, 30 + Math.floor(i / 5) * 18, 14, ramp[1 + ((i * 5 + index) % 4)], { delay: start + i * 0.07 });
  c.text(32, 54, item.name, { size: 27, weight: 700 });
  wrap(item.description, 47).slice(0, 3).forEach((row, i) => c.text(32, 98 + i * 28, row, { size: 19, fill: muted, motion: 'fade', delay: start + 0.3 + i * 0.15 }));

  let x = 32;
  if (live) {
    for (const [name, value] of [['star', live.stars], ['fork', live.forks], ['commit', live.commits]]) {
      const label = name === 'commit' ? plural(value, 'commit') : number(value);
      icon(c, name, x, 188, 20, muted);
      c.text(x + 28, 204, label, { size: 17 });
      x += 28 + label.length * 17 * CHAR + 24;
    }
  }
  x = 598;
  for (const tag of [...item.tags].reverse()) {
    const width = tag.length * 15 * CHAR + 20;
    x -= width;
    c.add(`<rect x="${r2(x)}" y="184" width="${r2(width)}" height="28" rx="14" fill="${ramp[0]}"/>`);
    c.text(x + width / 2, 203, tag, { size: 15, fill: text, anchor: 'middle' });
    x -= 6;
  }

  // GitHub's language bar.
  const parts = percentages(live?.languages ?? { [item.language]: 1 }, 3);
  x = 32;
  parts.forEach(({ name, percent }, i) => {
    const width = (percent / 100) * 566;
    c.add(`<rect x="${r2(x)}" y="232" width="${r2(Math.max(2, width - (i < parts.length - 1 ? 3 : 0)))}" height="10" rx="3" fill="${name === 'Other' ? muted : languageColor(name, c.colors)}"${c.anim('flip', start + 0.6 + i * 0.2)}/>`);
    x += width;
  });
  x = 32;
  for (const { name, percent } of parts) {
    c.square(x, 258, 13, name === 'Other' ? muted : languageColor(name, c.colors), { motion: null });
    const label = `${name} ${percent}%`;
    c.text(x + 20, 270, label, { size: 15, fill: muted });
    x += 20 + label.length * 15 * CHAR + 20;
  }
};

export const board = (game) => (c) => {
  const { squares: ramp, muted, text, accent, border } = c.colors;
  c.heading('Play Connect Four with my bot', `game ${game.number}`);
  const pitch = 54;
  const [x0, y0] = [40, 110];
  c.add(`<rect x="${x0 - 8}" y="${y0 - 8}" width="${7 * pitch + 10}" height="${6 * pitch + 10}" rx="12" fill="none" stroke="${border}" stroke-width="2"/>`);
  for (let col = 0; col < 7; col++) c.text(x0 + col * pitch + 23, 92, String(col + 1), { size: 18, weight: 700, fill: muted, anchor: 'middle' });
  [...game.board].forEach((piece, cell) => {
    const [col, row] = [cell % 7, Math.floor(cell / 7)];
    const [x, y] = [x0 + col * pitch, y0 + row * pitch];
    c.square(x, y, 46, ramp[0], { motion: null });
    if (piece === '.') return;
    const fill = piece === 'Y' ? ramp[4] : accent;
    const won = game.line.includes(cell) ? ` stroke="${text}" stroke-width="4"` : '';
    const order = game.drops.indexOf(cell);
    // The latest turn falls in again and again. Older pieces stay put.
    if (order < 0) c.square(x, y, 46, fill, { motion: null, extra: won });
    else {
      c.square(x, y, 46, fill, { motion: null, extra: `${won} class="fall${order}"` });
      c.rules.push(`.fall${order}{animation:fall${order} 6s ease-in infinite}`);
      c.frames.push(`@keyframes fall${order}{0%,${order * 14}%{transform:translateY(-${(row + 1) * pitch}px);opacity:0}${order * 14 + 1}%{transform:translateY(-${(row + 1) * pitch}px);opacity:1}${order * 14 + 9}%,96%{transform:none;opacity:1}to{transform:none;opacity:0}}`);
    }
  });

  const x = 470;
  const headline = { you: `${game.recent[0]?.user} beat the bot!`, bot: 'The bot won this one.', draw: 'A draw!' }[game.over] ?? 'Your move.';
  c.text(x, 130, headline, { size: Math.min(34, 770 / (headline.length * CHAR)), weight: 700 });
  c.text(x, 164, game.over ? 'Drop anywhere to start a new game.' : 'Pick a column below, then press Create on GitHub.', { size: 19, fill: muted });
  c.square(x, 192, 20, ramp[4], { motion: null }).text(x + 30, 209, 'you, the visitors', { size: 18 });
  c.square(x + 270, 192, 20, accent, { motion: null }).text(x + 300, 209, 'my bot', { size: 18 });
  [['Visitors', game.record.you, ramp[4]], ['Bot', game.record.bot, accent], ['Draws', game.record.draw, border]].forEach(([label, value, fill], i) => {
    c.add(`<rect x="${x + i * 160}" y="240" width="4" height="52" rx="2" fill="${fill}"/>`);
    c.text(x + 16 + i * 160, 266, number(value), { size: 28, weight: 700 }).text(x + 16 + i * 160, 290, label, { size: 16, fill: muted });
  });
  c.text(x, 338, 'Latest turns', { size: 17, weight: 700 });
  if (game.recent.length === 0) c.text(x, 366, 'Nobody has played yet. Be the first!', { size: 17, fill: muted });
  game.recent.slice(0, 3).forEach(({ user, column, reply, result }, i) => {
    const news = result === 'you' ? 'and won' : reply ? `bot answered ${reply}${result === 'bot' ? ' and won' : ''}` : 'and drew';
    c.text(x, 366 + i * 27, `${cut(user, 24)} dropped in ${column}, ${news}`, { size: 17, fill: muted });
  });
};

export const drop = (column) => (c) => {
  const { squares: ramp } = c.colors;
  c.text(85, 40, String(column), { size: 28, weight: 700, anchor: 'middle' });
  c.add(`<path class="nudge" d="M69 54h32l-16 18z" fill="${ramp[4]}" stroke="${ramp[4]}" stroke-width="4"/>`);
  c.rules.push(`.nudge{animation:nudge 1.4s ease-in-out ${r2(column * 0.1)}s infinite}`);
  c.frames.push('@keyframes nudge{0%,60%,to{transform:none}30%{transform:translateY(6px)}}');
};

export const link = (item, index) => (c) => {
  const left = (300 - (52 + item.name.length * 24 * CHAR)) / 2;
  c.add(`<g${c.anim('pop', index * 0.2)}>`);
  icon(c, item.icon, left, 27, 38, c.colors.squares[4]);
  c.add('</g>').text(left + 52, 54, item.name, { size: 24, weight: 700 });
};

export function footer(c) {
  const { squares: ramp, muted } = c.colors;
  c.text(32, 48, '$', { size: 21, weight: 700, fill: ramp[4] }).text(58, 48, 'git push origin main', { size: 21, weight: 700, motion: 'fade' });
  for (let i = 0; i < 55; i++) c.square(32 + i * 22.2, 70, 18, ramp[Math.min(4, 1 + Math.floor((i / 55) * 4))], { delay: 0.4 + i * 0.04 });
  c.text(32, 126, 'Everything up-to-date', { size: 21, fill: muted, motion: 'fade', delay: 2.8 });
}

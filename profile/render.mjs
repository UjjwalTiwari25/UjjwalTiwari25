// Draws every card in light and dark into profile/cards/ and writes README.md.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as icons from 'simple-icons';
import sharp from 'sharp';
import { CHAR, Card, esc, mix, pixelText, random, wrap } from './svg.mjs';

const here = (path) => new URL(path, import.meta.url);
const config = JSON.parse(readFileSync(here('config.json'), 'utf8'));
const real = existsSync(here('data/github.json'));
const data = real ? JSON.parse(readFileSync(here('data/github.json'), 'utf8')) : sampleData();
const sampleNote = real ? undefined : 'Sample data';

const number = (v) => v.toLocaleString('en-US');
const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const range = (run) => (run.length === 0 ? 'none yet' : run.length === 1 ? day(run[0].date) : `${day(run[0].date)} to ${day(run.at(-1).date)}`);

function sampleData() {
  const next = random('sample');
  const today = new Date();
  const count = 52 * 7 + today.getUTCDay() + 1;
  const days = Array.from({ length: count }, (_, i) => {
    const date = new Date(today.getTime() - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    const level = next() < 0.45 ? 0 : 1 + Math.floor(next() ** 1.6 * 4);
    return { date, level, count: level * 2 };
  });
  return {
    stats: { commits: 480, pullRequests: 36, issues: 12, stars: 24, repos: 18 },
    languages: { TypeScript: 46, JavaScript: 27, Java: 14, CSS: 8, HTML: 5 },
    total: days.reduce((sum, d) => sum + d.count, 0),
    days,
  };
}

function streaks(days) {
  let longest = [];
  let run = [];
  for (const d of days) {
    run = d.count > 0 ? [...run, d] : [];
    if (run.length > longest.length) longest = run;
  }
  // Today still counts as open, so an empty today does not end the streak.
  const settled = days.at(-1)?.count === 0 ? days.slice(0, -1) : days;
  const current = settled.slice(settled.findLastIndex((d) => d.count === 0) + 1);
  return { longest, current };
}

/** Whole percentages that always add up to 100, largest first. */
function percentages(sizes, limit = 6) {
  const sorted = Object.entries(sizes).filter(([, size]) => size > 0).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((sum, [, size]) => sum + size, 0);
  if (total === 0) return [];
  const top = sorted.slice(0, sorted.length > limit ? limit - 1 : limit);
  const rest = total - top.reduce((sum, [, size]) => sum + size, 0);
  if (rest > 0) top.push(['Other', rest]);
  const parts = top.map(([name, size]) => ({ name, exact: (size / total) * 100 })).map((p) => ({ ...p, percent: Math.floor(p.exact) }));
  const missing = 100 - parts.reduce((sum, p) => sum + p.percent, 0);
  [...parts].sort((a, b) => b.exact - b.percent - (a.exact - a.percent)).slice(0, missing).forEach((p) => p.percent++);
  return parts.filter((p) => p.percent > 0);
}

/** The photo as 40x40 brightness values from 0 to 1, or null where the background shows. */
async function readFace() {
  const { file, crop } = config.photo;
  const source = sharp(readFileSync(here(file))).ensureAlpha();
  const { width, height } = await source.metadata();
  const side = Math.round(crop.size * Math.min(width, height));
  const { data: px } = await source
    .extract({ left: Math.round(crop.left * width), top: Math.round(crop.top * height), width: side, height: side })
    .resize(40, 40, { kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (i) => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]];
  // A photo without transparency: treat colours close to the top corners as background.
  const cutOut = Array.from({ length: 1600 }, (_, i) => at(i)[3]).some((a) => a < 128);
  const corners = [at(0), at(39)];
  const isBackground = ([r, g, b, a]) =>
    cutOut ? a < 128 : corners.some((c) => Math.hypot(c[0] - r, c[1] - g, c[2] - b) < 42);
  const light = Array.from({ length: 1600 }, (_, i) => {
    const p = at(i);
    return isBackground(p) ? null : (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255;
  });
  const sorted = light.filter((v) => v !== null).sort((a, b) => a - b);
  const [low, high] = [sorted[Math.floor(sorted.length * 0.03)], sorted[Math.floor(sorted.length * 0.97)]];
  return light.map((v) => (v === null ? null : Math.min(1, Math.max(0, (v - low) / (high - low || 1)))));
}

function icon(card, name, x, y, size, fill) {
  const found = icons[`si${name[0].toUpperCase()}${name.slice(1)}`];
  const scale = size / 24;
  if (found) return card.add(`<path transform="translate(${x} ${y}) scale(${scale})" d="${found.path}" fill="${fill}"/>`);
  // simple-icons has no logo for this one, so draw a simple line icon.
  const line = name === 'linkedin' ? 'M3 3h18v18H3zM8 11v6M8 7v.1M12 17v-6M12 13.5c0-3.3 4.5-3.3 4.5 0V17' : 'M3 3h18v18H3zM8 9l3 3-3 3M13 15h3';
  return card.add(`<path transform="translate(${x} ${y}) scale(${scale})" d="${line}" fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round"/>`);
}

const cards = {
  header(c, theme, { face }) {
    const { squares: ramp, muted } = c.colors;
    const next = random(config.username);

    // The photo: 7 shades, with the darkest and brightest swapped between themes.
    const position = (s) => s * (ramp.length - 1);
    const shades = Array.from({ length: 7 }, (_, i) => {
      const p = position(i / 6);
      const low = Math.min(Math.floor(p), ramp.length - 2);
      return mix(ramp[low], ramp[low + 1], p - low);
    });
    const empty = [];
    const groups = new Map();
    face.forEach((value, i) => {
      const [col, row] = [i % 40, Math.floor(i / 40)];
      const point = [30 + col * 9, 30 + row * 9];
      if (value === null) return empty.push(point);
      const shade = Math.round((theme === 'dark' ? value : 1 - value) * 6);
      const wave = Math.min(27, Math.floor((col + row + next() * 6) / 3));
      const key = `${wave}|${shade}`;
      groups.set(key, [...(groups.get(key) ?? []), point]);
    });
    c.patch(empty, 7.6, ramp[0]);
    for (const [key, points] of groups) {
      const [wave, shade] = key.split('|').map(Number);
      c.patch(points, 7.6, shades[shade], 'fade', wave * 0.08);
    }

    // The name: a random contribution graph that turns into letters.
    const lit = pixelText(config.name);
    const cols = Math.max(...lit.map(([col]) => col)) + 5;
    const rows = 11;
    const pitch = Math.min(20, 804 / cols);
    const size = pitch * 0.82;
    const left = 440;
    const top = 150 - (rows * pitch) / 2 + 10;
    const place = ([col, row]) => [left + col * pitch, top + row * pitch];
    const nameCells = lit.map(([col, row]) => [col + 2, row + 2]);
    const isName = new Set(nameCells.map(String));
    const all = Array.from({ length: cols * rows }, (_, i) => [i % cols, Math.floor(i / cols)]);
    c.patch(all.map(place), size, ramp[0]);
    const noise = [[], [], [], []];
    for (const cell of all) {
      const level = Math.floor(next() * 7) - 2;
      if (level > 0 && !isName.has(String(cell))) noise[level - 1].push(cell);
    }
    noise.forEach((cells, level) => {
      if (cells.length) c.add(`<g opacity=".16"${c.anim('noise', level * 0.1)}>`).patch(cells.map(place), size, ramp[level + 1]).add('</g>');
    });
    for (const cell of nameCells) {
      const [x, y] = place(cell);
      c.square(x, y, size, ramp[3], { delay: 1.2 + (cell[0] / cols) * 1.5 + cell[1] * 0.02 });
    }
    const outline = nameCells.map(place).map(([x, y]) => `M${+x.toFixed(2)} ${+y.toFixed(2)}h${+size.toFixed(2)}v${+size.toFixed(2)}h-${+size.toFixed(2)}z`).join('');
    c.defs.push(
      `<clipPath id="n"><path d="${outline}"/></clipPath>`,
      `<linearGradient id="s"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
    );
    c.add(`<g clip-path="url(#n)"><rect x="${left - 220}" y="${top}" width="200" height="${rows * pitch}" fill="url(#s)" opacity="0" style="--go:${Math.round(cols * pitch + 240)}px"${c.anim('sweep')}/></g>`);

    const size2 = Math.min(27, 804 / (config.role.length * CHAR));
    c.text(left, 330, config.role, { size: size2, weight: 700, motion: 'fade', delay: 2.6 });
    c.square(left, 356, 14, ramp[3], { delay: 2.9 });
    c.text(left + 26, 370, config.location, { size: 21, fill: muted, motion: 'fade', delay: 2.9 });
  },

  about(c) {
    const { squares: ramp, muted, text } = c.colors;
    c.heading('git log --graph --oneline', config.username);
    const top = 104;
    const step = 50;
    const size = 21;
    const rows = config.about;
    c.add(`<rect x="46" y="${top}" width="4" height="${(rows.length - 1) * step}" fill="${ramp[2]}"${c.anim('draw', 0.1)}/>`);
    rows.forEach(({ message, date }, i) => {
      const y = top + i * step;
      const delay = 0.2 + i * 0.42;
      const hash = createHash('sha1').update(message).digest('hex').slice(0, 7);
      c.square(38, y - 10, 20, i === 0 ? ramp[4] : ramp[3], { delay });
      c.text(84, y + 7, hash, { size, fill: muted, motion: 'fade', delay });
      let x = 84 + 9 * size * CHAR;
      if (i === 0) {
        const label = '(HEAD -> main)';
        c.text(x, y + 7, label, { size, weight: 700, fill: ramp[c.colors === config.colors.dark ? 4 : 3], motion: 'fade', delay: delay + 0.1 });
        x += (label.length + 1) * size * CHAR;
      }
      c.text(x, y + 7, message, { size, fill: text, motion: 'fade', delay: delay + 0.1 });
      c.text(1248, y + 7, date, { size: 18, fill: muted, anchor: 'end', motion: 'fade', delay: delay + 0.2 });
    });
  },

  stack(c) {
    c.heading('Stack');
    config.stack.forEach(({ name, icon: logo }, i) => {
      const x = 32 + (i % 8) * 154;
      const y = 76 + Math.floor(i / 8) * 154;
      c.add(`<g${c.anim('flip', 0.1 + i * 0.13)}><rect x="${x}" y="${y}" width="138" height="138" rx="14" fill="${c.colors.squares[0]}"/>`);
      icon(c, logo, x + 45, y + 28, 48, c.colors.text);
      c.text(x + 69, y + 112, name, { size: Math.min(18, 126 / (name.length * CHAR)), anchor: 'middle' });
      c.add('</g>');
    });
  },

  stats(c) {
    const { squares: ramp, muted } = c.colors;
    c.heading('Stats', sampleNote);
    const values = Object.entries({ Commits: 'commits', PRs: 'pullRequests', Issues: 'issues', Stars: 'stars', Repos: 'repos' }).map(([label, key]) => [label, data.stats[key]]);
    const most = Math.max(1, ...values.map(([, v]) => v));
    values.forEach(([label, value], i) => {
      const x = 42 + i * 114;
      const height = value === 0 ? 0 : Math.max(1, Math.round((Math.log10(value + 1) / Math.log10(most + 1)) * 10));
      const at = (level) => 354 - level * 24;
      const line = (level) => [0, 1, 2].map((k) => [x + 9 + k * 24, at(level)]);
      if (height === 0) c.patch(line(0), 20, ramp[0]);
      for (let level = 0; level < height; level++) {
        const fill = ramp[level < height / 3 ? 2 : level < (height * 2) / 3 ? 3 : 4];
        c.patch(line(level), 20, fill, 'drop', 0.1 + i * 0.25 + level * 0.1);
      }
      c.text(x + 43, at(Math.max(height, 1)) + 10, number(value), { size: 23, weight: 700, anchor: 'middle', motion: 'fade', delay: 0.3 + i * 0.25 + height * 0.1 });
      c.text(x + 43, 402, label, { size: 18, fill: muted, anchor: 'middle' });
    });
  },

  languages(c) {
    const { squares: ramp, muted, border } = c.colors;
    c.heading('Languages', sampleNote);
    const parts = percentages(data.languages);
    const fills = [ramp[3], ramp[4], ramp[2], ramp[1], muted, border];
    let index = 0;
    parts.forEach(({ name, percent }, i) => {
      const start = index;
      for (let k = 0; k < percent; k++, index++) c.square(32 + (index % 10) * 32, 82 + Math.floor(index / 10) * 32, 27, fills[i], { delay: 0.1 + index * 0.026 });
      const y = 100 + i * 52;
      const delay = 0.1 + start * 0.026;
      c.square(384, y - 14, 18, fills[i], { delay });
      c.text(414, y, name, { size: Math.min(19, 126 / (name.length * CHAR)), motion: 'fade', delay });
      c.text(598, y, `${percent}%`, { size: 19, weight: 700, anchor: 'end', motion: 'fade', delay });
    });
    if (parts.length === 0) c.text(32, 100, 'No public code yet', { fill: muted });
  },

  streak(c, theme) {
    const { squares: ramp, muted, text } = c.colors;
    c.heading('The last year', sampleNote);
    const { longest, current } = streaks(data.days);
    const inLongest = new Map(longest.map((d, i) => [d.date, i]));
    const offset = new Date(`${data.days[0].date}T00:00:00Z`).getUTCDay();
    const pitch = 16.6;
    const columns = new Map();
    let month = '';
    let lastLabel = -5;
    data.days.forEach((d, i) => {
      const col = Math.floor((i + offset) / 7);
      const point = [32 + col * pitch, 116 + ((i + offset) % 7) * pitch];
      const key = `${col}|${d.level}`;
      columns.set(key, [...(columns.get(key) ?? []), point]);
      const name = new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).slice(0, 3);
      if (name !== month && Number(d.date.slice(8)) <= 7 && col - lastLabel >= 3 && col < 51) {
        c.text(point[0], 100, name, { size: 16, fill: muted });
        lastLabel = col;
      }
      month = name;
    });
    for (const [key, points] of columns) {
      const [col, level] = key.split('|').map(Number);
      c.patch(points, 13.6, ramp[level], 'fade', col * 0.025);
    }
    data.days.forEach((d, i) => {
      if (!inLongest.has(d.date)) return;
      const step = Math.min(0.12, 1.6 / longest.length);
      c.square(32 + Math.floor((i + offset) / 7) * pitch, 116 + ((i + offset) % 7) * pitch, 13.6, theme === 'dark' ? ramp[4] : ramp[3], {
        delay: 1.6 + inLongest.get(d.date) * step,
        extra: ` stroke="${text}" stroke-width="2"`,
      });
    });
    c.square(32, 252, 14, theme === 'dark' ? ramp[4] : ramp[3], { motion: null, extra: ` stroke="${text}" stroke-width="2"` });
    c.text(56, 265, 'longest streak', { size: 17, fill: muted });

    const first = data.days[0].date;
    const facts = [
      [number(data.total), 'contributions', `since ${day(first)} ${first.slice(0, 4)}`],
      [`${current.length} ${current.length === 1 ? 'day' : 'days'}`, 'current streak', range(current)],
      [`${longest.length} ${longest.length === 1 ? 'day' : 'days'}`, 'longest streak', range(longest)],
    ];
    facts.forEach(([value, label, when], i) => {
      const y = 98 + i * 72;
      const delay = 0.4 + i * 0.6;
      c.add(`<rect x="946" y="${y - 22}" width="4" height="54" rx="2" fill="${ramp[i === 2 ? 3 : 2]}"/>`);
      c.text(966, y, value, { size: 25, weight: 700, motion: 'fade', delay });
      c.text(966, y + 26, `${label}, ${when}`, { size: Math.min(15, 282 / ((label.length + when.length + 2) * CHAR)), fill: muted });
    });
  },

  projects(c) {
    const { squares: ramp, muted } = c.colors;
    c.heading('Projects');
    c.text(188, 46, 'things I have built', { size: 18, fill: muted });
    for (let i = 0; i < 24; i++) c.square(1248 - (24 - i) * 22 + 4, 31, 17, ramp[1 + ((i * 7) % 4)], { delay: i * 0.06 });
  },

  footer(c) {
    const { squares: ramp, muted } = c.colors;
    c.text(32, 48, '$', { size: 21, weight: 700, fill: ramp[3] });
    c.text(58, 48, 'git push origin main', { size: 21, weight: 700, motion: 'fade' });
    for (let i = 0; i < 55; i++) c.square(32 + i * 22.2, 70, 18, ramp[Math.min(4, 1 + Math.floor((i / 55) * 4))], { delay: 0.4 + i * 0.04 });
    c.text(32, 126, 'Everything up-to-date', { size: 21, fill: muted, motion: 'fade', delay: 2.8 });
  },
};

function projectCard(project, index) {
  return (c) => {
    const { squares: ramp, muted, text } = c.colors;
    const start = index * 0.15;
    for (let i = 0; i < 10; i++) c.square(598 - (5 - (i % 5)) * 18 + 4, 30 + Math.floor(i / 5) * 18, 14, ramp[1 + ((i * 5 + index) % 4)], { delay: start + i * 0.07 });
    c.text(32, 54, project.name, { size: 27, weight: 700 });
    wrap(project.description, 47).forEach((row, i) => c.text(32, 98 + i * 28, row, { size: 19, fill: muted, motion: 'fade', delay: start + 0.3 + i * 0.15 }));
    c.square(32, 200, 15, ramp[3], { delay: start + 0.8 });
    c.text(56, 214, project.language, { size: 18 });
    let x = 598;
    for (const tag of [...project.tags].reverse()) {
      const width = tag.length * 16 * CHAR + 24;
      x -= width;
      c.add(`<g${c.anim('fade', start + 1)}><rect x="${x.toFixed(1)}" y="193" width="${width.toFixed(1)}" height="30" rx="7" fill="${ramp[0]}"/>`);
      c.text(x + width / 2, 213.5, tag, { size: 16, fill: text, anchor: 'middle' }).add('</g>');
      x -= 8;
    }
  };
}

function linkCard(link, index) {
  return (c) => {
    const width = 38 + 14 + link.name.length * 24 * CHAR;
    const left = (300 - width) / 2;
    c.add(`<g${c.anim('pop', index * 0.2)}>`);
    icon(c, link.icon, left, 27, 38, c.colors.squares[3]);
    c.add('</g>').text(left + 52, 54, link.name, { size: 24, weight: 700 });
  };
}

const { longest, current } = streaks(data.days);
const sample = real ? '' : ' (sample data)';
const list = [
  { id: 'header', size: [1280, 420], draw: cards.header, alt: `${config.name}: ${config.role}. ${config.location}.` },
  { id: 'about', size: [1280, 104 + config.about.length * 50], draw: cards.about, alt: `About me: ${config.about.map((a) => `${a.message} (${a.date})`).join('; ')}.` },
  { id: 'stack', size: [1280, 92 + Math.ceil(config.stack.length / 8) * 154], draw: cards.stack, alt: `Stack: ${config.stack.map((s) => s.name).join(', ')}.` },
  { id: 'stats', size: [630, 430], draw: cards.stats, half: true, alt: `Stats${sample}: ${data.stats.commits} commits, ${data.stats.pullRequests} pull requests, ${data.stats.issues} issues, ${data.stats.stars} stars, ${data.stats.repos} repos.` },
  { id: 'languages', size: [630, 430], draw: cards.languages, half: true, alt: `Languages${sample}: ${percentages(data.languages).map((p) => `${p.name} ${p.percent}%`).join(', ')}.` },
  { id: 'streak', size: [1280, 290], draw: cards.streak, alt: `The last year${sample}: ${data.total} contributions, current streak ${current.length} days, longest streak ${longest.length} days.` },
  { id: 'projects', size: [1280, 76], draw: cards.projects, alt: 'Projects' },
  ...config.projects.map((p, i) => ({ id: `project-${i + 1}`, size: [630, 244], draw: projectCard(p, i), half: true, href: p.url, alt: `${p.name}: ${p.description}` })),
  ...config.links.map((l, i) => ({ id: `link-${i + 1}`, size: [300, 92], draw: linkCard(l, i), button: true, href: l.url, alt: l.name })),
  { id: 'footer', size: [1280, 150], draw: cards.footer, alt: 'git push origin main: Everything up-to-date' },
];

const context = { face: await readFace() };
rmSync(here('cards/'), { recursive: true, force: true });
mkdirSync(here('cards/'), { recursive: true });
await Promise.all(
  list.flatMap((item) =>
    ['light', 'dark'].map(async (theme) => {
      const card = new Card(...item.size, config.colors[theme], item.alt);
      item.draw(card, theme, context);
      writeFileSync(here(`cards/${item.id}-${theme}.svg`), await card.render());
    }),
  ),
);

const image = ({ id, alt, half, button, href }) => {
  const picture = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg"><img src="profile/cards/${id}-light.svg" width="${button ? '23%' : half ? '49%' : '100%'}" alt="${esc(alt)}"></picture>`;
  return href ? `<a href="${esc(href)}">${picture}</a>` : picture;
};
const rows = [];
for (const item of list) {
  const previous = rows.at(-1);
  const kind = item.button ? 'button' : item.half ? 'half' : 'full';
  const room = { button: 4, half: 2, full: 1 }[kind];
  if (previous?.kind === kind && previous.items.length < room) previous.items.push(item);
  else rows.push({ kind, items: [item] });
}
writeFileSync(
  here('../README.md'),
  `<!-- Written by profile/render.mjs. Edit profile/config.json instead. -->\n${rows.map((r) => `<p align="center">\n${r.items.map((i) => `  ${image(i)}`).join('\n')}\n</p>`).join('\n')}\n`,
);
console.log(`Drew ${list.length * 2} cards with ${real ? 'your GitHub numbers' : 'sample data'}.`);

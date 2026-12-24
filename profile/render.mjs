// Draws every card in light and dark into profile/cards/ and writes README.md.
//   node profile/render.mjs         everything
//   node profile/render.mjs game    only the game board, after a move
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as cards from './cards.mjs';
import { achievements, config, data, facts, latest, real } from './data.mjs';
import { newGame } from './game.mjs';
import { Card, esc } from './svg.mjs';

const here = (path) => new URL(path, import.meta.url);
const game = existsSync(here('game/state.json')) ? JSON.parse(readFileSync(here('game/state.json'), 'utf8')) : newGame();
const repo = `https://github.com/${config.username}/${config.username}`;
const move = (column) => `${repo}/issues/new?title=${encodeURIComponent(`connect4|drop|${column}`)}&body=${encodeURIComponent('Press Create to drop your piece. Please leave the title as it is.')}`;
const sample = real ? '' : ' (sample data)';
const days = (run) => `${run.length} ${run.length === 1 ? 'day' : 'days'}`;

const list = [
  { id: 'header', size: [1280, 460], draw: cards.header, alt: `${config.name}. ${config.roles.join('. ')}. ${config.location}.` },
  { id: 'about', size: [1280, 104 + config.about.length * 50], draw: cards.about, alt: `About me: ${config.about.map((a) => `${a.message} (${a.date})`).join('; ')}.` },
  { id: 'skyline', size: [1280, 580], draw: cards.skyline, alt: `Every week of contributions as a 3D skyline${sample}: ${facts.total} in total, ${facts.bestWeek.count} in the best week, ${facts.bestDay.count} on the best day.` },
  { id: 'stats', size: [630, 430], draw: cards.stats, half: true, alt: `Stats${sample}: ${data.stats.commits} commits, ${data.stats.pullRequests} pull requests, ${data.stats.issues} issues, ${data.stats.stars} stars, ${data.stats.repos} repos.` },
  { id: 'languages', size: [630, 430], draw: cards.languages, half: true, alt: `Languages${sample}: ${cards.languageShares().map((p) => `${p.name} ${p.percent}%`).join(', ') || 'none yet'}.` },
  { id: 'snake', size: [1280, 284], draw: cards.snake, alt: `A snake eats my busiest year${sample}: ${facts.busiest?.count ?? 0} contributions in ${facts.busiest?.year ?? 'no year yet'}. Longest streak ${days(facts.longest)}, current streak ${days(facts.current)}.` },
  { id: 'hours', size: [630, 384], draw: cards.hours, half: true, alt: `When I code${sample}: commits by hour and weekday, most of them around ${cards.peakHour}:00 in ${config.timezone}.` },
  { id: 'commits', size: [630, 384], draw: cards.commits, half: true, alt: `Latest commits${sample}: ${latest.slice(0, 5).map((c) => `${c.repo}: ${c.message}`).join('; ') || 'none yet'}.` },
  { id: 'achievements', size: [1280, 352], draw: cards.badges, alt: `Achievements${sample}: ${achievements.map((a) => `${a.name} level ${a.level}, ${a.value} ${a.unit}`).join('; ')}.` },
  { id: 'stack', size: [1280, 92 + Math.ceil(config.stack.length / 8) * 154], draw: cards.stack, alt: `Stack: ${config.stack.map((s) => s.name).join(', ')}.` },
  { id: 'projects', size: [1280, 76], draw: cards.projects, alt: 'Projects' },
  ...config.projects.map((p, i) => ({ id: `project-${i + 1}`, size: [630, 296], draw: cards.project(p, i), half: true, href: p.url, alt: `${p.name}: ${p.description}` })),
  { id: 'game', size: [1280, 456], draw: cards.board(game), alt: 'A Connect Four board. Visitors play green against my purple bot. Pick a column below.' },
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `game-drop-${n}`, size: [170, 92], draw: cards.drop(n), row: 7, width: '13%', href: move(n), alt: `Drop in column ${n}` })),
  ...config.links.map((l, i) => ({ id: `link-${i + 1}`, size: [300, 92], draw: cards.link(l, i), row: 4, width: '23%', href: l.url, alt: l.name })),
  { id: 'footer', size: [1280, 150], draw: cards.footer, alt: 'git push origin main: Everything up-to-date' },
].map((item) => ({ row: item.half ? 2 : 1, width: item.half ? '49%' : '100%', ...item }));

const only = process.argv[2];
const chosen = only ? list.filter((item) => item.id === only) : list;
if (chosen.length === 0) throw new Error(`There is no card called ${only}.`);
if (!only) rmSync(here('cards/'), { recursive: true, force: true });
mkdirSync(here('cards/'), { recursive: true });
await Promise.all(
  chosen.flatMap((item) =>
    ['light', 'dark'].map(async (theme) => {
      const card = new Card(...item.size, config.colors[theme], item.alt);
      await item.draw(card, theme);
      writeFileSync(here(`cards/${item.id}-${theme}.svg`), await card.render());
    }),
  ),
);
console.log(`Drew ${chosen.length * 2} cards with ${real ? 'real numbers' : 'sample data'}.`);
if (only) process.exit();

const image = ({ id, alt, width, href }) => {
  const picture = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg"><img src="profile/cards/${id}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
  return href ? `<a href="${esc(href)}">${picture}</a>` : picture;
};
const rows = [];
for (const item of list) {
  const last = rows.at(-1);
  if (last && last[0].row === item.row && last.length < item.row) last.push(item);
  else rows.push([item]);
}
const html = rows.map((items) => `<p align="center">\n${items.map((i) => `  ${image(i)}`).join('\n')}\n</p>`).join('\n');

const details = `<details>
<summary><b>How this profile works</b></summary>

Every card is an SVG drawn by code in this repo, with no outside services. GitHub Actions redraws them once a day from public data, and again after every game move.

\`\`\`mermaid
flowchart LR
  config[config.json] --> render[render.mjs]
  api[GitHub GraphQL API] -->|daily| fetch[fetch.mjs] --> render
  visitor[You pick a column] -->|new issue| play[play.mjs] --> bot[Bot looks 4 moves ahead] --> render
  render --> cards[Animated SVG cards] --> profile[This profile]
\`\`\`

| | |
|---|---|
| Animation | CSS keyframes inside each SVG. No JavaScript, and it stays still if you prefer reduced motion |
| Game | A move is an issue. The bot answers with a minimax search, then closes the issue |
| Numbers | Public GitHub data only |

</details>`;

writeFileSync(here('../README.md'), `<!-- Written by profile/render.mjs. Edit profile/config.json instead. -->\n${html}\n\n${details}\n`);

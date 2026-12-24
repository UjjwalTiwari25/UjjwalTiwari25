// Loads the fetched numbers (or clearly marked sample ones) and works out the facts on the cards.
import { existsSync, readFileSync } from 'node:fs';
import { random } from './svg.mjs';

const here = (path) => new URL(path, import.meta.url);
export const config = JSON.parse(readFileSync(here('config.json'), 'utf8'));
export const real = existsSync(here('data/github.json'));
export const data = real ? JSON.parse(readFileSync(here('data/github.json'), 'utf8')) : sample();

function sample() {
  const next = random('sample');
  const thisYear = new Date().getUTCFullYear();
  const today = new Date().toISOString().slice(0, 10);
  const years = {};
  for (const year of [thisYear - 2, thisYear - 1, thisYear]) {
    years[year] = [];
    for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += 86_400_000) {
      const date = new Date(t).toISOString().slice(0, 10);
      const level = next() < 0.6 ? 0 : 1 + Math.floor(next() ** 1.6 * 4);
      if (date <= today) years[year].push({ date, level, count: level * 2 });
    }
  }
  const repos = config.projects.map(({ url, language }, i) => ({ name: url.split('/').at(-1), stars: 9 - i, forks: i, commits: 40 + i * 7, languages: { [language]: 70, CSS: 30 } }));
  const commits = Array.from({ length: 200 }, (_, i) => ({
    repo: repos[i % repos.length].name,
    oid: (0xabc1234 + i * 7919).toString(16).slice(0, 7),
    message: 'sample commit',
    date: new Date(Date.UTC(thisYear - 1, 5, 1 + Math.floor(next() * 90), 8 + Math.floor(next() * 12))).toISOString(),
  })).sort((a, b) => b.date.localeCompare(a.date));
  return {
    createdAt: `${thisYear - 3}-01-01T00:00:00Z`,
    stats: { commits: 480, pullRequests: 36, issues: 12, stars: 24, repos: 18 },
    languages: { TypeScript: { size: 46, color: '#3178c6' }, JavaScript: { size: 27, color: '#f1e05a' }, Java: { size: 14, color: '#b07219' }, CSS: { size: 8, color: '#663399' }, HTML: { size: 5, color: '#e34c26' } },
    years,
    repos,
    commits,
  };
}

const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);
const top = (list, key) => list.reduce((best, item) => (item[key] > best[key] ? item : best), list[0]);
export const days = Object.values(data.years).flat();

/** Whole percentages that always add up to 100, largest first. `sizes` maps a name to a number. */
export function percentages(sizes, limit = 6) {
  const sorted = Object.entries(sizes).filter(([, size]) => size > 0).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((all, [, size]) => all + size, 0);
  if (total === 0) return [];
  const kept = sorted.slice(0, sorted.length > limit ? limit - 1 : limit);
  const rest = total - kept.reduce((all, [, size]) => all + size, 0);
  if (rest > 0) kept.push(['Other', rest]);
  const parts = kept.map(([name, size]) => ({ name, exact: (size / total) * 100, percent: Math.floor((size / total) * 100) }));
  const missing = 100 - sum(parts, 'percent');
  [...parts].sort((a, b) => b.exact - b.percent - (a.exact - a.percent)).slice(0, missing).forEach((p) => p.percent++);
  return parts.filter((p) => p.percent > 0);
}

export function streaks(list) {
  let longest = [];
  let run = [];
  for (const d of list) {
    run = d.count > 0 ? [...run, d] : [];
    if (run.length > longest.length) longest = run;
  }
  // Today still counts as open, so an empty today does not end the streak.
  const settled = list.at(-1)?.count === 0 ? list.slice(0, -1) : list;
  return { longest, current: settled.slice(settled.findLastIndex((d) => d.count === 0) + 1) };
}

/** Column in a contribution graph, where each week starts on Sunday. */
export function weekOf(date) {
  const start = Date.UTC(Number(date.slice(0, 4)), 0, 1);
  return Math.floor(((Date.parse(`${date}T00:00:00Z`) - start) / 86_400_000 + new Date(start).getUTCDay()) / 7);
}
export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

export const weeks = Object.entries(data.years).map(([year, list]) => {
  const totals = [];
  for (const d of list) {
    const week = weekOf(d.date);
    totals[week] ??= { week, first: d.date, count: 0 };
    totals[week].count += d.count;
  }
  return { year, totals };
});

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** punch[weekday][hour] = commits, in the timezone from config.json. */
export const punch = WEEKDAYS.map(() => Array(24).fill(0));
for (const commit of data.commits) {
  const parts = Object.fromEntries(clock.formatToParts(new Date(commit.date)).map((p) => [p.type, p.value]));
  punch[WEEKDAYS.indexOf(parts.weekday)][Number(parts.hour)]++;
}

const allStreaks = streaks(days);
const busiest = Object.entries(data.years).map(([year, list]) => ({ year, list, count: sum(list, 'count') })).reduce((best, y) => (!best || y.count > best.count ? y : best), undefined);
const lastDay = days.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
export const facts = {
  total: sum(days, 'count'),
  bestDay: top(days, 'count') ?? { date: lastDay, count: 0 },
  bestWeek: top(weeks.flatMap((y) => y.totals.filter(Boolean)), 'count') ?? { first: lastDay, count: 0 },
  busiest,
  longest: allStreaks.longest,
  current: allStreaks.current,
  yearsOnGitHub: Math.floor((Date.parse(lastDay) - Date.parse(data.createdAt)) / (365.25 * 86_400_000)),
  nightCommits: punch.reduce((all, hours) => all + hours.reduce((n, count, hour) => n + (hour >= 22 || hour < 5 ? count : 0), 0), 0),
};

/** The newest commit of each repo, newest first. */
export const latest = [...new Map([...data.commits].reverse().map((c) => [c.repo, c])).values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

const TIERS = [
  ['Committer', 'commits', data.stats.commits, [100, 500, 1000, 2500, 5000], [0x18, 0x18, 0x3c, 0x66, 0x66, 0x3c, 0x18, 0x18]],
  ['Star catcher', 'stars', data.stats.stars, [5, 25, 50, 100, 500], [0x18, 0x18, 0xff, 0x7e, 0x3c, 0x7e, 0x66, 0xc3]],
  ['Repo builder', 'repos', data.stats.repos, [5, 10, 25, 50, 100], [0x7e, 0xc2, 0xc2, 0xc2, 0xc2, 0xfe, 0xc0, 0x7e]],
  ['Polyglot', 'languages', Object.keys(data.languages).length, [3, 6, 10, 15, 20], [0x00, 0x24, 0x42, 0x81, 0x81, 0x42, 0x24, 0x00]],
  ['On a roll', 'day streak', facts.longest.length, [3, 7, 14, 30, 100], [0x10, 0x18, 0x3c, 0x3e, 0x7e, 0x7b, 0x72, 0x3c]],
  ['Big day', 'in one day', facts.bestDay.count, [10, 25, 50, 100, 200], [0x0e, 0x1c, 0x38, 0x7e, 0x1c, 0x18, 0x30, 0x20]],
  ['Night owl', 'late commits', facts.nightCommits, [10, 50, 100, 250, 500], [0x3c, 0x70, 0xe0, 0xe0, 0xe0, 0xf1, 0x7e, 0x3c]],
  ['Veteran', 'years here', facts.yearsOnGitHub, [1, 3, 5, 8, 10], [0xff, 0xbd, 0xbd, 0x7e, 0x3c, 0x18, 0x18, 0x7e]],
];
export const achievements = TIERS.map(([name, unit, value, tiers, icon]) => {
  const level = tiers.filter((t) => value >= t).length;
  return { name, unit, value, icon, level, goal: tiers[level] ?? null };
});

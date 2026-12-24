// Connects the game to GitHub issues. The workflow runs it twice:
//   node profile/play.mjs         play all waiting moves and save the board
//   node profile/play.mjs reply   after the board is pushed, answer and close the issues
// Titles come from strangers. They are only ever compared with a strict pattern.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { newGame, playIssues } from './game.mjs';

const here = (path) => new URL(path, import.meta.url);
const STATE = here('game/state.json');
const REPLIES = here('data/replies.json');
const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
if (!token || !repo) throw new Error('This needs GITHUB_TOKEN and GITHUB_REPOSITORY, which GitHub Actions provides.');

async function github(method, path, body) {
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
  return response.json();
}

if (process.argv[2] === 'reply') {
  for (const { number, body, ok } of JSON.parse(readFileSync(REPLIES, 'utf8'))) {
    await github('POST', `/issues/${number}/comments`, { body });
    await github('PATCH', `/issues/${number}`, { state: 'closed', state_reason: ok ? 'completed' : 'not_planned' });
  }
} else {
  const open = await github('GET', '/issues?state=open&sort=created&direction=asc&per_page=100');
  const moves = open.filter((i) => !i.pull_request && i.title.startsWith('connect4|')).map((i) => ({ number: i.number, title: i.title, user: i.user.login }));
  const before = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : newGame();
  const { state, replies } = playIssues(before, moves);
  mkdirSync(here('game/'), { recursive: true });
  mkdirSync(here('data/'), { recursive: true });
  writeFileSync(STATE, `${JSON.stringify(state, null, 2)}\n`);
  writeFileSync(REPLIES, JSON.stringify(replies));
  console.log(`Played ${replies.length} move${replies.length === 1 ? '' : 's'}.`);
}

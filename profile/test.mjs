// npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { botColumn, landing, newGame, play, playIssues } from './game.mjs';
import { percentages, streaks, weekOf } from './data.mjs';

const board = (...rows) => ['.......', '.......', '.......', '.......', '.......', '.......', ...rows].slice(-6).join('');
const issue = (number, title, user = 'visitor') => ({ number, title, user });

test('pieces fall to the lowest free square', () => {
  assert.equal(landing(board(), 3), 38);
  assert.equal(landing(board('...Y...'), 3), 31);
  assert.equal(landing(board('Y......', 'B......', 'Y......', 'B......', 'Y......', 'B......'), 0), -1);
});

test('the bot takes a win before it blocks', () => {
  assert.equal(botColumn(board('BBB.YYY')), 3);
  assert.equal(botColumn(board('B......', 'B......', 'BYYY...')), 0);
});

test('the bot blocks three in a row', () => {
  assert.equal(botColumn(board('BYYY...')), 4);
});

test('a visitor can win, and the next move starts a new game', () => {
  const won = play({ ...newGame(), board: board('BB.....', 'YYY.B..') }, 4, 'ada').state;
  assert.equal(won.over, 'you');
  assert.deepEqual(won.line, [35, 36, 37, 38]);
  assert.equal(won.record.you, 1);
  const next = play(won, 1, 'bob').state;
  assert.equal(next.number, 2);
  assert.equal(next.over, null);
  assert.equal([...next.board].filter((p) => p !== '.').length, 2);
  assert.equal(next.record.you, 1);
});

test('games always end, with one result each and alternating pieces', () => {
  let state = newGame();
  for (let turn = 0, col = 1; turn < 400; turn++, col = ((turn * 5) % 7) + 1) {
    const result = play(state, col, 'x');
    if (result.error) continue;
    state = result.state;
    const count = (p) => [...state.board].filter((c) => c === p).length;
    assert.ok([0, 1].includes(count('Y') - count('B')));
    const { you, bot, draw } = state.record;
    assert.equal(you + bot + draw, state.number - (state.over ? 0 : 1));
  }
  assert.ok(state.number > 3);
});

test('waiting moves are played oldest first, once each', () => {
  const { state, replies } = playIssues(newGame(), [issue(8, 'connect4|drop|1'), issue(7, 'connect4|drop|4')]);
  assert.deepEqual(state.recent.map((r) => r.column), [1, 4]);
  assert.deepEqual(replies.map((r) => r.number), [7, 8]);
  const again = playIssues(state, [issue(8, 'connect4|drop|1')]);
  assert.equal(again.state.board, state.board);
  assert.equal(again.replies.length, 1);
});

test('strange titles never change the board', () => {
  for (const title of ['connect4|drop|8', 'connect4|drop|0', 'connect4|drop|1; rm -rf /', 'connect4|drop|$(id)', 'connect4|drop|1\n', 'connect4|', 'connect4|drop|1`x`']) {
    const { state, replies } = playIssues(newGame(), [issue(1, title)]);
    assert.equal(state.board, newGame().board, title);
    assert.equal(replies[0].ok, false);
    assert.ok(!replies[0].body.includes('rm'));
  }
});

test('a full column is refused', () => {
  const full = { ...newGame(), board: board('Y......', 'B......', 'Y......', 'B......', 'Y......', 'B......') };
  assert.match(play(full, 1, 'x').error, /full/);
});

test('percentages add up to 100', () => {
  for (const sizes of [{ a: 1, b: 1, c: 1 }, { a: 1000, b: 1 }, { a: 5, b: 4, c: 3, d: 2, e: 2, f: 1, g: 1 }]) assert.equal(percentages(sizes).reduce((n, p) => n + p.percent, 0), 100);
  assert.deepEqual(percentages({}), []);
});

test('an empty today keeps the current streak', () => {
  const list = [1, 0, 2, 3, 0].map((count, i) => ({ date: `2026-01-0${i + 1}`, count }));
  assert.equal(streaks(list).current.length, 2);
  assert.equal(streaks(list).longest.length, 2);
  assert.equal(streaks([...list, { date: '2026-01-06', count: 0 }]).current.length, 0);
});

test('weeks start on Sunday', () => {
  assert.equal(weekOf('2026-01-03'), 0); // Saturday
  assert.equal(weekOf('2026-01-04'), 1); // Sunday
});

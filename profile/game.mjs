// Connect Four rules and the bot. No files and no network, so it is easy to test.
export const COLS = 7;
export const ROWS = 6;
const YOU = 'Y';
const BOT = 'B';
const EMPTY = '.';

export const newGame = () => ({
  number: 1,
  board: EMPTY.repeat(COLS * ROWS),
  over: null, // 'you', 'bot' or 'draw'
  line: [], // the four winning squares
  drops: [], // squares filled by the latest turn
  record: { you: 0, bot: 0, draw: 0 },
  recent: [], // latest turns, newest first
  lastIssue: 0,
});

const LINES = [];
for (let row = 0; row < ROWS; row++)
  for (let col = 0; col < COLS; col++)
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const cells = [0, 1, 2, 3].map((k) => [row + dr * k, col + dc * k]);
      if (cells.every(([r, c]) => r < ROWS && c >= 0 && c < COLS)) LINES.push(cells.map(([r, c]) => r * COLS + c));
    }

/** The square a piece lands on, or -1 when the column is full. */
export function landing(board, col) {
  for (let row = ROWS - 1; row >= 0; row--) if (board[row * COLS + col] === EMPTY) return row * COLS + col;
  return -1;
}
const place = (board, cell, piece) => board.slice(0, cell) + piece + board.slice(cell + 1);
const winningLine = (board, piece) => LINES.find((line) => line.every((cell) => board[cell] === piece));

function judge(board, piece) {
  let score = 0;
  for (const line of LINES) {
    let mine = 0;
    let theirs = 0;
    for (const cell of line) {
      if (board[cell] === piece) mine++;
      else if (board[cell] !== EMPTY) theirs++;
    }
    if (theirs === 0) score += [0, 1, 6, 30, 0][mine];
    if (mine === 0) score -= [0, 1, 6, 30, 0][theirs];
  }
  return score;
}

const ORDER = [3, 2, 4, 1, 5, 0, 6];
function search(board, piece, depth, alpha, beta) {
  const other = piece === YOU ? BOT : YOU;
  if (winningLine(board, other)) return -10_000 - depth;
  if (!board.includes(EMPTY)) return 0;
  if (depth === 0) return judge(board, piece);
  for (const col of ORDER) {
    const cell = landing(board, col);
    if (cell < 0) continue;
    alpha = Math.max(alpha, -search(place(board, cell, piece), other, depth - 1, -beta, -alpha));
    if (alpha >= beta) break;
  }
  return alpha;
}

/** The bot looks a few moves ahead: it takes wins and blocks threats, but it can be beaten. */
export function botColumn(board, depth = 4) {
  let best = { col: -1, score: -Infinity };
  for (const col of ORDER) {
    const cell = landing(board, col);
    if (cell < 0) continue;
    const score = -search(place(board, cell, BOT), YOU, depth - 1, -Infinity, Infinity);
    if (score > best.score) best = { col, score };
  }
  return best.col;
}

/** Plays one visitor move and the bot's answer. `column` is 1 to 7. Returns the new state, or an error. */
export function play(state, column, user) {
  // A finished board stays up until someone starts the next game.
  const game = state.over
    ? { ...state, number: state.number + 1, board: newGame().board, over: null, line: [], drops: [] }
    : { ...state };
  const cell = landing(game.board, column - 1);
  if (cell < 0) return { error: `Column ${column} is full. Pick another one.` };

  const finish = (over, line = []) => {
    game.over = over;
    game.line = line;
    game.record = { ...game.record, [over]: game.record[over] + 1 };
  };
  game.board = place(game.board, cell, YOU);
  game.drops = [cell];
  let reply = null;
  if (winningLine(game.board, YOU)) finish('you', winningLine(game.board, YOU));
  else if (!game.board.includes(EMPTY)) finish('draw');
  else {
    reply = botColumn(game.board) + 1;
    const answer = landing(game.board, reply - 1);
    game.board = place(game.board, answer, BOT);
    game.drops.push(answer);
    if (winningLine(game.board, BOT)) finish('bot', winningLine(game.board, BOT));
    else if (!game.board.includes(EMPTY)) finish('draw');
  }
  game.recent = [{ user, column, reply, result: game.over }, ...state.recent].slice(0, 5);
  return { state: game };
}

export const TITLE = /^connect4\|drop\|([1-7])$/;

/** Plays every new move in order. Returns the state to save and a reply for each issue. */
export function playIssues(state, issues) {
  const replies = [];
  for (const { number, title, user } of [...issues].sort((a, b) => a.number - b.number)) {
    // Already played, but the reply did not go out last time.
    if (number <= state.lastIssue) {
      replies.push({ number, body: 'This move is already on the board.', ok: true });
      continue;
    }
    const column = TITLE.exec(title)?.[1];
    const turn = column ? play(state, Number(column), user) : { error: 'I could not read that move. Use the buttons on my profile, and leave the title as it is.' };
    if (turn.error) {
      state = { ...state, lastIssue: number };
      replies.push({ number, body: turn.error, ok: false });
      continue;
    }
    state = { ...turn.state, lastIssue: number };
    replies.push({ number, body: describe(state), ok: true });
  }
  return { state, replies };
}

function describe({ board, over, recent }) {
  const rows = Array.from({ length: ROWS }, (_, r) => [...board.slice(r * COLS, (r + 1) * COLS)].map((p) => ({ Y: '🟩', B: '🟪', '.': '⬜' })[p]).join(''));
  const { column, reply } = recent[0];
  const news = {
    you: `You dropped in column ${column} and **won**. Nicely played!`,
    bot: `You dropped in column ${column}, the bot answered in column ${reply} and **won**. Any move starts a new game.`,
    draw: 'The board is full: a **draw**. Any move starts a new game.',
  }[over] ?? `You dropped in column ${column}, and the bot answered in column ${reply}. Your move again!`;
  return `${news}\n\n1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣\n${rows.join('\n')}\n\nThe picture on the profile can take up to five minutes to catch up.`;
}

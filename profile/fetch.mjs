// Saves public GitHub numbers to profile/data/github.json. Needs GITHUB_TOKEN.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const here = (path) => new URL(path, import.meta.url);

export const PROFILE = `query Profile($login: String!) {
  user(login: $login) {
    id
    createdAt
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection { contributionYears }
  }
}`;

export const REPOS = `query Repos($login: String!, $id: ID!, $after: String) {
  user(login: $login) {
    repositories(first: 50, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        forkCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
        defaultBranchRef { target { ... on Commit { history(first: 100, author: { id: $id }) { totalCount nodes { abbreviatedOid messageHeadline authoredDate } } } } }
      }
    }
  }
}`;

// One contributionsCollection covers at most a year, so ask for each year by alias.
export const yearsQuery = (years) => `query Years($login: String!) {
  user(login: $login) {
${years.map((y) => `    y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") {
      totalCommitContributions
      contributionCalendar { weeks { contributionDays { date contributionCount contributionLevel } } }
    }`).join('\n')}
  }
}`;

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];

export async function collect(login, query, today = new Date().toISOString().slice(0, 10)) {
  const { user } = await query(PROFILE, { login });
  if (!user) throw new Error(`GitHub has no user called ${login}.`);

  const nodes = [];
  for (let after = null, more = true; more; ) {
    const page = (await query(REPOS, { login, id: user.id, after })).user.repositories;
    nodes.push(...page.nodes);
    after = page.pageInfo.endCursor;
    more = page.pageInfo.hasNextPage;
  }

  const { contributionYears } = user.contributionsCollection;
  const collections = contributionYears.length ? (await query(yearsQuery(contributionYears), { login })).user : {};
  const years = {};
  let commitCount = 0;
  for (const year of [...contributionYears].sort((a, b) => a - b)) {
    const { totalCommitContributions, contributionCalendar } = collections[`y${year}`];
    commitCount += totalCommitContributions;
    years[year] = contributionCalendar.weeks
      .flatMap((week) => week.contributionDays)
      .filter((d) => d.date <= today)
      .map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS.indexOf(d.contributionLevel) }));
  }

  const languages = {};
  const commits = [];
  const repos = nodes.map((repo) => {
    const history = repo.defaultBranchRef?.target?.history;
    for (const c of history?.nodes ?? []) commits.push({ repo: repo.name, oid: c.abbreviatedOid, message: c.messageHeadline, date: c.authoredDate });
    for (const { size, node } of repo.languages.edges) {
      languages[node.name] ??= { size: 0, color: node.color };
      languages[node.name].size += size;
    }
    return {
      name: repo.name,
      stars: repo.stargazerCount,
      forks: repo.forkCount,
      commits: history?.totalCount ?? 0,
      languages: Object.fromEntries(repo.languages.edges.map(({ size, node }) => [node.name, size])),
    };
  });

  return {
    createdAt: user.createdAt,
    stats: {
      commits: commitCount,
      pullRequests: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars: repos.reduce((sum, repo) => sum + repo.stars, 0),
      repos: repos.length,
    },
    languages,
    years,
    repos,
    commits: commits.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)),
  };
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.log('No GITHUB_TOKEN, so nothing was fetched.');
    return;
  }
  const { username } = JSON.parse(readFileSync(here('config.json'), 'utf8'));
  const data = await collect(username, async (query, variables) => {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(60_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.errors) throw new Error(`GitHub answered ${response.status}: ${JSON.stringify(body.errors ?? body.message)}`);
    return body.data;
  });
  mkdirSync(here('data/'), { recursive: true });
  writeFileSync(here('data/github.json'), `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Saved ${Object.keys(data.years).length} years, ${data.stats.repos} repos and ${data.commits.length} commits.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();

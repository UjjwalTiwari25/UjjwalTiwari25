// Saves public GitHub numbers to profile/data/github.json. Needs GITHUB_TOKEN.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const here = (path) => new URL(path, import.meta.url);

export const PROFILE = `query Profile($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      contributionYears
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

export const REPOS = `query Repos($login: String!, $after: String) {
  user(login: $login) {
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes { stargazerCount languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }
    }
  }
}`;

// One contributionsCollection covers at most a year, so ask for each year by alias.
export const commitsQuery = (years) => `query Commits($login: String!) {
  user(login: $login) {
${years.map((y) => `    y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions }`).join('\n')}
  }
}`;

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];

export async function collect(login, query) {
  const { user } = await query(PROFILE, { login });
  if (!user) throw new Error(`GitHub has no user called ${login}.`);

  const repos = [];
  let repoCount = 0;
  for (let after = null, more = true; more; ) {
    const page = (await query(REPOS, { login, after })).user.repositories;
    repos.push(...page.nodes);
    repoCount = page.totalCount;
    after = page.pageInfo.endCursor;
    more = page.pageInfo.hasNextPage;
  }

  const { contributionYears, contributionCalendar } = user.contributionsCollection;
  const perYear = contributionYears.length ? (await query(commitsQuery(contributionYears), { login })).user : {};

  const languages = {};
  for (const repo of repos) for (const { size, node } of repo.languages.edges) languages[node.name] = (languages[node.name] ?? 0) + size;

  return {
    stats: {
      commits: Object.values(perYear).reduce((sum, year) => sum + year.totalCommitContributions, 0),
      pullRequests: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0),
      repos: repoCount,
      followers: user.followers.totalCount,
    },
    languages,
    total: contributionCalendar.totalContributions,
    days: contributionCalendar.weeks.flatMap((week) =>
      week.contributionDays.map((day) => ({ date: day.date, count: day.contributionCount, level: LEVELS.indexOf(day.contributionLevel) })),
    ),
  };
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.log('No GITHUB_TOKEN, so nothing was fetched. The cards will use sample data.');
    return;
  }
  const { username } = JSON.parse(readFileSync(here('config.json'), 'utf8'));
  const data = await collect(username, async (query, variables) => {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.errors) throw new Error(`GitHub answered ${response.status}: ${JSON.stringify(body.errors ?? body.message)}`);
    return body.data;
  });
  mkdirSync(here('data/'), { recursive: true });
  writeFileSync(here('data/github.json'), `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Saved ${data.days.length} days and ${data.stats.repos} repos.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();

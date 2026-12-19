import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(__dirname, "config.json");
const OUT_DIR = path.join(__dirname, "data");
const OUT_PATH = path.join(OUT_DIR, "github.json");

const token = process.env.GITHUB_TOKEN?.trim();
if (!token) {
  console.log("GITHUB_TOKEN is not set. Skipping GitHub data fetch (render will use sample data).");
  process.exit(0);
}

const config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
const login = config.username;

async function graphql(query, variables = {}) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": `${login}-profile-cards`,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body.slice(0, 400)}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

const MAIN_QUERY = `
  query ProfileOverview($login: String!) {
    user(login: $login) {
      login
      name
      followers { totalCount }
      publicRepos: repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
        totalCount
      }
      pullRequests { totalCount }
      issues { totalCount }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
            }
          }
        }
      }
    }
  }
`;

const REPOS_QUERY = `
  query ProfileRepos($login: String!, $cursor: String) {
    user(login: $login) {
      repositories(
        first: 100
        after: $cursor
        ownerAffiliations: OWNER
        privacy: PUBLIC
        isFork: false
        orderBy: { field: STARGAZERS, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
    }
  }
`;

const mainData = await graphql(MAIN_QUERY, { login });
const user = mainData?.user;
if (!user) {
  throw new Error(`GitHub user "${login}" not found.`);
}

let stars = 0;
const languageBytes = new Map();
const languageColors = new Map();
let cursor = null;
let hasNextPage = true;
let scannedRepos = 0;

while (hasNextPage) {
  const repoData = await graphql(REPOS_QUERY, { login, cursor });
  const conn = repoData?.user?.repositories;
  if (!conn) break;

  for (const repo of conn.nodes ?? []) {
    if (!repo) continue;
    scannedRepos += 1;
    stars += repo.stargazerCount ?? 0;
    for (const edge of repo.languages?.edges ?? []) {
      const langName = edge?.node?.name;
      const size = edge?.size ?? 0;
      if (!langName || size <= 0) continue;
      languageBytes.set(langName, (languageBytes.get(langName) ?? 0) + size);
      if (edge.node.color && !languageColors.has(langName)) {
        languageColors.set(langName, edge.node.color);
      }
    }
  }

  hasNextPage = Boolean(conn.pageInfo?.hasNextPage);
  cursor = conn.pageInfo?.endCursor ?? null;
}

const totalBytes = [...languageBytes.values()].reduce((sum, n) => sum + n, 0);
const languages = [...languageBytes.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([name, bytes]) => ({
    name,
    bytes,
    percent: totalBytes > 0 ? Number(((bytes / totalBytes) * 100).toFixed(2)) : 0,
    color: languageColors.get(name) ?? null,
  }));

const cc = user.contributionsCollection;
const calendar = cc.contributionCalendar;
const days = (calendar.weeks ?? []).flatMap((w) => w.contributionDays ?? []);

// Compute streaks strictly from fetched contribution days (sorted ascending)
const sortedDays = [...days].sort((a, b) => a.date.localeCompare(b.date));

let longestStreak = { count: 0, start: null, end: null };
let runCount = 0;
let runStart = null;

for (const day of sortedDays) {
  if (day.contributionCount > 0) {
    if (runCount === 0) runStart = day.date;
    runCount += 1;
    if (runCount > longestStreak.count) {
      longestStreak = { count: runCount, start: runStart, end: day.date };
    }
  } else {
    runCount = 0;
    runStart = null;
  }
}

// Current streak: walk backwards from the last day; allow today (last day) to be 0 if yesterday > 0
let currentStreak = { count: 0, start: null, end: null };
let idx = sortedDays.length - 1;
if (idx >= 0 && sortedDays[idx].contributionCount === 0) {
  idx -= 1;
}
if (idx >= 0 && sortedDays[idx].contributionCount > 0) {
  const end = sortedDays[idx].date;
  let start = end;
  let count = 0;
  while (idx >= 0 && sortedDays[idx].contributionCount > 0) {
    start = sortedDays[idx].date;
    count += 1;
    idx -= 1;
  }
  currentStreak = { count, start, end };
}

const payload = {
  isSample: false,
  fetchedAt: new Date().toISOString(),
  username: user.login,
  followers: user.followers?.totalCount ?? 0,
  stats: {
    commits: cc.totalCommitContributions ?? 0,
    prs: user.pullRequests?.totalCount ?? cc.totalPullRequestContributions ?? 0,
    issues: user.issues?.totalCount ?? cc.totalIssueContributions ?? 0,
    stars,
    repos: user.publicRepos?.totalCount ?? scannedRepos,
  },
  languages,
  contributions: {
    total: calendar.totalContributions ?? 0,
    currentStreak,
    longestStreak,
    weeks: calendar.weeks ?? [],
  },
};

await mkdir(OUT_DIR, { recursive: true });
await writeFile(OUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
console.log(
  `Saved GitHub data for ${login} to ${path.relative(ROOT, OUT_PATH)} ` +
    `(${payload.contributions.total} contributions, ${payload.stats.repos} repos, ${payload.stats.stars} stars).`
);

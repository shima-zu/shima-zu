// Renders assets/stats-{light,dark}.svg from the last year of GitHub contributions.
// Usage: GITHUB_TOKEN=... node scripts/stats-card.ts <login>
import { writeFile } from "node:fs/promises";

type Day = { date: string; contributionCount: number };
type Calendar = { totalContributions: number; weeks: { contributionDays: Day[] }[] };
type Theme = { ink: string; muted: string; grid: string; border: string; bar: string };

const THEMES: Record<"light" | "dark", Theme> = {
  light: { ink: "#191919", muted: "#666666", grid: "#e7e7e7", border: "#d1d9e0", bar: "#257de0" },
  dark: { ink: "#efefef", muted: "#9c9c9c", grid: "#3d444d", border: "#3d444d", bar: "#338ced" },
};

const QUERY = `query ($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

async function fetchCalendar(login: string, token: string): Promise<Calendar> {
  const res = await fetch(process.env.GITHUB_GRAPHQL_URL ?? "https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { login } }),
  });
  const body = await res.json();
  const calendar = body.data?.user?.contributionsCollection.contributionCalendar;
  if (!calendar) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body)}`);
  return calendar;
}

/** Smallest 1/2/5 x 10^n step that covers `max` in at most three gridlines. */
function tickStep(max: number): number {
  for (let pow = 1; ; pow *= 10) {
    for (const n of [1, 2, 5]) if (n * pow * 3 >= max) return n * pow;
  }
}

const month = (date: string) =>
  new Date(date).toLocaleString("en-US", { month: "short", timeZone: "UTC" });

function render({ totalContributions, weeks }: Calendar, theme: Theme): string {
  const [W, H] = [720, 240];
  const plot = { left: 56, right: W - 24, top: 96, bottom: H - 40 };

  const totals = weeks.map((w) => w.contributionDays.reduce((sum, d) => sum + d.contributionCount, 0));
  const max = Math.max(1, ...totals);
  const step = tickStep(max);
  const ticks = Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);

  const slot = (plot.right - plot.left) / weeks.length;
  const barWidth = slot - 2;
  const y = (value: number) =>
    plot.bottom - (value / ticks[ticks.length - 1]) * (plot.bottom - plot.top);

  const grid = ticks.map(
    (t) =>
      `<path d="M${plot.left} ${y(t)}H${plot.right}" stroke="${theme.grid}"/>` +
      `<text x="${plot.left - 8}" y="${y(t) + 4}" text-anchor="end">${t.toLocaleString("en-US")}</text>`,
  );

  const bars = totals.map((total, i) => {
    if (total === 0) return "";
    const x = plot.left + i * slot + 1;
    const top = y(total);
    const r = Math.min(4, barWidth / 2, plot.bottom - top);
    return (
      `<path fill="${theme.bar}" d="M${x.toFixed(1)} ${plot.bottom}V${(top + r).toFixed(1)}` +
      `q0-${r} ${r}-${r}h${(barWidth - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${plot.bottom}z"/>`
    );
  });

  // Label a month at its first full week; skip the last slots, where the text would overflow.
  const months = weeks.map((week, i) => {
    const label = month(week.contributionDays[0].date);
    const isNew = i > 0 && label !== month(weeks[i - 1].contributionDays[0].date);
    if (!isNew || i > weeks.length - 3) return "";
    return `<text x="${(plot.left + i * slot + 1).toFixed(1)}" y="${plot.bottom + 20}">${label}</text>`;
  });

  const total = totalContributions.toLocaleString("en-US");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title" font-family="system-ui,-apple-system,'Segoe UI',sans-serif">
<title id="title">${total} GitHub contributions in the last year, by week</title>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="8" fill="none" stroke="${theme.border}"/>
<text x="24" y="56" font-size="36" font-weight="600" fill="${theme.ink}">${total}<tspan dx="10" font-size="14" font-weight="400" fill="${theme.muted}">contributions in the last year, by week</tspan></text>
<g font-size="12" fill="${theme.muted}">
${[...grid, ...bars, ...months].filter(Boolean).join("\n")}
</g>
</svg>
`;
}

const login = process.argv[2];
const token = process.env.GITHUB_TOKEN;
if (!login || !token) throw new Error("Usage: GITHUB_TOKEN=... node scripts/stats-card.ts <login>");

const calendar = await fetchCalendar(login, token);
for (const [name, theme] of Object.entries(THEMES)) {
  await writeFile(new URL(`../assets/stats-${name}.svg`, import.meta.url), render(calendar, theme));
}

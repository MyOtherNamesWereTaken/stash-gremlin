// Writes prices.json: poe.ninja's PoE2 prices for the running league, for every copy of Stash Gremlin. That way poe.ninja is
// asked by one job and not by everybody's PC. Runs on GitHub (prices.yml next to it). No keys, no secrets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const API = 'https://poe.ninja/poe2/api/economy';
export const EXCHANGE = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks'];
export const STASH = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueSanctumRelics', 'UniqueTablets', 'PrecursorTablets'];
const finite = v => typeof v === 'number' && Number.isFinite(v), short = v => Number(Number(v).toPrecision(4));

/** One of poe.ninja's answers as rows [name, price in Divine, change over 7 days, daily points]. */
export function rowsOf(data) {
  const names = new Map([...(data?.core?.items ?? []), ...(data?.items ?? [])].map(i => [i.id, i.name])), perDivine = data?.core?.primary === 'divine' ? 1 : data?.core?.rates?.divine;
  if (!finite(perDivine) || !Array.isArray(data?.lines)) return null;
  return data.lines.map(l => {
    const line = l.sparkline ?? l.sparkLine, name = l.name ?? names.get(l.id);
    return typeof name === 'string' && finite(l.primaryValue) && l.primaryValue > 0 ? [name, short(l.primaryValue * perDivine), finite(line?.totalChange) ? short(line.totalChange) : null, (Array.isArray(line?.data) ? line.data : []).filter(finite).map(short)] : null;
  }).filter(Boolean);
}
/** poe.ninja's answer "nothing new since the last time". */
export const SAME = Symbol('same');
/** The whole file. ask(url, known): poe.ninja's answer, or SAME, which only counts when the old file knows this kind. old: the last
 *  file, whose rows stay for a kind that gave no answer. `at` is when the prices last changed, not when the job last looked. */
export async function makeFile({ ask, old = null, now = new Date(), pause = () => {} }) {
  const league = (await ask(`${API}/leagues`, false))?.[0]?.id;
  if (!league) throw new Error('poe.ninja named no league');
  const kinds = [...EXCHANGE, ...STASH], items = [], missing = [], same = old?.league === league ? old : null;
  for (const [k, kind] of kinds.entries()) {
    const at = k < EXCHANGE.length ? 'exchange/current/overview' : 'stash/current/item/overview';
    const was = same?.kinds?.indexOf(kind) ?? -1, known = was >= 0 && !same.missing?.includes(kind);
    let answer = null;
    try { answer = await ask(`${API}/${at}?league=${encodeURIComponent(league)}&type=${kind}`, known); } catch { /* the last ones stay */ }
    const rows = answer === SAME ? null : rowsOf(answer);
    if (rows) for (const [name, ...rest] of rows) items.push([name, k, ...rest]);
    else { if (answer !== SAME) missing.push(kind); if (was >= 0) for (const i of same.items) if (i[1] === was) items.push([i[0], k, ...i.slice(2)]); }
    if (kind === 'Currency' && rows && !rows.some(r => r[0] === 'Divine Orb')) items.push(['Divine Orb', k, 1, null, []]);
    await pause();
  }
  if (missing.length === kinds.length) throw new Error('poe.ninja gave no prices at all');
  const news = !same || JSON.stringify(items) !== JSON.stringify(same.items);
  return { v: 1, at: news ? now.toISOString() : same.at, league, source: 'poe.ninja', kinds, items, ...(missing.length ? { missing } : {}) };
}
const read = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };
/** node prices.mjs <new folder> <old folder>: the new folder is only made when there is something new. */
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1))) {
  const [, , out = 'new', from = 'old'] = process.argv, agent = `StashGremlin-prices/1 (+https://github.com/${process.env.GITHUB_REPOSITORY ?? 'stash-gremlin'})`;
  const old = read(join(from, 'prices.json')), tags = read(join(from, 'etags.json')) ?? {}, next = { ...tags };
  const ask = async (url, known) => {
    const r = await fetch(url, { headers: { 'User-Agent': agent, Accept: 'application/json', ...(known && tags[url] ? { 'If-None-Match': tags[url] } : {}) }, signal: AbortSignal.timeout(20_000) });
    if (r.status === 304) return SAME;
    if (!r.ok) throw new Error(`${r.status}`);
    const data = await r.json(), tag = r.headers.get('etag');
    if (tag) next[url] = tag; else delete next[url];
    return data;
  };
  const file = await makeFile({ ask, old, pause: () => new Promise(r => setTimeout(r, 1500)) }), news = file.at !== old?.at || JSON.stringify(file.missing) !== JSON.stringify(old?.missing);
  if (news) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'prices.json'), JSON.stringify(file)); writeFileSync(join(out, 'etags.json'), JSON.stringify(Object.fromEntries(Object.entries(next).filter(([url]) => url.includes(encodeURIComponent(file.league)))))); }
  console.log(`${file.league}: ${file.items.length} prices from ${file.at}${news ? '' : ', nothing new'}${file.missing ? `, no answer for ${file.missing.join(', ')}` : ''}`);
}

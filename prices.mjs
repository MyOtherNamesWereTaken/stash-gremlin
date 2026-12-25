// Writes prices.json: poe.ninja's PoE2 prices for the running league, once an hour, for every copy of Stash Gremlin. That way
// poe.ninja is asked by one job and not by everybody's PC. Runs on GitHub (prices.yml next to it). No keys, no secrets.
import { readFileSync, writeFileSync } from 'node:fs';

const API = 'https://poe.ninja/poe2/api/economy';
export const EXCHANGE = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium'];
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
/** The whole file. ask(url): poe.ninja's answer. old: the last file, whose rows stay for a kind that gave no answer. */
export async function makeFile({ ask, old = null, now = new Date(), pause = () => {} }) {
  const league = (await ask(`${API}/leagues`))?.[0]?.id;
  if (!league) throw new Error('poe.ninja named no league');
  const kinds = [...EXCHANGE, ...STASH], items = [], missing = [], same = old?.league === league ? old : null;
  for (const [k, kind] of kinds.entries()) {
    const at = k < EXCHANGE.length ? 'exchange/current/overview' : 'stash/current/item/overview';
    let rows = null;
    try { rows = rowsOf(await ask(`${API}/${at}?league=${encodeURIComponent(league)}&type=${kind}`)); } catch { /* the last ones stay */ }
    if (rows) for (const [name, ...rest] of rows) items.push([name, k, ...rest]);
    else { missing.push(kind); const was = same?.kinds?.indexOf(kind) ?? -1; if (was >= 0) for (const i of same.items) if (i[1] === was) items.push([i[0], k, ...i.slice(2)]); }
    if (kind === 'Currency' && rows && !rows.some(r => r[0] === 'Divine Orb')) items.push(['Divine Orb', k, 1, null, []]);
    await pause();
  }
  if (missing.length === kinds.length) throw new Error('poe.ninja gave no prices at all');
  return { v: 1, at: now.toISOString(), league, source: 'poe.ninja', kinds, items, ...(missing.length ? { missing } : {}) };
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1))) {
  const [, , out = 'prices.json', oldPath] = process.argv, agent = `StashGremlin-prices/1 (+https://github.com/${process.env.GITHUB_REPOSITORY ?? 'stash-gremlin'})`;
  const ask = async url => { const r = await fetch(url, { headers: { 'User-Agent': agent, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); };
  let old = null;
  try { old = JSON.parse(readFileSync(oldPath, 'utf8')); } catch { /* the first run has none */ }
  const file = await makeFile({ ask, old, pause: () => new Promise(r => setTimeout(r, 1500)) });
  writeFileSync(out, JSON.stringify(file));
  console.log(`${file.league}: ${file.items.length} prices${file.missing ? `, no answer for ${file.missing.join(', ')}` : ''}`);
}

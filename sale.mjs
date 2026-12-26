// Writes news.json (news.mjs) and sale.json: whether GGG has a stash tab sale running, from its posts on Steam's public news feed (documented by Valve, no key needed).
// Only what a post says: without a clear end date there is none in the file. Runs on GitHub next to prices.mjs. No keys, no secrets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newsIn } from './news.mjs';

/** Both games: the tabs count for both, and the post is sometimes only in one feed. */
export const GAMES = [2694490, 238960];
export const FEED = app => `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${app}&count=100&maxlength=0&feeds=steam_community_announcements`;
const DAY = 86_400_000, MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], ZONES = { PST: -8, PDT: -7, EST: -5, EDT: -4, UTC: 0, GMT: 0, NZST: 12, NZDT: 13 };
const plain = t => String(t ?? '').replace(/\[[^\]]*\]|<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const OLD = 45 * DAY; // sales come every few weeks: an older end only means that a newer post was worded differently
const SALE = /stash\s+(?:tab\s+)?sale/i;

/** The end a post names, in ms, or null: "ends at Jan 12, 2026 4:00 PM PST", "ends at 4PM December 16th PST", "ends at 4pm on Monday, December 18th (PST)". */
export function endOf(text, posted) {
  const said = /stash\s+(?:tab\s+)?sale\s+(?:will\s+)?(?:ends?|runs\s+until|lasts\s+until)\b(.{0,100})/i.exec(plain(text))?.[1];
  if (!said) return null;
  const time = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b/i.exec(said), zone = ZONES[/\b(PST|PDT|EST|EDT|UTC|GMT|NZST|NZDT)\b/i.exec(said)?.[1]?.toUpperCase()];
  const names = MONTHS.join('|'), a = new RegExp(`\\b(${names})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i').exec(said), b = a ? null : new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${names})`, 'i').exec(said);
  const month = MONTHS.indexOf((a?.[1] ?? b?.[2] ?? '').toLowerCase()), day = Number(a?.[2] ?? b?.[1]);
  if (!time || zone === undefined || month < 0 || !(day >= 1 && day <= 31)) return null;
  const year = Number(/\b(20\d{2})\b/.exec(said)?.[1]) || null, hour = (Number(time[1]) % 12) + (time[3].toLowerCase() === 'p' ? 12 : 0);
  const at = y => Date.UTC(y, month, day, hour - zone, Number(time[2] ?? 0)), from = new Date(posted).getUTCFullYear();
  const ends = year ? at(year) : [at(from), at(from + 1)].find(t => t >= posted);
  return ends >= posted && ends <= posted + 14 * DAY ? ends : null; // anything else was read wrong
}
/** posts: [{ title, contents, date (seconds), appid }]. { sale: { title, posted, ends, app } or null, last: when the one before
 *  ended, seen: how many posts name a sale }. */
export function saleIn(posts, now = Date.now()) {
  const found = posts.filter(p => p?.date > 0 && (SALE.test(p.title ?? '') || SALE.test(plain(p.contents)))).map(p => ({ title: plain(p.title).trim().slice(0, 120), app: p.appid, posted: p.date * 1000, ends: endOf(p.contents, p.date * 1000), named: SALE.test(p.title ?? '') })).sort((a, b) => b.posted - a.posted);
  const on = found.find(p => (p.ends ? p.ends > now : p.named && now - p.posted < 3 * DAY)), last = Math.max(0, ...found.map(p => p.ends ?? 0).filter(t => t <= now && now - t < OLD));
  return { sale: on ? { title: on.title, posted: new Date(on.posted).toISOString(), ends: on.ends ? new Date(on.ends).toISOString() : null, app: on.app } : null, last: last ? new Date(last).toISOString() : null, seen: found.length };
}
/** node sale.mjs <new folder> <old folder>. The file is new when something changed, or every six hours, so that the app sees that somebody still looks. */
if (process.argv[1] && import.meta.url.endsWith('sale.mjs') && process.argv[1].endsWith('sale.mjs')) {
  const [, , out = 'new', from = 'old'] = process.argv, now = Date.now();
  const read = name => { try { return JSON.parse(readFileSync(join(from, name), 'utf8')); } catch { return null; } }, old = read('sale.json'), was = read('news.json');
  const posts = [];
  for (const app of GAMES) { const r = await fetch(FEED(app), { headers: { 'User-Agent': `StashGremlin-prices/1 (+https://github.com/${process.env.GITHUB_REPOSITORY ?? 'stash-gremlin'})` }, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`Steam answered ${r.status}`); posts.push(...((await r.json())?.appnews?.newsitems ?? []).map(p => ({ ...p, appid: app }))); }
  if (!posts.length) throw new Error('Steam gave no posts');
  const found = saleIn(posts, now), kept = now - Date.parse(old?.last ?? '') < OLD ? old.last : null, last = found.last ?? kept, same = old && JSON.stringify([old.sale, old.last, old.seen]) === JSON.stringify([found.sale, last, found.seen]);
  if (!same || now - Date.parse(old.at) > 6 * 3_600_000) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'sale.json'), JSON.stringify({ v: 1, at: new Date(now).toISOString(), sale: found.sale, last, seen: found.seen, posts: posts.length, newest: new Date(Math.max(...posts.map(p => p.date)) * 1000).toISOString(), named: posts.filter(p => /sale|stash/i.test(p.title ?? '')).slice(0, 8).map(p => `${new Date(p.date * 1000).toISOString().slice(0, 10)} ${plain(p.title).trim().slice(0, 80)}`) })); }
  // The same posts as a list of news and events (news.mjs), a file of its own by the same rule.
  const news = newsIn(posts, now);
  if (!was || JSON.stringify(was.posts) !== JSON.stringify(news) || now - Date.parse(was.at) > 6 * 3_600_000) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'news.json'), JSON.stringify({ v: 1, at: new Date(now).toISOString(), posts: news })); }
  console.log(`${news.length} posts for the news, ${news.filter(p => p.starts || p.ends).length} with a date`);
  console.log(posts.filter(p => /sale|stash/i.test(p.title ?? '')).slice(0, 12).map(p => `${new Date(p.date * 1000).toISOString().slice(0, 10)} ${p.appid} ${p.title}`).join('\n'));
  console.log(`${posts.length} posts, ${found.seen} about a sale. ${found.sale ? `A sale is on${found.sale.ends ? `, until ${found.sale.ends}` : ', no end named'}` : 'No sale'}. The last one ended ${last ?? 'at an unknown time'}.`);
}

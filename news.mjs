// Writes news.json next to sale.json: titles, dates and links of GGG's newest posts about PoE2 on Steam, nothing of their texts. A post gets a start or
// an end only where it names one with a day, a time and a zone. Nothing is guessed. sale.mjs reads the feed and calls this. No keys, no secrets.
const DAY = 86_400_000, MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], ZONES = { PST: -8, PDT: -7, EST: -5, EDT: -4, UTC: 0, GMT: 0, NZST: 12, NZDT: 13 };
export const APP = 2694490;
/** Every tag ends a line, so a heading can't run into the next sentence. */
const plain = t => String(t ?? '').replace(/\[[^\]]*\]|<[^>]*>|[\r\n]+/g, ' | ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/(?:\s*\|\s*)+/g, ' | ').replace(/\s+/g, ' ');
const T = '(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?m\\.?', Z = '\\(?\\s*(PST|PDT|EST|EDT|UTC|GMT|NZST|NZDT)\\b\\)?', D = `(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?`, W = '(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s+)?';
// "4PM January 13th 2027 PST", "11AM PST on December 26", "4pm on Monday, December 18th (PST)" and "Dec 11, 2026, 11:00 AM PST".
const TIME_FIRST = new RegExp(`\\b${T}\\s*(?:${Z})?,?\\s*(?:on\\s+)?${W}${D}\\s*(?:${Z})?`, 'gi'), DAY_FIRST = new RegExp(`\\b${D},?\\s*(?:at\\s+)?${T}\\s*${Z}`, 'gi');
const LINK = '[\\s:|*]*(?:(?:at|on|is|from|by)[\\s:|*]*)*$', END = new RegExp(`\\b(?:until|till|ends?|ending|end (?:time|date)|through|closes?|expires?)${LINK}`, 'i'), START = new RegExp(`\\b(?:starts?|starting|start (?:time|date)|begins?|beginning|go(?:es)? live|is live|launch(?:es|ing)?|releases?|release|returns?|opens?)${LINK}`, 'i'), ON = /(?:^|[.!?|]\s*)(?:at|on)\s*$/i;

function moment({ h, min, ap, mon, day, year, zone }, posted) {
  const month = MONTHS.indexOf(String(mon).slice(0, 3).toLowerCase()), z = ZONES[String(zone ?? '').toUpperCase()], hour = (Number(h) % 12) + (ap.toLowerCase() === 'p' ? 12 : 0);
  if (z === undefined || month < 0 || !(day >= 1 && day <= 31) || Number(h) > 12) return null;
  const at = y => Date.UTC(y, month, Number(day), hour - z, Number(min ?? 0)), from = new Date(posted).getUTCFullYear();
  const t = year ? at(Number(year)) : [at(from), at(from + 1)].find(x => x >= posted - 30 * DAY);
  return t >= posted - 30 * DAY && t <= posted + 200 * DAY ? t : null; // anything else was read wrong
}
/** { starts, ends } in ms or null: the first start and the last end a post names. */
export function datesIn(text, posted) {
  const said = plain(text), found = [];
  for (const m of said.matchAll(TIME_FIRST)) found.push([m.index, moment({ h: m[1], min: m[2], ap: m[3], zone: m[4] ?? m[8], mon: m[5], day: m[6], year: m[7] }, posted)]);
  for (const m of said.matchAll(DAY_FIRST)) found.push([m.index, moment({ mon: m[1], day: m[2], year: m[3], h: m[4], min: m[5], ap: m[6], zone: m[7] }, posted)]);
  const starts = [], ends = [];
  for (const [at, t] of found) { if (t === null) continue; const before = said.slice(Math.max(0, at - 60), at); if (END.test(before)) ends.push(t); else if (START.test(before) || ON.test(before)) starts.push(t); }
  const s = starts.length ? Math.min(...starts) : null, e = ends.length ? Math.max(...ends) : null;
  return { starts: s, ends: e !== null && s !== null && e <= s ? null : e };
}
const GOOD = /^https:\/\/(?:steamstore-a\.akamaihd\.net|store\.steampowered\.com|steamcommunity\.com)\/[\w./%?=&-]+$/;
const MOST = 25;
/** posts as Steam gives them -> [{ title, url, posted, starts?, ends? }], newest first: the newest ones, and older ones whose date is still to come. */
export function newsIn(posts, now = Date.now()) {
  const iso = t => new Date(t).toISOString(), all = posts.filter(p => p?.appid === APP && p.date > 0 && GOOD.test(p.url ?? '')).sort((a, b) => b.date - a.date);
  return all.map(p => { const posted = p.date * 1000, d = datesIn(p.contents, posted); return { title: plain(p.title).trim().slice(0, 140), url: p.url, posted: iso(posted), ...(d.starts ? { starts: iso(d.starts) } : {}), ...(d.ends ? { ends: iso(d.ends) } : {}) }; })
    .filter((p, i) => p.title && (i < MOST || Date.parse(p.starts ?? 0) > now || Date.parse(p.ends ?? 0) > now));
}

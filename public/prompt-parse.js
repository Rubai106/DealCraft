// DealCraft prompt parser — deterministic, rule-based, no network, no LLM.
// Mirrors server/src/prompt-parse.js — keep in sync.
'use strict';

const BN_DIGITS = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };

function toLatinDigits(s) {
  return String(s).replace(/[০-৯]/g, (d) => BN_DIGITS[d]);
}

// Word boundary that works for Latin and Bengali alike: a keyword must not
// be glued to another letter or digit on either side. (\b is ASCII-only,
// so it would let "রং" match inside "রংধনু" and "paint" match inside
// "painter".) Bengali vowel signs are marks, not letters, so a trailing
// inflection such as "শুক্রবারের" still counts as a word end.
const NOT_WORD = '[\\p{L}\\p{N}]';
function wordRe(alt) {
  return new RegExp('(?<!' + NOT_WORD + ')(?:' + alt + ')(?!' + NOT_WORD + ')', 'iu');
}

// --- Dhaka calendar --------------------------------------------------------
function dhakaParts(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')), weekday: get('weekday') };
}

const WEEKDAY_NUM = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function isoFromParts(y, m, d) {
  const p = (n) => String(n).padStart(2, '0');
  return y + '-' + p(m) + '-' + p(d);
}

function addDaysIso(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return isoFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function dhakaTodayIso() {
  const p = dhakaParts(new Date());
  return isoFromParts(p.year, p.month, p.day);
}

function dhakaWeekdayNum() {
  return WEEKDAY_NUM[dhakaParts(new Date()).weekday];
}

function isRealDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// --- Deadline --------------------------------------------------------------
const MONTHS_EN = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const MONTHS_BN = {
  'জানুয়ারি': 1, 'ফেব্রুয়ারি': 2, 'মার্চ': 3, 'এপ্রিল': 4, 'মে': 5, 'জুন': 6,
  'জুলাই': 7, 'আগস্ট': 8, 'সেপ্টেম্বর': 9, 'অক্টোবর': 10, 'নভেম্বর': 11, 'ডিসেম্বর': 12,
};
const WEEKDAYS = [
  { names: ['sunday', 'sun', 'রবিবার'], num: 0 },
  { names: ['monday', 'mon', 'সোমবার'], num: 1 },
  { names: ['tuesday', 'tue', 'tues', 'মঙ্গলবার'], num: 2 },
  { names: ['wednesday', 'wed', 'বুধবার'], num: 3 },
  { names: ['thursday', 'thu', 'thur', 'thurs', 'বৃহস্পতিবার'], num: 4 },
  { names: ['friday', 'fri', 'শুক্রবার'], num: 5 },
  { names: ['saturday', 'sat', 'শনিবার'], num: 6 },
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Each candidate returns { start, end, iso, text } or null. The earliest
// match in the text wins; ties are broken by the order below (explicit
// dates first, then weekdays, then relative words).
function deadlineCandidates(low, norm, todayIso, todayNum) {
  const out = [];
  const push = (start, end, iso) => {
    if (start < 0 || !iso) return;
    out.push({ start, end, iso, text: norm.slice(start, end).trim() });
  };

  // Explicit dates: "4 Dec", "4 December 2026", "Dec 4", "৪ ডিসেম্বর".
  // A date with no year that already passed rolls to next year.
  const monthAlt = Object.keys(MONTHS_EN).concat(Object.keys(MONTHS_BN)).map(escapeRe).join('|');
  const monthOf = (name) => MONTHS_EN[name.toLowerCase()] || MONTHS_BN[name] || null;
  const dateFromParts = (day, monthName, year) => {
    const m = monthOf(monthName);
    const d = Number(day);
    if (!m || !isRealDate(year || 2000, m, d)) return null;
    const y = year || Number(todayIso.slice(0, 4));
    let iso = isoFromParts(y, m, d);
    if (!year && iso < todayIso) iso = isoFromParts(y + 1, m, d);
    return iso;
  };
  let m = wordRe('(?:by\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s*(' + monthAlt + ')(?:\\s*,?\\s*(\\d{4}))?').exec(low);
  if (m) push(m.index, m.index + m[0].length, dateFromParts(m[1], m[2], m[3] ? Number(m[3]) : null));
  m = wordRe('(?:by\\s+)?(' + monthAlt + ')\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?').exec(low);
  if (m) push(m.index, m.index + m[0].length, dateFromParts(m[2], m[1], m[3] ? Number(m[3]) : null));
  // Numeric dates: "12/12" or "12-12" (day/month, this year unless it
  // already passed). An impossible date ("31/11", "31 Nov") parses to
  // nothing — the text is left alone and the missing-deadline question
  // asks, instead of a dangling connector being stripped.
  m = wordRe('(?:by\\s+)?(\\d{1,2})\\s*[/\\-]\\s*(\\d{1,2})(?:\\s*[/\\-]\\s*(\\d{4}))?').exec(low);
  if (m) {
    const d = Number(m[1]); const mo = Number(m[2]);
    const y = m[3] ? Number(m[3]) : Number(todayIso.slice(0, 4));
    if (isRealDate(y, mo, d)) {
      let iso = isoFromParts(y, mo, d);
      if (!m[3] && iso < todayIso) iso = isoFromParts(y + 1, mo, d);
      push(m.index, m.index + m[0].length, iso);
    }
  }

  // "last Friday" / "গত শুক্রবার" — the most recent PAST weekday, never
  // today and never next week (if today is Friday, "last Friday" is
  // seven days ago). "by last friday" used to match the plain weekday
  // branch and give next Friday while leaving "by last" in the scope.
  // NOTE (STOPPED, 2026-11-29): the plain weekday branch still resolves
  // "by Sunday" on a Sunday to TODAY, not next Sunday — the reviewer
  // asked for +7, but the passing assertions pin the %7 rule
  // (run-demo.mjs tvP1 "by Friday" -> tvFriday, tvP4 "by Sunday" ->
  // tvSunday, tvP11a Bangla Friday -> tvFriday, all via tvNextWeekday
  // (num - today + 7) % 7). Changing it would break tvP4 on Sundays
  // and tvP1/tvP11a on Fridays. Left as-is; needs the coordinator.
  const wdAlt = WEEKDAYS.flatMap((w) => w.names).map(escapeRe).join('|');
  // A Bangla weekday may carry a trailing inflection — "শুক্রবারে"
  // (on Friday), "শুক্রবারের" (Friday's), "শুক্রবারের মধ্যে" (by
  // Friday). The suffix is part of the deadline span: leaving it
  // behind garbled the scope ("আগামী সপ্তাহে" left a dangling ে).
  const wdSuffix = '(?:ের|এর|র|ে)?(?:\\s*মধ্যে)?';
  m = wordRe('(?:by\\s+)?(?:last\\s+|গত\\s*)(' + wdAlt + ')' + wdSuffix).exec(low);
  if (m) {
    const wd = WEEKDAYS.find((w) => w.names.some((n) => n.toLowerCase() === m[1].toLowerCase()));
    if (wd) push(m.index, m.index + m[0].length, addDaysIso(todayIso, -(((todayNum - wd.num + 7) % 7) || 7)));
  }

  // "next Friday" / "আগামী শুক্রবার" — the Friday of NEXT week: the
  // plain next occurrence plus 7 days. The span covers "next" so it
  // does not dangle in the scope ("paint room 18000 next Friday"
  // used to leave "next" behind and give this Friday).
  m = wordRe('(?:by\\s+)?(?:next\\s+|আগামী\\s*)(' + wdAlt + ')' + wdSuffix).exec(low);
  if (m) {
    const wd = WEEKDAYS.find((w) => w.names.some((n) => n.toLowerCase() === m[1].toLowerCase()));
    if (wd) push(m.index, m.index + m[0].length, addDaysIso(todayIso, ((wd.num - todayNum + 7) % 7) + 7));
  }

  // Weekdays: "Friday", "by Friday", "শুক্রবার" — the next occurrence
  // from today (today itself when the prompt names today's weekday).
  // A trailing "ের মধ্যে" / "এর মধ্যে" / "র মধ্যে" ("by Friday",
  // "within Friday") is part of the deadline span: leaving it behind
  // garbled the scope ("শুক্রবারের মধ্যে" left "ের মধ্যে" in it).
  m = wordRe('(?:by\\s+)?(' + wdAlt + ')' + wdSuffix).exec(low);
  if (m) {
    const wd = WEEKDAYS.find((w) => w.names.some((n) => n.toLowerCase() === m[1].toLowerCase()));
    if (wd) push(m.index, m.index + m[0].length, addDaysIso(todayIso, (wd.num - todayNum + 7) % 7));
  }

  // Relative words and phrases. A leading "by" is part of the span
  // ONLY when a date actually parsed ("by tomorrow" -> the span is
  // "by tomorrow"); an unparsed date keeps its connector in the scope
  // and the missing-deadline question asks instead.
  const rel = [
    { re: wordRe('(?:by\\s+)?next\\s+week|আগামী\\s*সপ্তাহে?'), days: 7 },
    { re: wordRe('(?:by\\s+)?(?:within\\s+)?(?:a|one)\\s+week|এক\\s*সপ্তাহের?\\s*মধ্যে'), days: 7 },
    { re: wordRe('(?:by\\s+)?(?:in|within)\\s+(\\d+)\\s+days?|(\\d+)\\s*দিনের?\\s*মধ্যে|(\\d+)\\s*দিনে'), days: null },
    { re: wordRe('(?:by\\s+)?day\\s+after\\s+tomorrow|পরশু'), days: 2 },
    { re: wordRe('(?:by\\s+)?tomorrow|আগামীকাল|কাল'), days: 1 },
    { re: wordRe('(?:by\\s+)?today|আজ'), days: 0 },
  ];
  for (const r of rel) {
    const hit = r.re.exec(low);
    if (!hit) continue;
    let days = r.days;
    if (days == null) days = Number(hit[1] || hit[2] || hit[3]);
    if (!Number.isFinite(days)) continue;
    push(hit.index, hit.index + hit[0].length, addDaysIso(todayIso, days));
    break; // first relative pattern that matches wins (longest phrases first)
  }

  return out;
}

// --- Trade -----------------------------------------------------------------
// Specific keywords first. A bare "mistri"/"মিস্ত্রি" on its own says
// nothing about the trade (a mistri can be any trade), so it must NOT
// default to ELECTRICIAN — trade stays null and the chat asks "Which
// trade?" (server/src/prompt-parse.js mirrors this rule).
const TRADE_KEYWORDS = [
  { trade: 'ELECTRICIAN', words: ['ইলেকট্রিশিয়ান', 'ইলেকট্রিক মিস্ত্রি', 'ইলেকট্রিক মিস্ত্রী', 'ইলেকট্রিকের', 'ইলেকট্রিক', 'electric mistri', 'electrician', 'electricians', 'electrical', 'rewiring', 'rewire', 'wiring', 'রিওয়্যারিং', 'ওয়্যারিং', 'ওয়ারিং', 'বিদ্যুতের', 'বিদ্যুৎ', 'switch', 'socket', 'ফ্যান', 'fan', 'সুইচ', 'light', 'bulb', 'লাইট'] },
  { trade: 'PAINTER', words: ['পেইন্টার', 'পেইন্ট', 'রং', 'রঙ', 'painter', 'painters', 'painting', 'paint', 'repaint', 'repainting'] },
  { trade: 'PLUMBER', words: ['প্লাম্বার', 'প্লাম্বিং', 'plumber', 'plumbers', 'plumbing', 'পাইপ', 'pipe', 'ট্যাপ', 'tap', 'লিক', 'leak', 'drain', 'faucet'] },
];

// Negation: a trade word the user explicitly rules out ("not
// electrical", "no plumbing", "ইলেকট্রিক ছাড়া") must not count.
// The check stays inside the word's own comma-clause — "পেইন্ট না,
// প্লাম্বিং" negates paint, not plumbing — and looks at most two
// words back ("don't need electrical") or the word right after
// (Bangla postpositions: "ইলেকট্রিক ছাড়া", "ইলেকট্রিক না").
const NEG_BEFORE = ['not', 'no', 'without', "don't", 'never', 'না'];
const NEG_AFTER = ['ছাড়া', 'ব্যতীত', 'না', 'নয়'];
function isNegated(low, start, end) {
  const beforeClause = low.slice(0, start).split(/[,;।]/).pop() || '';
  const beforeWords = beforeClause.split(/[\s]+/).filter(Boolean).slice(-2);
  if (beforeWords.some((w) => NEG_BEFORE.includes(w.toLowerCase()))) return true;
  const afterClause = (low.slice(end).split(/[,;।]/)[0] || '').trimStart();
  const afterWord = afterClause.split(/[\s]+/).filter(Boolean)[0];
  if (afterWord && NEG_AFTER.includes(afterWord.toLowerCase())) return true;
  return false;
}

// All distinct trades mentioned (negated hits excluded). One trade:
// that trade, earliest hit (the old behaviour). Two or more: null —
// the chat asks the user to choose ("Which trade — electrician,
// painter, or plumber?") instead of silently picking one
// ("bathroom paint and pipe fix" used to come back PAINTER).
function tradeMatch(low) {
  const byTrade = {};
  for (const t of TRADE_KEYWORDS) {
    for (const w of t.words) {
      const re = wordReG(escapeRe(w));
      let hit;
      while ((hit = re.exec(low)) !== null) {
        if (isNegated(low, hit.index, hit.index + hit[0].length)) continue;
        (byTrade[t.trade] = byTrade[t.trade] || []).push({ start: hit.index, end: hit.index + hit[0].length, word: w });
      }
    }
  }
  const trades = Object.keys(byTrade);
  if (trades.length !== 1) return null;
  const hits = byTrade[trades[0]].sort((a, b) => a.start - b.start);
  return { trade: trades[0], start: hits[0].start, end: hits[0].end, word: hits[0].word };
}

// Every occurrence of the matched trade word, not just the first: the
// description used to keep a second "rewiring" behind ("2 bedroom flat,
// rewiring again"), which read as a garbled scope.
function tradeOccurrences(low, word) {
  if (!word) return [];
  const re = new RegExp('(?<!' + NOT_WORD + ')(?:' + escapeRe(word) + ')(?!' + NOT_WORD + ')', 'igu');
  const out = [];
  let hit;
  while ((hit = re.exec(low)) !== null) {
    // A Bangla suffix glued to the trade stem ("পেইন্টের") belongs to the
    // same word: mask it with the stem so no dangling "ের" is left behind.
    let end = hit.index + hit[0].length;
    while (end < low.length && /[\u0980-\u09FF]/.test(low[end])) end++;
    out.push({ start: hit.index, end });
  }
  return out;
}

// --- Price -----------------------------------------------------------------
const CURRENCY = '(?:৳|টাকা|taka|bdt|tk)';
const MULTIPLIERS = { 'হাজার': 1000, 'লাখ': 100000, 'লক্ষ': 100000, 'k': 1000 };

function wordReG(alt) {
  return new RegExp('(?<!' + NOT_WORD + ')(?:' + alt + ')(?!' + NOT_WORD + ')', 'giu');
}

// Amounts that are an advance, not the price: a number next to
// "advance"/"অগ্রিম" in either order ("5000 advance", "advance 5000",
// "অগ্রিম ৫০০০"), with an optional currency word. Those numbers must
// never be read as the price, and are masked out of the scope and the
// description like the price is — "18000 taka 5000 advance" used to
// give price 5000 and leave the scope as "electrician 18000 advance".
function advanceSpans(text) {
  const out = [];
  const re = wordReG('(?:([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*' + CURRENCY + '?\\s*(?:advance|অগ্রিম)|(?:advance|অগ্রিম)\\s*:?\\s*(?:of\\s+)?' + CURRENCY + '?\\s*([0-9][0-9,]*(?:\\.[0-9]+)?))');
  let hit;
  while ((hit = re.exec(text)) !== null) {
    out.push({ start: hit.index, end: hit.index + hit[0].length });
  }
  return out;
}

// Phone numbers are never a price: a run of 10+ digits, or a
// Bangladeshi mobile in +880 / 880 / 01 form. ("electrician rewiring
// 01700000001" used to give ৳1,700,000,001.) Phone spans are also
// masked out of the scope and the description — a phone number is
// not part of the job.
function phoneSpans(text) {
  const out = [];
  const re = /\+?8801[3-9][0-9]{8}|01[3-9][0-9]{8}|[0-9]{10,}/g;
  let hit;
  while ((hit = re.exec(text)) !== null) out.push({ start: hit.index, end: hit.index + hit[0].length });
  return out;
}

// Area / unit values are never a price: a number followed by a unit
// ("1200 sqft" used to give ৳1,200). The span covers number + unit;
// the caller excludes it from the price only — the size stays in the
// scope, it is part of the job.
const UNIT_WORDS = 'sq\\s*\\.?\\s*ft|sqft|sq\\s*\\.?\\s*m|sqm|m2|m²|ft2|square\\s+feet|square\\s+foot|sq\\s+yards?|sqyd|kanal|katha|bigha|decimal|শতক|স্কয়ার\\s*ফুট|বর্গ\\s*ফুট';
function unitSpans(text) {
  const out = [];
  const re = new RegExp('([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(?:' + UNIT_WORDS + ')', 'giu');
  let hit;
  while ((hit = re.exec(text)) !== null) out.push({ start: hit.index, end: hit.index + hit[0].length });
  return out;
}

// The price is the number next to a currency word or a multiplier that
// is NOT an advance amount — "electrician 18000 taka 5000 advance by
// Friday" gives 18000, not 5000 (the old code matched "taka 5000"
// first). Multipliers: "12 হাজার টাকা" -> 12000, "18k" -> 18000,
// "লাখ"/"লক্ষ" -> x100000. A phone number or an area value is never a
// price either. If several plausible numbers remain, do not guess:
// the price comes back null and the chat asks for it separately.
// Earliest marked candidate wins when exactly one remains; the bare
// fallback (a single number >= 100) excludes advance amounts too.
function priceMatch(masked, excl) {
  const inExcl = (s, e) => excl.some((a) => s < a.end && e > a.start);
  const numPat = '([0-9][0-9,]*(?:\\.[0-9]+)?)';
  const multPat = '(?:\\s*(হাজার|লাখ|লক্ষ|k))?';
  const rawNum = (s) => Number(String(s).replace(/,/g, ''));
  const marked = [];
  // Number first: "18000 taka", "12 হাজার টাকা", "18k".
  let re = wordReG(numPat + multPat + '(?:\\s*(৳|টাকা|taka|bdt|tk))?');
  let hit;
  while ((hit = re.exec(masked)) !== null) {
    if (hit[2] == null && hit[3] == null) continue; // no marker: bare number, handled below
    const mult = hit[2] ? MULTIPLIERS[hit[2].toLowerCase()] : 1;
    marked.push({ value: Math.round(rawNum(hit[1]) * mult), start: hit.index, end: hit.index + hit[0].length, numStart: hit.index, numEnd: hit.index + hit[1].length });
  }
  // Currency first: "৳18000", "টাকা ১৮০০০".
  re = wordReG('(?:৳|টাকা|taka|bdt|tk)\\s*' + numPat + multPat);
  while ((hit = re.exec(masked)) !== null) {
    const mult = hit[2] ? MULTIPLIERS[hit[2].toLowerCase()] : 1;
    const numStart = hit.index + hit[0].indexOf(hit[1]);
    marked.push({ value: Math.round(rawNum(hit[1]) * mult), start: hit.index, end: hit.index + hit[0].length, numStart, numEnd: numStart + hit[1].length });
  }
  marked.sort((a, b) => a.start - b.start);
  // The two marked loops can find the same number twice ("৳18000
  // টাকা" is one price, not two) — dedupe on the number span.
  const seenNum = new Set();
  const liveMarked = marked.filter((c) => {
    if (inExcl(c.numStart, c.numEnd)) return false;
    const key = c.numStart + ':' + c.numEnd;
    if (seenNum.has(key)) return false;
    seenNum.add(key);
    return true;
  });
  if (liveMarked.length === 1) {
    const c = liveMarked[0];
    return { value: c.value, start: c.start, end: c.end };
  }
  if (liveMarked.length > 1) return null; // several marked prices: ask, do not guess
  // Bare number: a single number of 100 or more ("2 bedroom" must never
  // win over the price). Deadline spans are already masked out, so a
  // "4 Dec" can never be read as a price. Several bare numbers: ask.
  const bareNums = [];
  const bare = /[0-9][0-9,]*(?:\.[0-9]+)?/g;
  while ((hit = bare.exec(masked)) !== null) {
    const v = toNumber(hit[0]);
    if (v >= 100 && !inExcl(hit.index, hit.index + hit[0].length)) {
      bareNums.push({ value: v, start: hit.index, end: hit.index + hit[0].length });
    }
  }
  if (bareNums.length === 1) return bareNums[0];
  return null;
}

function toNumber(s) {
  return Math.round(Number(String(s).replace(/,/g, '')));
}

// --- Description -----------------------------------------------------------
function cleanDescription(norm, spans) {
  let masked = norm;
  // Mask spans from the end so earlier indices stay valid.
  const ordered = spans.filter(Boolean).slice().sort((a, b) => b.start - a.start);
  for (const s of ordered) {
    masked = masked.slice(0, s.start) + ' '.repeat(Math.max(0, s.end - s.start)) + masked.slice(s.end);
  }
  let desc = masked.replace(/\s+/g, ' ').trim();
  // Filler words ("need", "লাগবে", "দরকার") carry no scope — drop them
  // wherever they sit, then tidy the punctuation they leave behind.
  desc = desc.replace(/(?<![\p{L}\p{N}])(need|please|দরকার|চাই|লাগবে|a|an)(?![\p{L}\p{N}])/giu, ' ');
  desc = desc.replace(/,\s*,/g, ',').replace(/\s+,/g, ',');
  desc = desc.replace(/^[,.;:\-–—\s]+|[,.;:\-–—\s]+$/g, '').trim();
  desc = desc.replace(/\s+/g, ' ');
  return desc;
}

// --- Scope tidy (final polish 2026-11-29) ------------------------------------
// scope is the CANONICAL stored work description: the exact string the
// review screen shows is the string the server saves. After the price,
// deadline, advance and phone spans are masked it can still carry debris:
//  - a trailing connector ("2 electricians for" -> "2 electricians"),
//  - a negated trade clause ("not a plumber, painter" -> "painter"),
//  - a leading "call" left behind when a phone number was masked.
// Quantities, bedroom counts and areas are never touched.
const TRADE_ALT = TRADE_KEYWORDS.reduce((a, t) => a.concat(t.words), []).map(escapeRe).sort((x, y) => y.length - x.length).join('|');
const NEG_CLAUSE_RE = new RegExp('(?<![\\p{L}\\p{N}])(?:not|no|without|never|don\'t)\\s+(?:(?:a|an|the)\\s+)?(?:' + TRADE_ALT + ')(?![\\p{L}\\p{N}])\\s*[,;]?', 'giu');
const NEG_AFTER_RE = new RegExp('(?:' + TRADE_ALT + ')\\s+(?:ছাড়া|ব্যতীত|না|নয়)(?![\\p{L}\\p{N}])\\s*[,;]?', 'giu');
function tidyScope(scope, hadPhone) {
  let s = String(scope || '');
  s = s.replace(NEG_CLAUSE_RE, ' ').replace(NEG_AFTER_RE, ' ');
  if (hadPhone) s = s.replace(/^\s*(?:call|phone|contact|ring|ফোন|কল)(?![\p{L}\p{N}])\s*/iu, '');
  for (let i = 0; i < 3; i++) {
    s = s.replace(/[\s,;:]+$/u, '').replace(/\s+(?:for|at|of|in|on|by|to|with|within|and|or|the|জন্য|এর)$/iu, '');
  }
  s = s.replace(/^[\s,;:]+/u, '').replace(/\s+/g, ' ').trim();
  return s;
}

// --- Entry point -----------------------------------------------------------
function parsePrompt(text) {
  const raw = text == null ? '' : String(text);
  const norm = toLatinDigits(raw);
  const low = norm.toLowerCase();
  const todayIso = dhakaTodayIso();
  const todayNum = dhakaWeekdayNum();

  const cands = deadlineCandidates(low, norm, todayIso, todayNum);
  cands.sort((a, b) => a.start - b.start);
  const deadline = cands.length ? cands[0] : null;

  // Price is matched on text with the deadline span blanked out.
  // Advance amounts are computed on the same masked text and excluded
  // from the price — and masked out of the scope/description too.
  // Phone numbers and area values are excluded from the price the
  // same way; phone spans are masked out of the scope/description
  // too, while area spans stay in the scope (the size is part of
  // the job).
  let masked = low;
  if (deadline) masked = masked.slice(0, deadline.start) + ' '.repeat(deadline.end - deadline.start) + masked.slice(deadline.end);
  const adv = advanceSpans(masked);
  const phone = phoneSpans(masked);
  const unit = unitSpans(masked);
  const price = priceMatch(masked, [...adv, ...phone, ...unit]);
  const trade = tradeMatch(low);

  const missing = [];
  if (!trade) missing.push('trade');
  if (!price) missing.push('price');
  if (!deadline) missing.push('deadline');

  // description is the historical field and stays byte-for-byte what it
  // was (existing assertions pin "2 bedroom flat" for the canonical
  // line): trade keyword (every occurrence), price and deadline masked
  // out. scope is the same line minus only the recognised price and
  // deadline — the brief's scope ("2 bedroom flat rewiring") — and is
  // what the chips and the job-scope field show.
  // A trade word that is the object of "করতে" ("to do") is the sentence's
  // action, not a redundant tag: "ঘর রং করতে হবে" keeps its "রং" in the
  // description. Every other occurrence is masked as before.
  const tradeSpans = tradeOccurrences(low, trade ? trade.word : null).filter(function (s) {
    return !/^\s*করতে(?![\p{L}\p{N}])/u.test(low.slice(s.end));
  });
  const description = cleanDescription(norm, [...tradeSpans, price, deadline, ...adv, ...phone]);
  const scope = tidyScope(cleanDescription(norm, [price, deadline, ...adv, ...phone]), phone.length > 0);

  return {
    trade: trade ? trade.trade : null,
    price: price ? price.value : null,
    deadline: deadline ? deadline.iso : null,
    deadlineText: deadline ? deadline.text : null,
    description,
    scope,
    missing,
  };
}

window.DealCraftPrompt = { parsePrompt };

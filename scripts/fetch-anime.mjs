// Pull a local anime card pool: AniList favourites for rank and series,
// Bangumi for simplified Chinese names. Bios are not stored.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { ANIME_CHARACTERS } from '../src/data/anime.js';

const TARGET = 4716;
const UA = '100bcards-local/0.1 (personal card pool research)';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function anilist(page) {
  const query = `query ($page: Int) {
    Page(page: $page, perPage: 50) {
      pageInfo { hasNextPage }
      characters(sort: FAVOURITES_DESC) {
        id
        favourites
        gender
        age
        name { full native }
        image { large }
        media(perPage: 1, sort: POPULARITY_DESC, type: ANIME) {
          nodes { isAdult title { romaji english native } }
        }
      }
    }
  }`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { page } }),
    });
    if (response.status === 429) {
      await sleep(Number(response.headers.get('retry-after') || 8) * 1000);
      continue;
    }
    if (!response.ok) throw new Error(`AniList ${response.status}`);
    const payload = await response.json();
    if (payload.errors) throw new Error(payload.errors.map(error => error.message).join('; '));
    return payload.data.Page;
  }
  throw new Error('AniList rate limit');
}

async function bangumi(url, options = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(url, {
      ...options,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    if (response.status === 429 || response.status >= 500) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Bangumi ${response.status} ${url}`);
    return response.json();
  }
  throw new Error(`Bangumi failed ${url}`);
}

const norm = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s·•・.\-]/g, '');

function namesOf(item) {
  const names = [item.name];
  for (const row of item.infobox || []) {
    if (row.key === '简体中文名' && typeof row.value === 'string') names.push(row.value);
    if (row.key === '别名' && Array.isArray(row.value)) {
      for (const alias of row.value) if (alias?.v) names.push(alias.v);
    }
  }
  return names;
}

function pickBangumi(results, character) {
  const native = norm(character.native);
  const full = norm(character.full);
  let best = null;
  let bestScore = 0;
  for (const item of results || []) {
    if (item.nsfw) continue;
    let score = 0;
    for (const name of namesOf(item)) {
      const key = norm(name);
      if (!key) continue;
      if (key === native || key === full) score = Math.max(score, 5);
      else if (native && (key.includes(native) || native.includes(key)) && Math.min(key.length, native.length) >= 2) score = Math.max(score, 3);
    }
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return bestScore >= 3 ? best : null;
}

function chineseName(item, fallback) {
  const row = (item?.infobox || []).find(entry => entry.key === '简体中文名');
  if (typeof row?.value === 'string' && row.value.trim()) return row.value.trim();
  if (item?.name && /[\u4e00-\u9fff]/.test(item.name)) return item.name;
  if (/[\u4e00-\u9fff]/.test(fallback)) return fallback;
  return fallback;
}

function sexOf(anilistGender, item) {
  const boxed = (item?.infobox || []).find(entry => entry.key === '性别');
  const raw = `${item?.gender || ''} ${typeof boxed?.value === 'string' ? boxed.value : ''} ${anilistGender || ''}`.toLowerCase();
  if (/female|女/.test(raw) && !/male|男/.test(raw.replace(/female/g, ''))) return '女';
  if (/^female|女/.test(raw) || raw.includes('female') || raw.includes('女')) return '女';
  if (raw.includes('male') || raw.includes('男')) return '男';
  return '其他';
}

function parseAge(age) {
  const match = String(age || '').match(/\d+/);
  if (!match) return null;
  const years = Number(match[0]);
  return years > 0 && years < 200 ? years : null;
}

function seriesPieces(title) {
  const pieces = new Set();
  for (const chunk of (title?.native || '').match(/[\u3040-\u30ff\u4e00-\u9fff]{2,8}/g) || []) pieces.add(norm(chunk));
  for (const word of `${title?.english || ''} ${title?.romaji || ''}`.toLowerCase().match(/[a-z0-9]{4,}/g) || []) pieces.add(word);
  return pieces;
}
function seriesOverlap(subjects, title) {
  const pieces = seriesPieces(title);
  if (!pieces.size) return 0;
  let best = 0;
  for (const subject of subjects || []) {
    const hay = norm(`${subject.name || ''} ${subject.name_cn || ''}`);
    let hits = 0;
    for (const piece of pieces) if (hay.includes(piece)) hits++;
    if (hits > best) best = hits;
  }
  return best;
}
function pickSeries(subjects, anilistTitle, trust) {
  const fromAni = anilistTitle?.english || anilistTitle?.romaji || anilistTitle?.native || '未知作品';
  const list = Array.isArray(subjects) ? subjects : [];
  const pieces = seriesPieces(anilistTitle);
  const scored = list.map(subject => {
    const hay = norm(`${subject.name || ''} ${subject.name_cn || ''}`);
    let hits = 0;
    for (const piece of pieces) if (hay.includes(piece)) hits++;
    return { subject, hits };
  });
  const matched = scored.filter(item => item.hits > 0).map(item => item.subject);
  const pool = matched.length ? matched : trust ? list.filter(subject => subject.type === 2).concat(list) : [];
  const chosen = pool.find(subject => subject.staff === '主角')
    || pool.find(subject => subject.staff === '配角')
    || pool[0];
  if (!chosen) return { series: fromAni, part: '角色', trusted: false };
  return {
    series: chosen.name_cn || chosen.name || fromAni,
    part: chosen.staff || '角色',
    trusted: true,
  };
}

async function subjectsOf(id) {
  try { return await bangumi(`https://api.bgm.tv/v0/characters/${id}/subjects`); }
  catch (error) {
    console.warn('subjects fail', id, error.message);
    return null;
  }
}
async function enrich(character) {
  const keyword = character.native || character.full;
  let match = null;
  let subjects = null;
  let exactCount = 0;
  try {
    const found = await bangumi('https://api.bgm.tv/v0/search/characters', {
      method: 'POST',
      body: JSON.stringify({ keyword, filter: { nsfw: false } }),
    });
    const exact = (found?.data || []).filter(item => !item.nsfw && namesOf(item).some(name => {
      const key = norm(name);
      return key && (key === norm(character.native) || key === norm(character.full));
    })).slice(0, 3);
    exactCount = exact.length;
    let bestOverlap = -1;
    for (const item of exact) {
      const linked = await subjectsOf(item.id);
      const overlap = seriesOverlap(linked, character.title);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        match = item;
        subjects = linked;
      }
    }
    if (!match) match = pickBangumi(found?.data, character);
  } catch (error) {
    console.warn('search fail', character.full, error.message);
  }
  if (match?.id && !subjects) subjects = await subjectsOf(match.id);
  const overlap = seriesOverlap(subjects, character.title);
  const series = pickSeries(subjects, character.title, overlap > 0 || exactCount === 1);
  const sex = sexOf(character.gender, match);
  const fallbackName = character.native && /[\u4e00-\u9fff\u3040-\u30ff]/.test(character.native) ? character.native : character.full;
  return {
    id: character.id,
    name: chineseName(series.trusted ? match : null, fallbackName),
    latin: character.full,
    series: series.series,
    part: series.part,
    female: sex === '女',
    sex,
    age: parseAge(character.age),
    favourites: character.favourites,
    image: character.image,
  };
}

const raw = [];
const seen = new Set();
let page = 1;
let hasNext = true;
while (raw.length < TARGET && hasNext && page < 101) {
  const result = await anilist(page);
  hasNext = result.pageInfo.hasNextPage;
  for (const character of result.characters) {
    const media = character.media?.nodes?.[0];
    if (!media || media.isAdult || seen.has(character.id) || !character.image?.large) continue;
    seen.add(character.id);
    raw.push({
      id: character.id,
      favourites: character.favourites,
      gender: character.gender,
      age: character.age,
      full: character.name.full,
      native: character.name.native,
      image: character.image.large,
      title: media.title,
    });
    if (raw.length >= TARGET) break;
  }
  console.log(`anilist page ${page}: ${raw.length}`);
  page += 1;
  await sleep(700);
}

const existing = new Map(ANIME_CHARACTERS.map(card => [card.id, card]));
const cacheFile = new URL('./.anime-enrich-cache.json', import.meta.url);
const cached = existsSync(cacheFile) ? new Map(JSON.parse(readFileSync(cacheFile, 'utf8')).map(card => [card.id, card])) : new Map();
const pending = raw.filter(character => !existing.has(character.id) && !cached.has(character.id));
console.log(`enriching ${pending.length} new of ${raw.length}; reusing ${raw.length - pending.length}`);
const workers = 4;
let cursor = 0;
let finished = 0;
async function worker() {
  while (cursor < pending.length) {
    const index = cursor++;
    const card = await enrich(pending[index]);
    cached.set(card.id, card);
    finished += 1;
    if (finished % 25 === 0) {
      writeFileSync(cacheFile, JSON.stringify([...cached.values()]));
      console.log(`enriched ${finished}/${pending.length} ${card.name}`);
    }
    await sleep(160);
  }
}
await Promise.all(Array.from({ length: workers }, () => worker()));
const cards = raw.map(character => existing.get(character.id) || cached.get(character.id));
if (cards.some(card => !card)) throw new Error('missing enriched card');

// Rarity follows the popularity rank: the top 40 are UR, then 80 SSR, 160 SR, 240 R.
// The bands stay absolute so cards already in players' collections keep their rarity
// when the pool grows; the added cards are the less popular tail and land in N.
const tiers = cards.map((_, index) => index < 40 ? 4 : index < 120 ? 3 : index < 280 ? 2 : index < 520 ? 1 : 0);
const lines = cards.map((card, index) => {
  const record = { ...card, tier: tiers[index] };
  return JSON.stringify(record);
});
const source = `// Local card pool. Names and series from Bangumi; rank, favourites and images from AniList.\n// Character descriptions are not copied. Images stay as remote URLs.\nexport const ANIME_CHARACTERS = [\n${lines.join(',\n')}\n];\n`;
writeFileSync(new URL('../src/data/anime.js', import.meta.url), source);
if (existsSync(cacheFile)) unlinkSync(cacheFile);
const named = cards.filter(card => card.name !== card.latin).length;
console.log(`wrote ${cards.length} cards, ${named} with a distinct display name`);

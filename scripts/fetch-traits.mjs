// Attach Bangumi infobox lines (height, birthday, hair when present) to the local pool.
// Character descriptions are not copied.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ANIME_CHARACTERS } from '../src/data/anime.js';

const UA = '100bcards-local/0.1 (personal card pool research)';
const KEEP = ['发色', '瞳色', '发长', '身高', '体重', '生日', '血型', '星座', '学年', '特技'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const norm = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s·•・.\-]/g, '');
const cacheFile = new URL('./.anime-facts-cache.json', import.meta.url);
const outFile = new URL('../src/data/anime-facts.js', import.meta.url);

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
function factsOf(item) {
  const found = new Map();
  for (const row of item?.infobox || []) {
    if (!KEEP.includes(row.key) || typeof row.value !== 'string') continue;
    const value = row.value.trim();
    if (!value || value.length > 24) continue;
    found.set(row.key, value);
  }
  return KEEP.filter(key => found.has(key)).map(key => [key, found.get(key)]);
}
function exactItems(results, card) {
  const wanted = new Set([norm(card.name), norm(card.latin)].filter(Boolean));
  return (results || []).filter(item => !item.nsfw && namesOf(item).some(name => wanted.has(norm(name)))).slice(0, 4);
}
function seriesHit(subjects, series) {
  const chunks = (series || '').match(/[\u4e00-\u9fffA-Za-z0-9]{2,}/g) || [];
  let best = 0;
  for (const subject of subjects || []) {
    const hay = norm(`${subject.name_cn || ''} ${subject.name || ''}`);
    let hits = 0;
    for (const chunk of chunks) if (hay.includes(norm(chunk))) hits++;
    if (hits > best) best = hits;
  }
  return best;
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
      await sleep(1200 * (attempt + 1));
      continue;
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Bangumi ${response.status}`);
    return response.json();
  }
  throw new Error(`Bangumi failed ${url}`);
}
function writeFacts(map) {
  const lines = [...map.entries()]
    .filter(([, facts]) => facts.length)
    .sort((a, b) => a[0] - b[0])
    .map(([id, facts]) => `  ${id}:${JSON.stringify(facts)}`);
  writeFileSync(outFile, `// Appearance and profile lines from Bangumi character infoboxes.\n// Bios are not stored. Missing characters simply have no entry.\nexport const ANIME_FACTS = {\n${lines.join(',\n')}\n};\n`);
}

const cached = existsSync(cacheFile) ? new Map(JSON.parse(readFileSync(cacheFile, 'utf8'))) : new Map();
const pending = ANIME_CHARACTERS.filter(card => !cached.has(card.id));
console.log(`traits: ${pending.length} to look up, ${cached.size} cached`);

let cursor = 0;
let finished = 0;
async function lookup(card) {
  const found = await bangumi('https://api.bgm.tv/v0/search/characters', {
    method: 'POST',
    body: JSON.stringify({ keyword: card.name, filter: { nsfw: false } }),
  });
  const exact = exactItems(found?.data, card);
  if (exact.length === 1) return factsOf(exact[0]);
  let best = null;
  let bestHit = 0;
  for (const item of exact) {
    const subjects = await bangumi(`https://api.bgm.tv/v0/characters/${item.id}/subjects`);
    const hit = seriesHit(subjects, card.series);
    if (hit > bestHit) {
      bestHit = hit;
      best = item;
    }
    await sleep(120);
  }
  return bestHit > 0 ? factsOf(best) : [];
}
async function worker() {
  while (cursor < pending.length) {
    const card = pending[cursor++];
    let facts = [];
    try { facts = await lookup(card); }
    catch (error) { console.warn('fail', card.id, card.name, error.message); }
    cached.set(card.id, facts);
    finished += 1;
    if (finished % 40 === 0 || finished === pending.length) {
      writeFileSync(cacheFile, JSON.stringify([...cached.entries()]));
      writeFacts(cached);
      const filled = [...cached.values()].filter(row => row.length).length;
      console.log(`traits ${finished}/${pending.length} with facts ${filled} ${card.name}`);
    }
    await sleep(180);
  }
}
await Promise.all(Array.from({ length: 3 }, () => worker()));
writeFacts(cached);
console.log('traits done', [...cached.values()].filter(row => row.length).length);

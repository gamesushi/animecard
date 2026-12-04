export function createPackRules(RARITIES, weighted) {
const BASE_CARD_WEIGHTS=[1000,500,100,10,1];
// Pack kinds: themed anime shelves. Rare packs never hold N.
// two thirds N; the rest keep their usual proportions
const NAME_PACK_WEIGHTS=[2*BASE_CARD_WEIGHTS.slice(1).reduce((a,b)=>a+b,0),...BASE_CARD_WEIGHTS.slice(1)];
const PACK_KINDS={
  base:{name:'基础包',groups:null,weights:BASE_CARD_WEIGHTS,lon:null},
  rare:{name:'稀有包',groups:null,weights:[0,500,100,10,1],lon:null},
  gold:{name:'黄金包',groups:null,weights:[0,0,0,1,0],lon:null},
  past:{name:'经典主角包',groups:null,weights:NAME_PACK_WEIGHTS,lon:null,theme:{part:'主角'}},
  namesake:{name:'经典配角包',groups:null,weights:NAME_PACK_WEIGHTS,lon:null,theme:{part:'配角'}},
};
// Anime shelves replace country, era, gender and famous packs.
const SERIES={
  heat:'航海王|海贼王|火影忍者|猎人|全职猎人|鬼灭之刃|咒术回战|死神|我的英雄学院|钢之炼金术师|进击的巨人|妖精的尾巴|黑色五叶草|七大罪|炎炎消防队|东京复仇者|一拳超人|龙珠|银魂|JOJO|JoJo',
  isekai:'异世界|转生|从零开始|无职转生|OVERLORD|刀剑神域|史莱姆|盾之勇者|葬送的芙莉莲|关于我转生|Re：',
  fantasy:'葬送的芙莉莲|剑风传奇|Fate|魔法|魔女|妖精的尾巴|鬼灭之刃|咒术回战|钢之炼金术师|猎人|七大罪|斩·赤红|黑色五叶草|进击的巨人',
  daily:'轻音|CLANNAD|辉夜大小姐|水果篮子|间谍过家家|冰菓|日常|邻座的|四月是你的谎言|吹响吧|声之形|孤独摇滚|LoveLive|学园偶像|赛马娘|化物语|少女终末|五等分|更衣人偶',
  sport:'排球|灌篮高手|黑子的篮球|网球|足球|蓝色监狱|食戟之灵|乒乓|棒球|飙速|Free!|头文字D|弱足',
  mystery:'死亡笔记|文豪野犬|约定的梦幻岛|心理测量|寄生兽|东京喰种|地缚少年|弹丸论破|怪物|来自深渊',
  idol:'LoveLive|偶像|赛马娘|轻音少女|孤独摇滚|吹响吧|学园偶像',
};
const RARE_WEIGHTS=[0,500,100,10,1];
const POP_WEIGHTS=[0,0,15,55,30];
function themeOf(spec){
  if(typeof spec==='string')return {series:new RegExp(SERIES[spec]||spec)};
  return spec;
}
function addPack(key,name,shelf,weights,accent,theme,famous){
  PACK_KINDS[key]={name,groups:null,weights,lon:null,shelf,accent,theme:themeOf(theme),famous};
}
for(const [key,name,accent,spec] of [
  ['heat','热血包','#e23d2b','heat'],
  ['isekai','异世界包','#7c4dff','isekai'],
  ['fantasy','奇幻包','#1f8f86','fantasy'],
  ['daily','日常包','#e07a9a','daily'],
  ['sport','竞技包','#14b8a6','sport'],
  ['mystery','悬疑包','#3d4a66','mystery'],
  ['idol','偶像包','#ff4f8b','idol'],
  ['heroine','女主包','#e0558a',{female:true,part:'主角'}],
  ['hero','男主包','#2456c8',{female:false,part:'主角'}],
  ['support','配角包','#6b7c75',{part:'配角'}],
]){
  addPack(key,name,'normal',BASE_CARD_WEIGHTS,accent,spec);
  addPack(key+'Rare','稀有'+name,'blue',RARE_WEIGHTS,accent,spec);
}
for(const [key,name,accent,spec] of [
  ['popHeat','人气热血包','#e23d2b','heat'],
  ['popIsekai','人气异世界包','#7c4dff','isekai'],
  ['popHeroine','人气女主包','#e0558a',{female:true,part:'主角'}],
  ['popLead','人气主角包','#e2a23a',{part:'主角'}],
]) addPack(key,name,'purple',POP_WEIGHTS,accent,spec);
PACK_KINDS.superRare={name:'超稀有包',groups:null,weights:[0,0,100,10,1],lon:null,shelf:'purple'};
PACK_KINDS.mega={name:'超大稀有包',groups:null,weights:[0,500,100,10,1],lon:null,shelf:'purple'};
PACK_KINDS.rare.shelf='blue';
PACK_KINDS.gold.shelf='gold';
const FAMOUS_PACK_ODDS={regularTiers:[3],urChance:.35};
PACK_KINDS.goldFamous={name:'黄金人气包',groups:null,weights:[0,0,0,65,35],lon:null,shelf:'gold',accent:'#e2a23a',famous:FAMOUS_PACK_ODDS};
const packKind=key=>PACK_KINDS[String(key).split(':')[0]]??PACK_KINDS.base;
const packCards=key=>Number(String(key).split(':')[1])||1;
function packTiers(key){
  const kind=packKind(key);
  return kind.famous?[...kind.famous.regularTiers,4].map(tier=>RARITIES[tier].key):
    kind.weights.flatMap((weight,tier)=>weight?[RARITIES[tier].key]:[]);
}
function rollCardTier(weights=BASE_CARD_WEIGHTS,rng=Math.random){
  return weighted(weights.map((weight,tier)=>[weight,tier]),rng);
}

return {BASE_CARD_WEIGHTS,NAME_PACK_WEIGHTS,PACK_KINDS,FAMOUS_PACK_ODDS,packKind,packCards,packTiers,rollCardTier};
}

export function createFamousDraw(HISTORICAL_TIERS, retiredHistoricalIds, birthGroup, snapshot) {
function famousPackPool(tiers,groups){
  const people=new Map();
  for(const tier of tiers)for(const [,{identity,start,span}] of HISTORICAL_TIERS[tier]){
    if(retiredHistoricalIds.has(identity.id)||groups&&!groups.includes(birthGroup(identity)))continue;
    if(!people.has(identity.id))people.set(identity.id,{identity,ages:[],months:0});
    const entry=people.get(identity.id);
    entry.ages.push({start,span});entry.months+=span;
  }
  return [...people.values()];
}
const FAMOUS_PACK_POOLS=new Map();
function drawFamousPack(kind,rng=Math.random){
  if(!FAMOUS_PACK_POOLS.has(kind)){
    FAMOUS_PACK_POOLS.set(kind,{
      ur:famousPackPool([4],kind.groups),
      regular:famousPackPool(kind.famous.regularTiers,kind.groups),
    });
  }
  const {ur,regular}=FAMOUS_PACK_POOLS.get(kind);
  const pool=rng()<kind.famous.urChance?ur:regular;
  // Choose a person first, then an age from that person's eligible age ranges.
  const {identity,ages,months}=pool[Math.floor(rng()*pool.length)];
  let offset=Math.floor(rng()*months);
  const stage=ages.find(({span})=>{
    if(offset<span)return true;
    offset-=span;return false;
  });
  return snapshot(identity,stage.start+offset);
}

return drawFamousPack;
}

// Pure selection functions, shared with the regression tests.
export const norm = s => String(s||'').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").trim().replace(/\s+/g,' ');
export function enKey(s){
 return norm(s).replace(/\([^)]*\)/g,'').replace(/^to\s+/,'').replace(/[^a-z0-9']/g,' ').trim().replace(/\s+/g,' ');
}
const hira=s=>norm(s).replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
export const jpKeys=c=>[c.kanji&&'k:'+norm(c.kanji),c.kana&&'h:'+hira(c.kana),c.romaji&&'r:'+norm(c.romaji)].filter(Boolean);
export function japaneseDisplay(c,settings){
 const r=[];
 if(settings.kanji)r.push(c.kanji||c.kana);
 if(settings.kana&&!r.includes(c.kana))r.push(c.kana);
 if(settings.romaji&&!r.includes(c.romaji))r.push(c.romaji);
 return r.filter(Boolean);
}
export function answerKey(c,settings){
 return settings.direction==='en-ja'?norm(japaneseDisplay(c,settings).join(' | ')):enKey(c.english);
}
const engs=c=>new Set([c.english,...(c.aliases||[])].map(enKey).filter(Boolean));
export const groupKey=c=>c.sourceRank??c.id;
export function indexDeck(cards){
 const byForm=new Map(),byGroup=new Map();
 for(const c of cards){
  for(const k of jpKeys(c)){if(!byForm.has(k))byForm.set(k,[]);byForm.get(k).push(c)}
  let g=byGroup.get(groupKey(c));if(!g)byGroup.set(groupKey(c),g=[]);g.push(c);
 }
 return {cards,byForm,byGroup};
}
function similar(a,b){
 if(a===b)return true;
 // Different glosses with the same substantive phrase can also be acceptable.
 const trim=s=>s.replace(/^(a|an|the|be) /,'').replace(/s$/,'');
 return a&&b&&trim(a)===trim(b);
}
function intersects(a,b){for(const x of a)for(const y of b)if(similar(x,y))return true;return false}
function relatedMeanings(c,index){
 const values=new Set();
 for(const k of jpKeys(c))for(const other of index.byForm.get(k)||[])for(const e of engs(other))values.add(e);
 return values;
}
function first(s){return norm(s).replace(/^[^a-z0-9]+/,'').charAt(0)}
function randomItem(arr,rng){return arr[Math.min(arr.length-1,Math.floor(rng()*arr.length))]}
export function shuffled(arr,rng=Math.random){
 const a=[...arr];for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a;
}
export function chooseOptions(target,index,settings,rng=Math.random){
 const targetWords=relatedMeanings(target,index), targetJapanese=new Set(jpKeys(target));
 const targetVisible=answerKey(target,settings);
 const initial=first(settings.direction==='en-ja'?target.romaji:enKey(target.english));
 const matching=[],fallback=[];
 for(const c of index.cards){
  if(c.id===target.id||groupKey(c)===groupKey(target)||jpKeys(c).some(k=>targetJapanese.has(k)))continue;
  if(answerKey(c,settings)===targetVisible)continue;
  if(settings.direction==='ja-en'){
   if(intersects(targetWords,new Set([enKey(c.english)])))continue;
  }else{
   if(intersects(new Set([enKey(target.english)]),engs(c)))continue;
   // Check alternative meanings on all cards for this Japanese form.
   if(intersects(new Set([enKey(target.english)]),relatedMeanings(c,index)))continue;
  }
  (first(settings.direction==='en-ja'?c.romaji:enKey(c.english))===initial?matching:fallback).push(c);
 }
 // Rank same-initial choices first, and prefer matching POS within that pool.
 // Avoid two distractors which render identically or are alternate glosses of
 // the same Japanese expression.
 const picks=[target], keys=new Set([targetVisible]), groups=new Set([groupKey(target)]);
 for(const pool of [matching.filter(c=>c.pos===target.pos),matching,fallback.filter(c=>c.pos===target.pos),fallback]){
  for(const c of shuffled(pool,rng)){
   const k=answerKey(c,settings);
   if(!k||keys.has(k)||groups.has(groupKey(c))||picks.some(p=>jpKeys(p).some(j=>jpKeys(c).includes(j))))continue;
   if(settings.direction==='ja-en'&&picks.some(p=>similar(enKey(p.english),enKey(c.english))))continue;
   picks.push(c);keys.add(k);groups.add(groupKey(c));
   if(picks.length===3)return shuffled(picks,rng);
  }
 }
 return null;
}
export function weakness(c){
 // Beta prior: unseen and missed cards are favoured; even mastered cards
 // retain a chance of recurring. Correct and asked are aggregate by card.
 return 0.20+2.8*(c.asked-c.correct+1)/(c.asked+2)+(c.asked===0?0.85:0);
}
export function frequencyWeight(c){
 const source=c.sourceRank??Math.min(1000,c.inputOrder??1000);
 const rank = c.frequencyOrder==null?source:.7*c.frequencyOrder+.3*source;
 return Math.pow(1000/(Math.max(1,rank)+45),.52);
}
function weighted(items,weight,rng){
 let sum=items.reduce((n,x)=>n+weight(x),0);let r=rng()*sum;
 for(const x of items){r-=weight(x);if(r<=0)return x}return items[items.length-1];
}
export function pickQuestion(index,settings,usedGroups,usedCards,rng=Math.random){
 let groups=[...index.byGroup.values()].filter(g=>!usedGroups.has(groupKey(g[0])));
 if(!groups.length){usedGroups.clear();groups=[...index.byGroup.values()]}
 while(groups.length){
  const group=weighted(groups,g=>frequencyWeight(g[0])*Math.max(...g.map(weakness)),rng);
  let cards=group.filter(c=>!usedCards.has(c.id));
  if(!cards.length)cards=group.slice();
  while(cards.length){
   const target=weighted(cards,weakness,rng),options=chooseOptions(target,index,settings,rng);
   if(options){usedGroups.add(groupKey(target));usedCards.add(target.id);return {target,options}}
   cards=cards.filter(c=>c.id!==target.id)
  }
  groups=groups.filter(g=>g!==group);
 }
 return null;
}
export function validateBackup(data){
 if(!data||data.format!=='nihongo-db'||!([1,2].includes(data.version))||!Array.isArray(data.cards)||data.cards.length<3||data.cards.length>50000)throw Error('Not a supported Nihongo database backup.');
 const ids=new Set();
 for(const c of data.cards){
  if(!c||typeof c.id!=='string'||!c.id||c.id.length>100||ids.has(c.id))throw Error('Duplicate or invalid card ID.');
  ids.add(c.id);
  for(const f of ['kana','romaji','english','pos'])if(typeof c[f]!=='string'||!c[f].trim()||c[f].length>2000)throw Error('Invalid card '+f+'.');
  if(typeof c.kanji!=='string'||c.kanji.length>2000)throw Error('Invalid kanji.');
  if((c.sourceRank!=null&&(!Number.isSafeInteger(c.sourceRank)||c.sourceRank<1||c.sourceRank>1000000))||(c.sourceRank==null&&data.version===1)||(c.inputOrder!=null&&(!Number.isSafeInteger(c.inputOrder)||c.inputOrder<1))||(c.sourceRank==null&&c.inputOrder==null)||!Number.isSafeInteger(c.asked)||!Number.isSafeInteger(c.correct)||c.asked<0||c.correct<0||c.correct>c.asked)throw Error('Invalid rank or review counts.');
  if(c.frequencyOrder!=null&&(!Number.isFinite(c.frequencyOrder)||c.frequencyOrder<1||c.frequencyOrder>1000))throw Error('Invalid frequency order.');
  if(c.corpusRank!=null&&(!Number.isSafeInteger(c.corpusRank)||c.corpusRank<1))throw Error('Invalid corpus rank.');
  if(c.encounterKeys!=null&&(!Array.isArray(c.encounterKeys)||c.encounterKeys.some(k=>typeof k!=='string'||! /^(en|ja):.+/u.test(k)||k.length>203)))throw Error('Invalid encounter keys.');
  if(c.aliases!=null&&(!Array.isArray(c.aliases)||c.aliases.length>200||c.aliases.some(a=>typeof a!=='string'||a.length>2000)))throw Error('Invalid aliases.');
 }
 return data.cards;
}

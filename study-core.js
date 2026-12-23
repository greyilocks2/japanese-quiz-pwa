// Pure textbook import, sentence selection and backup validation.
import {norm, enKey, shuffled, validateBackup, chooseOptions, groupKey} from './core.js';
const isOrder=n=>Number.isSafeInteger(n)&&n>0;
const hira=s=>norm(s).replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
const jpKey=s=>hira(s);
const tokenKey=(s,lang)=>lang==='ja'?jpKey(s):norm(s);
export function wordSegments(text,lang){
 const source=String(text||'');
 if(lang==='ja'){
  if(typeof Intl.Segmenter!=='function')throw Error('Japanese word splitting requires a recent browser. Enter the tokens manually, one per line, instead.');
  return [...new Intl.Segmenter('ja',{granularity:'word'}).segment(source)].filter(x=>x.isWordLike).map(x=>({text:x.segment,start:x.index,end:x.index+x.segment.length}));
 }
 return [...source.matchAll(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)].map(m=>({text:m[0],start:m.index,end:m.index+m[0].length}));
}
export const tokenize=(text,lang)=>wordSegments(text,lang).map(x=>x.text);
export function sequenceFor(cards,pending,sentences,sequence={}){
 let wordOrder=Number.isSafeInteger(sequence.wordOrder)&&sequence.wordOrder>=0?sequence.wordOrder:0;
 let sentenceOrder=Number.isSafeInteger(sequence.sentenceOrder)&&sequence.sentenceOrder>=0?sequence.sentenceOrder:0;
 for(const c of [...cards,...pending])if(isOrder(c.inputOrder))wordOrder=Math.max(wordOrder,c.inputOrder);
 for(const s of sentences)if(isOrder(s.inputOrder))sentenceOrder=Math.max(sentenceOrder,s.inputOrder);
 return {id:'sequences',wordOrder,sentenceOrder};
}
function makeLookup(cards,lang){
 const map=new Map();
 for(const c of cards){
  const vals=lang==='ja'?[c.kanji,c.kana]:[c.english,...(c.aliases||[])].flatMap(s=>[s,enKey(s)]);
  const remembered=(c.encounterKeys||[]).filter(k=>k.startsWith(lang+':')).map(k=>k.slice(3));
  for(const key of new Set([...vals.filter(Boolean).map(s=>tokenKey(s,lang)),...remembered])){
   if(!map.has(key))map.set(key,[]);map.get(key).push(c.id);
  }
 }
 return map;
}
export function previewTokens(tokens,lang,cards,pending){
 const lookup=makeLookup(cards,lang), queued=new Set(pending.map(p=>p.id));
 return tokens.map(t=>({text:t,matches:(lookup.get(tokenKey(t,lang))||[]).length,queued:queued.has(lang+':'+tokenKey(t,lang))}));
}
export function importTokens(tokens,lang,cards,pending,sequence){
 if(!['en','ja'].includes(lang))throw Error('Select English or Japanese.');
 if(!Array.isArray(tokens)||tokens.length<1||tokens.length>20000)throw Error('Enter 1–20,000 tokens.');
 const updated=cards.map(c=>({...c})), byId=new Map(updated.map(c=>[c.id,c])), queue=new Map(pending.map(p=>[p.id,{...p}]));
 const seq=sequenceFor(cards,pending,[],sequence),lookup=makeLookup(updated,lang);
 let assigned=0,added=0,unchanged=0;
 for(const token of tokens){
  const text=String(token).trim();if(!text||text.length>200)throw Error('Each token must contain 1–200 characters.');
  const key=tokenKey(text,lang),ids=lookup.get(key)||[],matches=ids.map(id=>byId.get(id)),pid=lang+':'+key;
  if(matches.length){
   const known=matches.map(c=>c.inputOrder).filter(isOrder);
   const queued=queue.get(pid);if(queued)known.push(queued.inputOrder);
   const missing=matches.filter(c=>!isOrder(c.inputOrder));
   if(missing.length){const order=known.length?Math.min(...known):++seq.wordOrder;for(const c of missing){c.inputOrder=order;assigned++}}
   else unchanged++;
   if(queued)queue.delete(pid);
  }else if(!queue.has(pid)){
   queue.set(pid,{id:pid,text,lang,inputOrder:++seq.wordOrder});added++;
  }else unchanged++;
 }
 return {cards:updated,pending:[...queue.values()],sequence:seq,assigned,added,unchanged};
}
export function completeWord(entry,fields,cards,pending,idFactory=()=>crypto.randomUUID()){
 if(!entry||!pending.some(p=>p.id===entry.id))throw Error('This review item has already been completed.');
 const card={id:'custom-'+idFactory(),kanji:String(fields.kanji||'').trim(),kana:String(fields.kana||'').trim(),romaji:String(fields.romaji||'').trim(),english:String(fields.english||'').trim(),pos:String(fields.pos||'').trim()||'Unclassified',inputOrder:entry.inputOrder,sourceRank:null,corpusRank:null,frequencyOrder:null,sourcePos:'user',classification:'reviewed',dictionaryIds:[],aliases:[],encounterKeys:[entry.id],asked:0,correct:0};
 for(const field of ['kana','romaji','english','pos'])if(!card[field]||card[field].length>2000)throw Error('Enter kana, rōmaji, English and word class.');
 if(card.kanji.length>2000)throw Error('Japanese text is too long.');
 const match=cards.find(c=>norm(c.kanji)===norm(card.kanji)&&hira(c.kana)===hira(card.kana)&&norm(c.english)===norm(card.english)&&norm(c.pos)===norm(card.pos));
 const result=cards.map(c=>match?.id===c.id?{...c,inputOrder:isOrder(c.inputOrder)?c.inputOrder:entry.inputOrder,encounterKeys:[...new Set([...(c.encounterKeys||[]),entry.id])]}:c);
 if(!match)result.push(card);
 return {cards:result,pending:pending.filter(p=>p.id!==entry.id),merged:!!match};
}
export function addSentences(pairs,sentences,sequence,idFactory=()=>crypto.randomUUID()){
 if(!Array.isArray(pairs)||!pairs.length||pairs.length>5000)throw Error('Enter 1–5,000 sentences.');
 const all=sentences.map(s=>({...s})),seq=sequenceFor([],[],all,sequence);
 const map=new Map(all.map(s=>[norm(s.ja),s]));
 let added=0,filled=0,unchanged=0;
 for(const pair of pairs){
  const ja=String(pair.ja||'').trim(),en=String(pair.en||'').trim();
  if(!ja||ja.length>5000||en.length>5000)throw Error('Each sentence needs Japanese text and must be no longer than 5,000 characters.');
  const existing=map.get(norm(ja));
  if(existing){
   if(!existing.en&&en){existing.en=en;filled++}else unchanged++;
  }else{
   const s={id:'sentence-'+idFactory(),ja,en,inputOrder:++seq.sentenceOrder,asked:0,correct:0};
   all.push(s);map.set(norm(ja),s);added++;
  }
 }
 return {sentences:all,sequence:seq,added,filled,unchanged};
}
export const readySentences=s=>s.filter(x=>x.ja.trim()&&x.en.trim());
const targetLang=settings=>settings.direction==='en-ja'?'ja':'en';
const promptLang=settings=>settings.direction==='en-ja'?'en':'ja';
const compareStudy=(a,b)=>(a.asked-b.asked)||((a.asked?a.correct/a.asked:0)-(b.asked?b.correct/b.asked:0))||a.inputOrder-b.inputOrder||a.id.localeCompare(b.id);
export function pickOrderedWord(index,settings,usedGroups,usedCards,rng=Math.random){
 const eligible=index.cards.filter(c=>isOrder(c.inputOrder)&&!usedCards.has(c.id)).sort(compareStudy);
 for(const target of eligible){
  const options=chooseOptions(target,index,settings,rng);
  if(options){usedCards.add(target.id);usedGroups.add(groupKey(target));return {target,options}}
 }
 return null;
}
export function sentenceWordPool(sentences,cards,lang){
 const map=new Map(), firstMap=new Map();
 const add=t=>{const k=tokenKey(t,lang);if(k&&!map.has(k))map.set(k,t)};
 for(const s of readySentences(sentences))for(const t of tokenize(s[lang],lang))add(t);
 for(const c of cards){
  const t=lang==='ja'?(c.kanji||c.kana):c.english;
  const tokens=tokenize(t,lang);
  if(tokens.length===1&&tokens[0]===t){add(t);if(lang==='ja'&&c.kana)firstMap.set(tokenKey(t,lang),hira(c.kana).charAt(0));}
 }
 return {items:[...map.values()],firstMap,lang};
}
export function wordOptions(text,pool,rng=Math.random){
 const key=tokenKey(text,pool.lang);
 const initial=t=>pool.firstMap.get(tokenKey(t,pool.lang))||tokenKey(t,pool.lang).charAt(0);
 const same=[],rest=[];
 for(const t of pool.items){if(tokenKey(t,pool.lang)===key)continue;(initial(t)===initial(text)?same:rest).push(t)}
 const picks=[text,...shuffled(same,rng).concat(shuffled(rest,rng)).slice(0,2)];
 if(picks.length!==3)return null;
 return shuffled(picks,rng).map((text2,i)=>({id:'option-'+i,text:text2,correct:tokenKey(text2,pool.lang)===key}));
}
function fullOptions(target,sentences,settings,rng){
 const lang=targetLang(settings),pl=promptLang(settings),key=norm(target[lang]),prompt=norm(target[pl]);
 const unique=new Map();
 for(const s of readySentences(sentences)){
  const candidate=norm(s[lang]);if(candidate===key||norm(s[pl])===prompt)continue;
  if(!unique.has(candidate))unique.set(candidate,s);
 }
 const choices=shuffled([...unique.values()],rng).sort((a,b)=>Math.abs(a[lang].length-target[lang].length)-Math.abs(b[lang].length-target[lang].length));
 if(choices.length<2)return null;
 return shuffled([target,...choices.slice(0,2)],rng).map(s=>({id:s.id,text:s[lang],correct:s.id===target.id}));
}
export function pickSentence(sentences,settings,used,pool,rng=Math.random){
 const lang=targetLang(settings);
 for(const target of readySentences(sentences).filter(s=>!used.has(s.id)).sort(compareStudy)){
  if(settings.sentenceMode==='whole'){
   const options=fullOptions(target,sentences,settings,rng);
   if(options){used.add(target.id);return {target,options,steps:null,step:0,allCorrect:true}}
  }else{
   const segments=wordSegments(target[lang],lang);
   if(!segments.length||segments.length>300)continue;
   const steps=segments.map(s=>({...s,options:wordOptions(s.text,pool,rng)}));
   if(steps.every(s=>s.options)){used.add(target.id);return {target,options:steps[0].options,steps,step:0,allCorrect:true}}
  }
 }
 return null;
}
function validCounts(s){return Number.isSafeInteger(s.asked)&&Number.isSafeInteger(s.correct)&&s.asked>=0&&s.correct>=0&&s.correct<=s.asked}
export function validateStudyBackup(data){
 const cards=validateBackup(data);
 const pending=data.version===2?data.pending||[]:[],sentences=data.version===2?data.sentences||[]:[];
 if(!Array.isArray(pending)||pending.length>50000||!Array.isArray(sentences)||sentences.length>50000)throw Error('Invalid review or sentence records.');
 let ids=new Set();
 for(const p of pending){
  if(!p||typeof p.id!=='string'||ids.has(p.id)||!['en','ja'].includes(p.lang)||typeof p.text!=='string'||!p.text.trim()||p.text.length>200||p.id!==p.lang+':'+tokenKey(p.text,p.lang)||!isOrder(p.inputOrder))throw Error('Invalid review item.');
  ids.add(p.id);
 }
 ids=new Set();const orders=new Set(),texts=new Set();
 for(const s of sentences){
  if(!s||typeof s.id!=='string'||!s.id||s.id.length>100||ids.has(s.id)||typeof s.ja!=='string'||!s.ja.trim()||s.ja.length>5000||texts.has(norm(s.ja))||typeof s.en!=='string'||s.en.length>5000||!isOrder(s.inputOrder)||orders.has(s.inputOrder)||!validCounts(s))throw Error('Invalid sentence record.');
  ids.add(s.id);orders.add(s.inputOrder);texts.add(norm(s.ja));
 }
 return {cards,pending,sentences,sequence:sequenceFor(cards,pending,sentences,data.version===2?data.sequence||{}:{})};
}
// A deterministic kana-only transliteration, editable in the review form.
export function romanizeKana(text){
 const kana=hira(text), rows=['あいうえお a i u e o','かきくけこ ka ki ku ke ko','さしすせそ sa shi su se so','たちつてと ta chi tsu te to','なにぬねの na ni nu ne no','はひふへほ ha hi fu he ho','まみむめも ma mi mu me mo','やゆよ ya yu yo','らりるれろ ra ri ru re ro','わゐゑを wa wi we o','がぎぐげご ga gi gu ge go','ざじずぜぞ za ji zu ze zo','だぢづでど da ji zu de do','ばびぶべぼ ba bi bu be bo','ぱぴぷぺぽ pa pi pu pe po','ん n','ゔ vu','ぁぃぅぇぉ a i u e o'];
 const map=new Map();
 for(const row of rows){const [k,...rs]=row.split(' ');[...k].forEach((c,i)=>map.set(c,rs[i]))}
 const digraph={き:'ky',ぎ:'gy',し:'sh',じ:'j',ち:'ch',ぢ:'j',に:'ny',ひ:'hy',び:'by',ぴ:'py',み:'my',り:'ry'};
 for(const [c,r] of Object.entries(digraph))for(const [v,s] of [['ゃ','a'],['ゅ','u'],['ょ','o']])map.set(c+v,r+s);
 for(const [k,v] of Object.entries({'ふぁ':'fa','ふぃ':'fi','ふぇ':'fe','ふぉ':'fo','てぃ':'ti','でぃ':'di','とぅ':'tu','どぅ':'du','うぃ':'wi','うぇ':'we','うぉ':'wo','しぇ':'she','ちぇ':'che','じぇ':'je','つぁ':'tsa','つぃ':'tsi','つぇ':'tse','つぉ':'tso','ゔぁ':'va','ゔぃ':'vi','ゔぇ':'ve','ゔぉ':'vo'}))map.set(k,v);
 let out='',geminate=false;
 for(let i=0;i<kana.length;i++){
  const c=kana[i];if(c==='っ'){geminate=true;continue}if(c==='ー'){out+='-';continue}
  let r=map.get(kana.slice(i,i+2));if(r)i++;else r=map.get(c);
  if(!r){if(/\s/.test(c)){out+=' ';continue}return ''}
  if(geminate){out+=r.startsWith('ch')?'t':r.charAt(0);geminate=false}
  out+=r;
 }
 return out;
}

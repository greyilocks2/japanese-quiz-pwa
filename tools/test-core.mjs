import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {indexDeck,chooseOptions,japaneseDisplay,answerKey,pickQuestion,weakness,frequencyWeight,validateBackup} from '../core.js';
const deck=JSON.parse(readFileSync(new URL('../vocab.json',import.meta.url),'utf8')).map(c=>({...c,asked:0,correct:0}));
const index=indexDeck(deck);
const sourceRanks=new Set(deck.flatMap(c=>[c.sourceRank,...(c.alsoSourceRanks||[])]));assert.equal(sourceRanks.size,1000);
assert.equal(new Set(deck.map(c=>c.id)).size,deck.length);
assert(deck.some(c=>c.sourceRank===116&&c.english==='white'));assert(deck.some(c=>c.sourceRank===116&&c.english==='blank'));
assert(deck.some(c=>c.sourceRank===763&&c.english==='lunch'));assert(deck.every(c=>!c.english.endsWith('loan word')));
assert(deck.some(c=>c.sourceRank===8&&c.pos==='Noun'));assert(deck.some(c=>c.sourceRank===8&&c.pos==='Suru verb'));
assert(weakness({...deck[0],asked:5,correct:0})>weakness({...deck[0],asked:5,correct:5}));
assert(frequencyWeight({sourceRank:1})>frequencyWeight({sourceRank:1000}));
const kanaOnly=deck.find(c=>c.kanji==='');assert.deepEqual(japaneseDisplay(kanaOnly,{kanji:true,kana:false,romaji:false}),[kanaOnly.kana]);
let count=0,matching=0;
for(const direction of ['en-ja','ja-en']){
 for(const display of [{kanji:true,kana:true,romaji:true},{kanji:true,kana:false,romaji:false},{kanji:false,kana:true,romaji:false},{kanji:false,kana:false,romaji:true}]){
  const settings={direction,...display};
  const usedGroups=new Set(),usedCards=new Set();
  for(let i=0;i<80;i++){
   const q=pickQuestion(index,settings,usedGroups,usedCards);assert(q);
   const {target,options}=q;
   assert.equal(options.length,3);assert.equal(options.filter(c=>c.id===target.id).length,1);
   assert.equal(new Set(options.map(c=>answerKey(c,settings))).size,3);
   assert(options.every(c=>c.id===target.id||c.sourceRank!==target.sourceRank));
   count++;
   if(direction==='en-ja'&&options.every(c=>c.romaji[0]===target.romaji[0]))matching++;
  }
  assert.equal(usedGroups.size,80);
 }
}
const target=deck.find(c=>c.sourceRank===113&&c.english==='short');
for(let i=0;i<25;i++){const o=chooseOptions(target,index,{direction:'en-ja',kanji:false,kana:false,romaji:true});assert(o.every(c=>c.romaji.startsWith('m')))}
validateBackup({format:'nihongo-db',version:1,cards:deck});
assert.throws(()=>validateBackup({format:'nihongo-db',version:1,cards:[...deck,deck[0]]}));
assert.throws(()=>validateBackup({format:'nihongo-db',version:1,cards:deck.map((c,i)=>i?c:{...c,correct:5})}));
console.log('PASS:',count,'sampled questions; unique choices and one correct answer, both directions × four script settings. Same-initial Japanese questions:',matching,'of',count/2);

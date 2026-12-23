import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {indexDeck,validateBackup} from '../core.js';
import {tokenize,sequenceFor,importTokens,completeWord,addSentences,readySentences,pickOrderedWord,pickSentence,sentenceWordPool,validateStudyBackup,romanizeKana} from '../study-core.js';
const seed=JSON.parse(readFileSync(new URL('../vocab.json',import.meta.url),'utf8')).map(c=>({...c,asked:0,correct:0}));
const seq=sequenceFor(seed,[],[]);
assert.deepEqual(tokenize('What is the time?','en'),['What','is','the','time']);
assert.deepEqual(tokenize('私は学生です。','ja'),['私','は','学生','です']);
assert.equal(romanizeKana('がっこう'),'gakkou');
const first=importTokens(tokenize('What is the time? What','en'),'en',seed,[],seq);
assert.equal(first.sequence.wordOrder,4);
assert.equal(first.unchanged,1);
const orders=new Set([...first.cards,...first.pending].map(x=>x.inputOrder).filter(x=>x!=null));assert.deepEqual([...orders].sort((a,b)=>a-b),[1,2,3,4]);
const again=importTokens(tokenize('what is the time? a ZZZZZ','en'),'en',first.cards,first.pending,first.sequence);
assert.equal(again.sequence.wordOrder,6);
assert.equal(first.cards.filter(c=>c.inputOrder!=null).every(c=>again.cards.find(x=>x.id===c.id).inputOrder===c.inputOrder),true);
const z=again.pending.find(p=>p.text==='ZZZZZ');assert(z);assert.equal(z.inputOrder,6);
const reviewed=completeWord(z,{kanji:'試験語',kana:'しけんご',romaji:'shikengo',english:'test nonce word',pos:'Noun'},again.cards,again.pending,()=>1);
assert.equal(reviewed.cards.find(c=>c.id==='custom-1').inputOrder,6);
assert.equal(reviewed.cards.find(c=>c.id==='custom-1').sourceRank,null);
assert(!reviewed.pending.some(p=>p.id===z.id));
const repeat=importTokens(['ZZZZZ'],'en',reviewed.cards,reviewed.pending,again.sequence);assert.equal(repeat.sequence.wordOrder,6);assert.equal(repeat.added,0);
const idx=indexDeck(reviewed.cards),q=pickOrderedWord(idx,{direction:'en-ja',kanji:true,kana:true,romaji:true},new Set(),new Set(),()=>.5);assert(q);assert.equal(q.target.inputOrder,1);
let n=0;const add=addSentences([{ja:'私は学生です。',en:'I am a student.'},{ja:'今日は良い天気です。',en:'The weather is good today.'},{ja:'これは本です。',en:'This is a book.'},{ja:'猫がいます。',en:''}],[],again.sequence,()=>++n);
assert.equal(add.sequence.sentenceOrder,4);assert.equal(readySentences(add.sentences).length,3);
const fill=addSentences([{ja:'猫がいます。',en:'There is a cat.'},{ja:'私は学生です。',en:'A different translation'}],add.sentences,add.sequence,()=>++n);
assert.equal(fill.filled,1);assert.equal(fill.unchanged,1);assert.equal(fill.sentences[0].en,'I am a student.');
assert.equal(fill.sentences[3].inputOrder,4);
for(const direction of ['en-ja','ja-en'])for(const sentenceMode of ['words','whole']){
 const settings={direction,sentenceMode};
 const pool=sentenceMode==='words'?sentenceWordPool(fill.sentences,seed,direction==='en-ja'?'ja':'en'):null;
 const used=new Set();
 for(let order=1;order<=4;order++){
  const q=pickSentence(fill.sentences,settings,used,pool);assert(q);assert.equal(q.target.inputOrder,order);
  const opts=q.steps?q.steps.flatMap(s=>[s.options]):[q.options];
  for(const options of opts){assert.equal(options.length,3);assert.equal(options.filter(o=>o.correct).length,1);assert.equal(new Set(options.map(o=>o.text)).size,3)}
 }
 assert.equal(pickSentence(fill.sentences,settings,used,pool),null);
}
const backup={format:'nihongo-db',version:2,cards:reviewed.cards,pending:reviewed.pending,sentences:fill.sentences,sequence:fill.sequence};
const checked=validateStudyBackup(backup);assert.equal(checked.sentences.length,4);assert.equal(checked.sequence.wordOrder,6);
assert.equal(validateStudyBackup({format:'nihongo-db',version:1,cards:seed}).sentences.length,0);
assert.throws(()=>validateStudyBackup({...backup,sentences:[...backup.sentences,backup.sentences[0]]}));
console.log('PASS: tokenisation, global first-encounter order, review queue, textbook selection, sentence import and order, both quiz modes, v1/v2 backup validation');

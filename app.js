import {indexDeck,pickQuestion,japaneseDisplay,validateBackup,norm} from './core.js';
import {tokenize,previewTokens,importTokens,completeWord,sequenceFor,addSentences,readySentences,pickOrderedWord,pickSentence,sentenceWordPool,validateStudyBackup,romanizeKana} from './study-core.js';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const setHidden=(id,hidden)=>{$(id).hidden=hidden};
const defaultSettings={direction:'en-ja',kanji:true,kana:true,romaji:true,count:20,practiceMode:'words',wordOrder:'adaptive',sentenceMode:'words',autoSpeak:false};
let config={...defaultSettings}, db, cards=[], index, session=null, view='practice', busy=false, timer=null;
let pending=[],sentences=[],sequence={id:'sequences',wordOrder:0,sentenceOrder:0};
let sortKey='inputOrder',sortDir=1,page=0;
const PAGE_SIZE=50;
const settingInputs=[...document.querySelectorAll('input[name=direction]'),$('kanji'),$('kana'),$('romaji'),$('count'),$('practiceMode'),$('wordOrder'),$('sentenceMode'),$('autoSpeak')];
const info=(text='')=>{$('status').textContent=text;$('status').hidden=!text};
function loadSettings(){
 try{config={...defaultSettings,...JSON.parse(localStorage.getItem('nihongo-settings')||'{}')}}catch{config={...defaultSettings}}
 if(!['en-ja','ja-en'].includes(config.direction))config.direction='en-ja';
 for(const k of ['kanji','kana','romaji','autoSpeak'])config[k]=!!config[k];
 if(!config.kanji&&!config.kana&&!config.romaji)config.kana=true;
 config.count=Math.max(1,Math.min(1000,Math.floor(Number(config.count)||20)));
 if(!['words','sentences'].includes(config.practiceMode))config.practiceMode='words';
 if(!['adaptive','input'].includes(config.wordOrder))config.wordOrder='adaptive';
 if(!['words','whole'].includes(config.sentenceMode))config.sentenceMode='words';
}
function modeSettings(){
 const sentence=config.practiceMode==='sentences';
 setHidden('wordOrderLabel',sentence);setHidden('sentenceModeLabel',!sentence);setHidden('scriptOptions',sentence);setHidden('sentenceScriptNote',!sentence);
 updateOverview();
}
function applySettings(){
 document.querySelector('input[name=direction][value="'+config.direction+'"]').checked=true;
 for(const key of ['kanji','kana','romaji','autoSpeak'])$(key).checked=config[key];
 for(const k of ['count','practiceMode','wordOrder','sentenceMode'])$(k).value=config[k];
 modeSettings();
}
function readSettings(){
 config.direction=document.querySelector('input[name=direction]:checked').value;
 for(const k of ['kanji','kana','romaji','autoSpeak'])config[k]=$(k).checked;
 config.count=Number($('count').value);
 for(const k of ['practiceMode','wordOrder','sentenceMode'])config[k]=$(k).value;
}
function saveSettings(){try{localStorage.setItem('nihongo-settings',JSON.stringify(config))}catch{}}
for(const input of settingInputs)input.addEventListener('change',()=>{const old={...config};readSettings();if(!config.kanji&&!config.kana&&!config.romaji){config=old;applySettings();info('Choose at least one Japanese display option.');return}info();modeSettings();if(Number.isInteger(config.count)&&config.count>=1&&config.count<=1000)saveSettings()});
function lockSettings(lock){for(const i of settingInputs)i.disabled=lock;for(const id of ['practiceTab','vocabTab','textbookTab'])$(id).disabled=lock}
function show(stage){for(const id of ['loading','welcome','quiz','result'])setHidden(id,id!==stage)}
function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error('Database request failed.'))})}
function done(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Database write failed.'))})}
async function openDb(){
 if(!('indexedDB' in window))throw Error('IndexedDB is unavailable in this browser.');
 const r=indexedDB.open('nihongo-quiz-v1',2);
 r.onupgradeneeded=()=>{
  const d=r.result;
  for(const store of ['cards','pending','sentences','meta'])if(!d.objectStoreNames.contains(store))d.createObjectStore(store,{keyPath:'id'});
 };
 r.onblocked=()=>info('Close other tabs of this app to finish opening the database.');
 const d=await request(r);d.onversionchange=()=>{d.close();info('The database has been updated in another tab. Reload this page.')};return d;
}
async function allRecords(store){const tx=db.transaction(store,'readonly');return request(tx.objectStore(store).getAll())}
async function allCards(){return allRecords('cards')}
async function saveRecord(store,c){const tx=db.transaction(store,'readwrite'),completed=done(tx);tx.objectStore(store).put(c);await completed}
async function saveCard(c){return saveRecord('cards',c)}
async function saveSentence(c){return saveRecord('sentences',c)}
// Update related stores and their monotonic sequence as a single transaction.
async function replaceStudy(changes){
 const stores=['cards','pending','sentences'].filter(k=>Object.hasOwn(changes,k));if(changes.sequence)stores.push('meta');
 const tx=db.transaction(stores,'readwrite'),completed=done(tx);
 for(const k of stores){const os=tx.objectStore(k);if(k==='meta'){os.put(changes.sequence);continue}os.clear();for(const c of changes[k])os.put(c)}
 await completed;
}
async function replaceCards(newCards){return replaceStudy({cards:newCards})}
function assignCards(a){cards=a;index=indexDeck(a)}
async function snapshot(){
 const tx=db.transaction(['cards','pending','sentences','meta'],'readonly');
 const [cards,pending,sentences,seq]=await Promise.all(['cards','pending','sentences'].map(k=>request(tx.objectStore(k).getAll())).concat(request(tx.objectStore('meta').get('sequences'))));
 return {cards,pending,sentences,sequence:sequenceFor(cards,pending,sentences,seq||{})}
}
async function initialize(){
 loadSettings();applySettings();lockSettings(true);
 db=await openDb();
 const saved=await snapshot();
 let existing=saved.cards;
 if(!existing.length){
  const r=await fetch('./vocab.json');if(!r.ok)throw Error('The vocabulary file could not be loaded.');
  const seed=await r.json();
  existing=seed.map(c=>({...c,asked:0,correct:0}));
  validateBackup({format:'nihongo-db',version:1,cards:existing});
  await replaceCards(existing);
 }
 assignCards(existing);pending=saved.pending;sentences=saved.sentences;sequence=sequenceFor(cards,pending,sentences,saved.sequence);
 updateOverview();populateClasses();updateStudyBadges();lockSettings(false);show('welcome');
}
function updateOverview(){
 const sentence=config.practiceMode==='sentences';
 let items=sentence?readySentences(sentences):config.wordOrder==='input'?cards.filter(c=>c.inputOrder!=null):cards;
 const asked=items.reduce((n,c)=>n+c.asked,0),correct=items.reduce((n,c)=>n+c.correct,0),studied=items.filter(c=>c.asked>0).length;
 const ranks=new Set(cards.flatMap(c=>[c.sourceRank,...(c.alsoSourceRanks||[])]).filter(x=>x!=null));
 $('deckInfo').textContent=sentence?items.length.toLocaleString()+' translated sentences · '+(sentences.length-items.length)+' need translation':config.wordOrder==='input'?items.length.toLocaleString()+' textbook cards':cards.length.toLocaleString()+' meaning & class cards · '+ranks.size.toLocaleString()+' original ranks';
 $('knownCount').textContent=studied.toLocaleString();$('knownCount').nextElementSibling.textContent=sentence?'Sentences studied':'Cards studied';
 $('accuracyCount').textContent=asked?Math.round(100*correct/asked)+'%':'—';
}
function renderJapanese(c,settings){
 const d=el('div','japanese');d.lang='ja';const lines=japaneseDisplay(c,settings);
 lines.forEach((s,i)=>{const p=el('span',i?'jp-sub':'jp-main',s);if(s===c.romaji)p.lang='ja-Latn';d.append(p)});return d;
}
function setProgress(){
 const unit=session.settings.practiceMode==='sentences'?'Sentence':'Question';
 $('progressText').textContent=unit+' '+Math.min(session.answered+1,session.total)+' of '+session.total;
 $('scoreText').textContent=session.correct+' correct';
 $('progress').max=session.total;$('progress').value=session.answered;
}
let speechActive=null;
function stopSpeech(){
 if('speechSynthesis' in window)window.speechSynthesis.cancel();
 if(speechActive){speechActive();speechActive=null}
}
function speak(text,lang,automatic=false){
 if(!text)return Promise.resolve();
 if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){
  if(!automatic)info('Speech is not available in this browser.');return Promise.resolve();
 }
 stopSpeech();
 return new Promise(resolve=>{
  const u=new SpeechSynthesisUtterance(text);u.lang=lang==='ja'?'ja-JP':'en-GB';
  const voices=speechSynthesis.getVoices().filter(v=>v.lang.toLowerCase().startsWith(lang));
  const voice=voices.find(v=>v.localService)||voices[0];if(voice)u.voice=voice;
  u.rate=lang==='ja'?.88:1;
  let finished=false, timeout;
  const finish=()=>{if(finished)return;finished=true;clearTimeout(timeout);if(speechActive===finish)speechActive=null;resolve()};
  speechActive=finish;
  u.onend=finish;u.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))info('Speech unavailable. Check that an '+(lang==='ja'?'offline Japanese':'English')+' voice is installed in your device settings.');finish()};
  timeout=setTimeout(()=>{if(!finished){speechSynthesis.cancel();finish()}},Math.min(30000,Math.max(4000,text.length*500)));
  try{speechSynthesis.speak(u)}catch(e){if(!automatic)info('Could not speak the text: '+e.message);finish()}
 });
}
function questionSpeech(){
 const s=session,c=s?.current?.target;if(!c)return;
 const lang=s.settings.direction==='ja-en'?'ja':'en';
 return {text:s.settings.practiceMode==='sentences'?c[lang]:lang==='ja'?(c.kana||c.kanji):c.english,lang};
}
function optionSpeech(c){
 const lang=session.settings.direction==='en-ja'?'ja':'en';
 return {lang,text:session.settings.practiceMode==='sentences'?c.text:lang==='ja'?(c.kana||c.kanji):c.english};
}
function updateVoiceToggle(){const on=session?.settings.autoSpeak??config.autoSpeak;$('toggleAuto').textContent='Auto voice '+(on?'on':'off');$('toggleAuto').setAttribute('aria-pressed',String(on))}
$('speakQuestion').addEventListener('click',()=>{const q=questionSpeech();if(q)speak(q.text,q.lang)});
$('toggleAuto').addEventListener('click',()=>{
 if(!session)return;
 session.settings.autoSpeak=!session.settings.autoSpeak;config.autoSpeak=session.settings.autoSpeak;$('autoSpeak').checked=config.autoSpeak;saveSettings();updateVoiceToggle();
 if(!config.autoSpeak)stopSpeech();else{const q=questionSpeech();if(q?.lang==='ja')speak(q.text,q.lang,true)}
});
async function start(){
 if(busy||session)return;
 readSettings();if(!Number.isInteger(config.count)||config.count<1||config.count>1000){info('Enter a whole number of questions from 1 to 1,000.');$('count').focus();return}
 if(config.practiceMode==='words'&&!config.kanji&&!config.kana&&!config.romaji){info('Choose at least one Japanese display option.');return}
 let total=config.count,pool=null;
 try{
  if(config.practiceMode==='sentences'){
   const ready=readySentences(sentences);
   if(!ready.length){info('Add and translate at least one sentence in Textbook first.');return}
   if(config.sentenceMode==='whole'&&ready.length<3){info('Whole-sentence practice needs at least three translated sentences with distinct answer texts.');return}
   total=Math.min(total,ready.length);
   if(config.sentenceMode==='words')pool=sentenceWordPool(sentences,cards,config.direction==='en-ja'?'ja':'en');
  }else if(config.wordOrder==='input'){
   const imported=cards.filter(c=>c.inputOrder!=null);if(!imported.length){info('Import or review textbook words before using input-order practice.');return}
   total=Math.min(total,imported.length);
  }
 }catch(e){info(e.message);return}
 saveSettings();info();session={total,answered:0,correct:0,presented:0,settings:{...config},usedGroups:new Set(),usedCards:new Set(),usedSentences:new Set(),pool,current:null,locked:false};
 lockSettings(true);setHidden('practiceSettings',true);show('quiz');updateVoiceToggle();await nextQuestion();
}
async function nextQuestion(){
 if(!session)return;
 if(session.answered>=session.total){finish(false);return}
 busy=true;session.locked=true;
 try{
  const isSentence=session.settings.practiceMode==='sentences';
  const selected=isSentence?pickSentence(sentences,session.settings,session.usedSentences,session.pool):session.settings.wordOrder==='input'?pickOrderedWord(index,session.settings,session.usedGroups,session.usedCards):pickQuestion(index,session.settings,session.usedGroups,session.usedCards);
  if(!selected){info('Not enough non-ambiguous answer choices are available for another question.');finish(true);return}
  const updated={...selected.target,asked:selected.target.asked+1};
  if(isSentence)await saveSentence(updated);else await saveCard(updated);
  Object.assign(selected.target,updated);
  if(!session)return;
  session.presented++;session.current=selected;session.locked=false;renderQuestion(true);
 }catch(e){info('Could not save the next question: '+e.message);finish(true)}finally{busy=false}
}
function correctOption(c,current,isSentence){return isSentence?c.correct:c.id===current.target.id}
function renderQuestion(newQuestion=false){
 const current=session.current,{target,options}=current,settings=session.settings;
 const japanese=settings.direction==='ja-en',isSentence=settings.practiceMode==='sentences';
 $('promptLabel').textContent=isSentence?(current.steps?'Build the saved translation':'Choose the correct translation'):japanese?'Choose the English meaning':'Choose the Japanese translation';
 const word=$('word');word.replaceChildren();word.classList.toggle('sentence-prompt',isSentence);
 if(isSentence){word.textContent=target[japanese?'ja':'en'];word.lang=japanese?'ja':'en'}
 else if(japanese){word.lang='ja';word.append(renderJapanese(target,settings))}else{word.lang='en';word.textContent=target.english}
 $('wordClass').textContent=isSentence?'Input order '+target.inputOrder:target.pos;
 const build=$('sentenceBuild');build.hidden=!current.steps;build.replaceChildren();
 if(current.steps){
  const text=target[japanese?'en':'ja'],step=current.steps[current.step];
  build.append(el('span','sentence-build-label','Part '+(current.step+1)+' of '+current.steps.length));
  build.append(el('span','sentence-prefix',text.slice(0,step.start)+' …'));
 }
 $('answers').replaceChildren();$('feedback').textContent=' ';$('feedback').className='feedback';
 options.forEach((c,i)=>{
  const row=el('div','answer-row'+(isSentence?' sentence-answer':''));
  const b=el('button','answer');b.type='button';b.dataset.card=c.id;
  const key=el('span','key',String(i+1));key.setAttribute('aria-hidden','true');
  const label=el('span','choice-label');
  if(isSentence){label.textContent=c.text;label.lang=japanese?'en':'ja'}
  else if(japanese)label.textContent=c.english;else label.append(renderJapanese(c,settings));
  const mark=el('span','answer-icon');mark.setAttribute('aria-hidden','true');
  b.append(key,label,mark);b.addEventListener('click',()=>answer(i));
  const listen=el('button','listen','🔊');listen.type='button';listen.title='Read answer '+(i+1)+' aloud';listen.setAttribute('aria-label',listen.title);
  listen.addEventListener('click',()=>{const a=optionSpeech(c);speak(a.text,a.lang)});
  row.append(b,listen);$('answers').append(row);
 });
 setProgress();word.focus({preventScroll:true});
 if(newQuestion&&settings.autoSpeak&&japanese){const q=questionSpeech();speak(q.text,q.lang,true)}
}
async function answer(i){
 if(!session||!session.current||session.locked||busy)return;
 const s=session,current=s.current,chosen=current.options[i];if(!chosen)return;
 s.locked=true;busy=true;
 const isSentence=s.settings.practiceMode==='sentences',correct=correctOption(chosen,current,isSentence);
 for(const b of $('answers').querySelectorAll('.answer')){
  b.disabled=true;
  const option=current.options.find(o=>o.id===b.dataset.card);
  if(correctOption(option,current,isSentence)){b.classList.add('correct');b.querySelector('.answer-icon').textContent='✓'}
  else if(b.dataset.card===chosen.id){b.classList.add('wrong');b.querySelector('.answer-icon').textContent='×'}
 }
 $('feedback').textContent=correct?'Correct!':'Incorrect — correct answer highlighted.';
 $('feedback').className='feedback '+(correct?'good':'bad');
 const delay=new Promise(resolve=>setTimeout(resolve,400)),actual=current.options.find(c=>correctOption(c,current,isSentence));
 const speech=s.settings.autoSpeak&&s.settings.direction==='en-ja'?speak(optionSpeech(actual).text,'ja',true):Promise.resolve();
 try{
  let finalPart=true,fullCorrect=correct;
  if(isSentence&&current.steps){
   current.allCorrect=current.allCorrect&&correct;
   finalPart=current.step===current.steps.length-1;fullCorrect=current.allCorrect;
   if(finalPart){
    $('sentenceBuild').querySelector('.sentence-prefix').textContent=current.target[s.settings.direction==='en-ja'?'ja':'en'];
    $('feedback').textContent=fullCorrect?'Sentence correct!':correct?'Sentence incorrect — an earlier part was wrong.':'Sentence incorrect — correct answer highlighted.';
    $('feedback').className='feedback '+(fullCorrect?'good':'bad');
   }
  }
  if(finalPart){
   if(fullCorrect){const updated={...current.target,correct:current.target.correct+1};if(isSentence)await saveSentence(updated);else await saveCard(updated);Object.assign(current.target,updated);s.correct++}
   s.answered++;$('scoreText').textContent=s.correct+' correct';$('progress').value=s.answered;
  }
  await Promise.all([delay,speech]);
  if(session!==s)return;
  if(!finalPart){current.step++;current.options=current.steps[current.step].options;s.locked=false;renderQuestion(false)}
  else await nextQuestion();
 }catch(e){info('Could not save your answer: '+e.message);finish(true)}finally{busy=false}
}
function finish(early){
 if(!session)return;
 const s=session;session=null;stopSpeech();clearTimeout(timer);lockSettings(false);setHidden('practiceSettings',false);updateOverview();
 $('resultScore').textContent=s.correct+' / '+s.answered;
 const unanswered=s.presented-s.answered;
 $('resultText').textContent=(early?'Ended early. ':'')+(s.answered?Math.round(s.correct/s.answered*100)+'% correct. ':'No complete answers submitted. ')+(unanswered?'The unfinished question is counted as asked.':'Your progress has been saved.');
 show('result');
}
$('start').addEventListener('click',start);$('again').addEventListener('click',start);$('back').addEventListener('click',()=>{show('welcome');info()});
$('end').addEventListener('click',()=>{if(!busy)finish(true);else if(session&&session.locked){stopSpeech();info('Wait for the current answer to finish saving.')}});
document.addEventListener('keydown',e=>{if(view==='practice'&&session&&/^[123]$/.test(e.key)&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();answer(Number(e.key)-1)}});
function setView(v){
 if(session||busy)return;stopSpeech();view=v;setHidden('practiceView',v!=='practice');setHidden('vocabView',v!=='vocab');setHidden('textbookView',v!=='textbook');
 for(const [id,val] of [['practiceTab','practice'],['vocabTab','vocab'],['textbookTab','textbook']]){
  $(id).classList.toggle('active',v===val);$(id).setAttribute('aria-current',v===val?'page':'false');
 }
 if(v==='vocab'){populateClasses();renderVocab()}else if(v==='textbook'){updateStudyBadges();renderReview();renderSentences()}else updateOverview();
}
$('practiceTab').addEventListener('click',()=>setView('practice'));$('vocabTab').addEventListener('click',()=>setView('vocab'));$('textbookTab').addEventListener('click',()=>setView('textbook'));
function populateClasses(){
 const select=$('classFilter'),old=select.value;select.replaceChildren(new Option('All classes',''));
 for(const p of [...new Set(cards.map(c=>c.pos))].sort())select.append(new Option(p,p));
 select.value=[...select.options].some(o=>o.value===old)?old:'';
}
const value=(c,k)=>k==='accuracy'?(c.asked?c.correct/c.asked:null):k==='kanji'?(c.kanji||c.kana):c[k];
function renderVocab(){
 const q=norm($('search').value),cls=$('classFilter').value,filter=$('progressFilter').value;
 const filtered=cards.filter(c=>(!q||[c.kanji,c.kana,c.romaji,c.english,c.pos].some(s=>norm(s).includes(q)))&&(!cls||c.pos===cls)&&(!filter||(filter==='new'&&!c.asked)||(filter==='weak'&&c.asked>c.correct)||(filter==='review'&&['review','approximate'].includes(c.classification))||(filter==='ordered'&&c.inputOrder!=null)));
 filtered.sort((a,b)=>{const x=value(a,sortKey),y=value(b,sortKey);if(x==null&&y!=null)return 1;if(x!=null&&y==null)return -1;if(x==null&&y==null)return (a.sourceRank??Infinity)-(b.sourceRank??Infinity)||a.english.localeCompare(b.english);const r=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ja');return sortDir*r||(a.sourceRank??Infinity)-(b.sourceRank??Infinity)||a.english.localeCompare(b.english)});
 const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));page=Math.min(page,pages-1);
 $('vocabSummary').textContent=cards.length.toLocaleString()+' cards · '+cards.filter(c=>c.asked>0).length.toLocaleString()+' studied';
 $('vocabRows').replaceChildren();
 for(const c of filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
  const tr=el('tr');
  const rank=el('td','num',c.inputOrder==null?'—':String(c.inputOrder));const corpus=el('td','num',c.corpusRank==null?'—':String(c.corpusRank)); if(c.frequencyForm)corpus.title='Frequency of written form: '+c.frequencyForm;
  const jp=el('td','jp-cell');jp.append(el('div','jp-cell-primary',c.kanji||c.kana));
  if(c.kanji&&c.kana!==c.kanji)jp.append(el('small','',c.kana));jp.append(el('small','',c.romaji));tr.append(jp,el('td','english-cell',c.english));
  const pos=el('td','class-cell',c.pos);if(['review','approximate'].includes(c.classification))pos.append(el('small','flag',c.classification==='review'?'Review':'Approximate'));tr.append(pos);
  tr.append(el('td','num',String(c.asked)),el('td','num',String(c.correct)),el('td','num',c.asked?Math.round(100*c.correct/c.asked)+'%':'—'),rank,corpus);$('vocabRows').append(tr);
 }
 $('pageInfo').textContent=filtered.length?((page*PAGE_SIZE+1)+'–'+Math.min(filtered.length,(page+1)*PAGE_SIZE)+' of '+filtered.length):'No matching cards';
 $('prevPage').disabled=page===0;$('nextPage').disabled=page===pages-1;
 for(const b of document.querySelectorAll('[data-sort]')){
  const selected=b.dataset.sort===sortKey;b.parentElement.setAttribute('aria-sort',selected?(sortDir===1?'ascending':'descending'):'none');
  const labels={inputOrder:'Input order',corpusRank:'Corpus rank',kanji:'Japanese',english:'English',pos:'Class',asked:'Asked',correct:'Correct',accuracy:'%'};
  b.textContent=labels[b.dataset.sort]+(selected?(sortDir===1?' ↑':' ↓'):'');
 }
}
for(const id of ['search','classFilter','progressFilter'])$(id).addEventListener(id==='search'?'input':'change',()=>{page=0;renderVocab()});
for(const b of document.querySelectorAll('[data-sort]'))b.addEventListener('click',()=>{sortDir=sortKey===b.dataset.sort?-sortDir:1;sortKey=b.dataset.sort;page=0;renderVocab()});
function changeVocabPage(delta){
 page+=delta;
 renderVocab();
 const scroller=document.querySelector('.table-scroll');
 // Reset the inner list, and bring the table itself back into the viewport.
 scroller.scrollTop=0;
 scroller.scrollIntoView({block:'start',inline:'nearest',behavior:'auto'});
}
$('prevPage').addEventListener('click',()=>changeVocabPage(-1));$('nextPage').addEventListener('click',()=>changeVocabPage(1));
$('exportDb').addEventListener('click',async()=>{
 try{
  const saved=await snapshot(),backup={format:'nihongo-db',version:2,exportedAt:new Date().toISOString(),...saved};
  const a=el('a');const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));a.href=url;a.download='nihongo-db-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);info('Database backup exported.');
 }catch(e){info('Export failed: '+e.message)}
});
$('importDb').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async()=>{
 const file=$('file').files[0];$('file').value='';if(!file)return;
 if(file.size>50*1024*1024){info('Backup file is too large.');return}
 try{
  const imported=validateStudyBackup(JSON.parse(await file.text()));
  if(!confirm('Replace the current database with '+imported.cards.length.toLocaleString()+' vocabulary cards, '+imported.pending.length+' review items and '+imported.sentences.length+' sentences from this backup? Existing progress and textbook data will be overwritten. Export a backup first if needed.'))return;
  busy=true;$('importDb').disabled=$('exportDb').disabled=true;
  await replaceStudy(imported);assignCards(imported.cards);pending=imported.pending;sentences=imported.sentences;sequence=imported.sequence;
  populateClasses();page=0;renderVocab();updateOverview();updateStudyBadges();info('Database imported successfully.');
 }catch(e){info('Database import failed: '+e.message)}
 finally{busy=false;$('importDb').disabled=$('exportDb').disabled=false}
});
let textbookPanel='import',reviewPage=0,reviewId=null,sentencePage=0,sentenceEditId=null;
const STUDY_PAGE=30;
function updateStudyBadges(){
 $('reviewBadge').textContent=String(pending.length);
 $('sentenceSummary').textContent=sentences.length+' saved · '+readySentences(sentences).length+' translated · '+sentences.filter(s=>s.asked>0).length+' studied';
}
function showTextbook(panel){
 textbookPanel=panel;for(const [key,tab,panelId] of [['import','importWordsTab','importWordsPanel'],['review','reviewWordsTab','reviewWordsPanel'],['sentences','sentencesTab','sentencesPanel']]){
  $(tab).classList.toggle('active',panel===key);$(tab).setAttribute('aria-pressed',String(panel===key));setHidden(panelId,panel!==key);
 }
 if(panel==='review')renderReview();if(panel==='sentences')renderSentences();info();
}
$('importWordsTab').addEventListener('click',()=>showTextbook('import'));
$('reviewWordsTab').addEventListener('click',()=>showTextbook('review'));
$('sentencesTab').addEventListener('click',()=>showTextbook('sentences'));
function tokensFromEditor(){return $('importTokens').value.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)}
function updateTokenPreview(){
 const tokens=tokensFromEditor();if(!tokens.length){$('tokenPreview').textContent='';return}
 if(tokens.length>20000){$('tokenPreview').textContent='Too many tokens. Split this into smaller passages.';return}
 const data=previewTokens(tokens,$('importLanguage').value,cards,pending);
 $('tokenPreview').textContent=tokens.length+' tokens · '+data.filter(t=>t.matches).length+' recognised · '+data.filter(t=>t.queued&&!t.matches).length+' already queued · '+data.filter(t=>!t.matches&&!t.queued).length+' unmatched occurrences. Repeated words are saved only once.';
}
$('splitWords').addEventListener('click',()=>{
 try{
  const text=$('passage').value;if(text.length>200000)throw Error('Split very long passages into smaller pieces.');
  const tokens=tokenize(text,$('importLanguage').value);
  if(!tokens.length){info('Enter some text to split.');return}
  $('importTokens').value=tokens.join('\n');updateTokenPreview();info();
 }catch(e){info(e.message)}
});
$('importTokens').addEventListener('input',updateTokenPreview);$('importLanguage').addEventListener('change',updateTokenPreview);
$('addWords').addEventListener('click',async()=>{
 if(busy||session)return;
 busy=true;
 try{
  const changes=importTokens(tokensFromEditor(),$('importLanguage').value,cards,pending,sequence);
  await replaceStudy({cards:changes.cards,pending:changes.pending,sequence:changes.sequence});
  assignCards(changes.cards);pending=changes.pending;sequence=changes.sequence;
  updateTokenPreview();updateStudyBadges();updateOverview();renderReview();populateClasses();
  info('Saved: '+changes.assigned+' existing cards assigned input order, '+changes.added+' new review items, '+changes.unchanged+' repeated or previously ordered tokens unchanged.');
 }catch(e){info('Could not import words: '+e.message)}finally{busy=false}
});
function renderReview(){
 const q=norm($('reviewSearch').value),filtered=pending.filter(p=>!q||norm(p.text).includes(q)).sort((a,b)=>a.inputOrder-b.inputOrder);
 const pages=Math.max(1,Math.ceil(filtered.length/STUDY_PAGE));reviewPage=Math.max(0,Math.min(reviewPage,pages-1));
 const rows=$('reviewRows');rows.replaceChildren();
 if(!filtered.length)rows.append(el('p','muted small',pending.length?'No matching review items.':'No words waiting for review.'));
 for(const p of filtered.slice(reviewPage*STUDY_PAGE,(reviewPage+1)*STUDY_PAGE)){
  const row=el('div','study-row'),content=el('div','study-content'),word=el('div','study-word',p.text);
  word.lang=p.lang;content.append(word,el('div','study-meta','Input order '+p.inputOrder+' · '+(p.lang==='ja'?'Japanese':'English')));
  const b=el('button','', 'Review');b.type='button';b.addEventListener('click',()=>editReview(p));row.append(content,b);rows.append(row);
 }
 $('reviewPageInfo').textContent=filtered.length?(reviewPage*STUDY_PAGE+1)+'–'+Math.min(filtered.length,(reviewPage+1)*STUDY_PAGE)+' of '+filtered.length:'0 words';
 $('reviewPrev').disabled=reviewPage===0;$('reviewNext').disabled=reviewPage===pages-1;
}
function editReview(entry){
 reviewId=entry.id;$('reviewTitle').textContent='Complete word · '+entry.inputOrder;
 const kanaOnly=entry.lang==='ja'&&/^[\p{Script=Hiragana}\p{Script=Katakana}ー\s]+$/u.test(entry.text);
 $('reviewKanji').value=entry.lang==='ja'&&!kanaOnly?entry.text:'';
 $('reviewKana').value=kanaOnly?entry.text:'';$('reviewRomaji').value=kanaOnly?romanizeKana(entry.text):'';
 $('reviewEnglish').value=entry.lang==='en'?entry.text:'';
 const pos=$('reviewPos');pos.replaceChildren();
 for(const name of [...new Set(['Unclassified',...cards.map(c=>c.pos),'Particle','Expression','Conjunction','Interjection','Number','Counter','Pronoun','Prenominal','Suru verb','Verb','Noun','I-adjective','Na-adjective','Adverb'])].sort())pos.append(new Option(name,name));
 pos.value='Unclassified';setHidden('reviewEditor',false);$('reviewEditor').scrollIntoView({block:'start'});
}
function closeReview(){reviewId=null;setHidden('reviewEditor',true)}
$('reviewSearch').addEventListener('input',()=>{reviewPage=0;renderReview()});
for(const [id,delta] of [['reviewPrev',-1],['reviewNext',1]])$(id).addEventListener('click',()=>{reviewPage+=delta;renderReview();$('reviewWordsPanel').scrollIntoView({block:'start'})});
$('cancelReview').addEventListener('click',closeReview);
$('makeRomaji').addEventListener('click',()=>{const value=romanizeKana($('reviewKana').value);if(value)$('reviewRomaji').value=value;else info('Enter kana first. Rōmaji can also be typed manually.')});
$('saveReview').addEventListener('click',async()=>{
 if(busy||session)return;
 busy=true;
 try{
  const entry=pending.find(p=>p.id===reviewId);
  const changes=completeWord(entry,{kanji:$('reviewKanji').value,kana:$('reviewKana').value,romaji:$('reviewRomaji').value,english:$('reviewEnglish').value,pos:$('reviewPos').value},cards,pending);
  await replaceStudy({cards:changes.cards,pending:changes.pending,sequence});
  assignCards(changes.cards);pending=changes.pending;closeReview();renderReview();updateOverview();updateStudyBadges();populateClasses();info(changes.merged?'Existing card updated; its previous input order and results were preserved.':'Word saved to vocabulary with its original input order.');
 }catch(e){info('Could not save word: '+e.message)}finally{busy=false}
});
function cancelSentenceEdit(clear=true){
 sentenceEditId=null;$('sentenceFormTitle').textContent='Add a sentence';$('saveSentence').textContent='Add sentence';setHidden('cancelSentence',true);
 if(clear){$('sentenceJa').value='';$('sentenceEn').value=''}
}
function editSentence(s){
 sentenceEditId=s.id;$('sentenceJa').value=s.ja;$('sentenceEn').value=s.en;
 $('sentenceFormTitle').textContent='Edit sentence · '+s.inputOrder;$('saveSentence').textContent='Save changes';setHidden('cancelSentence',false);
 $('sentenceFormTitle').scrollIntoView({block:'start'});
}
function renderSentences(){
 updateStudyBadges();
 const q=norm($('sentenceSearch').value),filter=$('sentenceFilter').value;
 const filtered=sentences.filter(s=>(!q||norm(s.ja).includes(q)||norm(s.en).includes(q))&&(!filter||(filter==='ready'&&s.en)||(filter==='draft'&&!s.en))).sort((a,b)=>a.inputOrder-b.inputOrder);
 const pages=Math.max(1,Math.ceil(filtered.length/STUDY_PAGE));sentencePage=Math.max(0,Math.min(sentencePage,pages-1));
 const rows=$('sentenceRows');rows.replaceChildren();
 if(!filtered.length)rows.append(el('p','muted small',sentences.length?'No matching sentences.':'No sentences yet. Add one above.'));
 for(const s of filtered.slice(sentencePage*STUDY_PAGE,(sentencePage+1)*STUDY_PAGE)){
  const row=el('div','study-row'),content=el('div','study-content'),ja=el('div','study-word',s.ja);ja.lang='ja';
  content.append(el('div','study-meta','Input order '+s.inputOrder+' · Asked '+s.asked+' · Correct '+s.correct),ja,el('div','study-translation '+(s.en?'':'muted'),s.en||'Needs translation'));
  const actions=el('div','study-actions'),edit=el('button','','Edit'),speakButton=el('button','listen','🔊');
  edit.type=speakButton.type='button';speakButton.title='Read Japanese sentence aloud';speakButton.setAttribute('aria-label',speakButton.title);
  edit.addEventListener('click',()=>editSentence(s));speakButton.addEventListener('click',()=>speak(s.ja,'ja'));
  actions.append(edit,speakButton);row.append(content,actions);rows.append(row);
 }
 $('sentencePageInfo').textContent=filtered.length?(sentencePage*STUDY_PAGE+1)+'–'+Math.min(filtered.length,(sentencePage+1)*STUDY_PAGE)+' of '+filtered.length:'0 sentences';
 $('sentencePrev').disabled=sentencePage===0;$('sentenceNext').disabled=sentencePage===pages-1;
}
async function commitSentencePairs(pairs){
 const result=addSentences(pairs,sentences,sequence);
 await replaceStudy({sentences:result.sentences,sequence:result.sequence});
 sentences=result.sentences;sequence=result.sequence;renderSentences();updateOverview();info('Saved '+result.added+' new sentences, filled '+result.filled+' translations, left '+result.unchanged+' existing sentences unchanged.');
}
$('saveSentence').addEventListener('click',async()=>{
 if(busy||session)return;
 busy=true;
 try{
  const ja=$('sentenceJa').value.trim(),en=$('sentenceEn').value.trim();
  if(sentenceEditId){
   if(!ja||ja.length>5000||en.length>5000)throw Error('Enter a Japanese sentence (maximum 5,000 characters).');
   const existing=sentences.find(s=>s.id===sentenceEditId);if(!existing)throw Error('Sentence is missing.');
   if(sentences.some(s=>s.id!==existing.id&&norm(s.ja)===norm(ja)))throw Error('That Japanese sentence is already saved.');
   const updated={...existing,ja,en};await saveSentence(updated);Object.assign(existing,updated);renderSentences();updateOverview();info('Sentence updated. Input order and review counts preserved.');
  }else await commitSentencePairs([{ja,en}]);
  cancelSentenceEdit();
 }catch(e){info('Could not save sentence: '+e.message)}finally{busy=false}
});
$('cancelSentence').addEventListener('click',()=>cancelSentenceEdit());
$('addSentenceBatch').addEventListener('click',async()=>{
 if(busy||session)return;
 busy=true;
 try{
  const pairs=$('sentenceBatch').value.split(/\r?\n/).filter(l=>l.trim()).map(line=>{const [ja,...en]=line.split('\t');return {ja,en:en.join('\t')}});
  await commitSentencePairs(pairs);$('sentenceBatch').value='';
 }catch(e){info('Could not import sentences: '+e.message)}finally{busy=false}
});
for(const [id,event] of [['sentenceSearch','input'],['sentenceFilter','change']])$(id).addEventListener(event,()=>{sentencePage=0;renderSentences()});
for(const [id,delta] of [['sentencePrev',-1],['sentenceNext',1]])$(id).addEventListener('click',()=>{sentencePage+=delta;renderSentences();$('sentenceSummary').scrollIntoView({block:'start'})});

let installPrompt;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;$('installHint').hidden=true});
$('install').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('install').hidden=true}});
window.addEventListener('appinstalled',()=>{$('install').hidden=true;$('installHint').hidden=true});
if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)$('installHint').hidden=true;
if('serviceWorker' in navigator){
 navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offlineState').textContent='Offline ready · saved on this device'}).catch(()=>{$('offlineState').textContent='Offline cache not ready; use HTTPS or localhost'});
}else $('offlineState').textContent='Offline install unavailable; use HTTPS or localhost';
initialize().catch(e=>{info('Could not open vocabulary: '+e.message);$('loading').textContent='Please reload after checking that the app files are available and storage is enabled.'});

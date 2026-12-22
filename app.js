import {indexDeck,pickQuestion,japaneseDisplay,validateBackup,norm} from './core.js';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const setHidden=(id,hidden)=>{$(id).hidden=hidden};
const defaultSettings={direction:'en-ja',kanji:true,kana:true,romaji:true,count:20};
let config={...defaultSettings}, db, cards=[], index, session=null, view='practice', busy=false, timer=null;
let sortKey='sourceRank',sortDir=1,page=0;
const PAGE_SIZE=50;
const settingInputs=[...document.querySelectorAll('input[name=direction]'),$('kanji'),$('kana'),$('romaji'),$('count')];
const info=(text='')=>{$('status').textContent=text;$('status').hidden=!text};
function loadSettings(){try{config={...defaultSettings,...JSON.parse(localStorage.getItem('nihongo-settings')||'{}')}}catch{config={...defaultSettings}}if(!['en-ja','ja-en'].includes(config.direction))config.direction='en-ja';for(const k of ['kanji','kana','romaji'])config[k]=!!config[k];if(!config.kanji&&!config.kana&&!config.romaji)config.kana=true;config.count=Math.max(1,Math.min(1000,Math.floor(Number(config.count)||20)))}
function applySettings(){document.querySelector('input[name=direction][value="'+config.direction+'"]').checked=true;for(const key of ['kanji','kana','romaji'])$(key).checked=config[key];$('count').value=config.count}
function readSettings(){config.direction=document.querySelector('input[name=direction]:checked').value;for(const k of ['kanji','kana','romaji'])config[k]=$(k).checked;config.count=Number($('count').value)}
function saveSettings(){try{localStorage.setItem('nihongo-settings',JSON.stringify(config))}catch{}}
for(const input of settingInputs)input.addEventListener('change',()=>{const old={...config};readSettings();if(!config.kanji&&!config.kana&&!config.romaji){config=old;applySettings();info('Choose at least one Japanese display option.');return}info();if(Number.isInteger(config.count)&&config.count>=1&&config.count<=1000)saveSettings()});
function lockSettings(lock){for(const i of settingInputs)i.disabled=lock;$('vocabTab').disabled=lock;$('practiceTab').disabled=lock}
function show(stage){for(const id of ['loading','welcome','quiz','result'])setHidden(id,id!==stage)}
function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error('Database request failed.'))})}
function done(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Database write failed.'))})}
async function openDb(){
 if(!('indexedDB' in window))throw Error('IndexedDB is unavailable in this browser.');
 const r=indexedDB.open('nihongo-quiz-v1',1);
 r.onupgradeneeded=()=>r.result.createObjectStore('cards',{keyPath:'id'});
 r.onblocked=()=>info('Close other tabs of this app to finish opening the database.');
 return request(r);
}
async function allCards(){const tx=db.transaction('cards','readonly');return request(tx.objectStore('cards').getAll())}
async function replaceCards(newCards){const tx=db.transaction('cards','readwrite'),completed=done(tx),s=tx.objectStore('cards');s.clear();for(const c of newCards)s.put(c);await completed}
async function saveCard(c){const tx=db.transaction('cards','readwrite'),completed=done(tx);tx.objectStore('cards').put(c);await completed}
function assignCards(a){cards=a;index=indexDeck(a)}
async function initialize(){
 loadSettings();applySettings();lockSettings(true);
 db=await openDb();
 let existing=await allCards();
 if(!existing.length){
  const r=await fetch('./vocab.json');if(!r.ok)throw Error('The vocabulary file could not be loaded.');
  const seed=await r.json();
  existing=seed.map(c=>({...c,asked:0,correct:0}));
  validateBackup({format:'nihongo-db',version:1,cards:existing});
  await replaceCards(existing);
 }
 assignCards(existing);updateOverview();populateClasses();lockSettings(false);show('welcome');
}
function updateOverview(){
 const asked=cards.reduce((n,c)=>n+c.asked,0),correct=cards.reduce((n,c)=>n+c.correct,0),studied=cards.filter(c=>c.asked>0).length;
 const ranks=new Set(cards.flatMap(c=>[c.sourceRank,...(c.alsoSourceRanks||[])]));
 $('deckInfo').textContent=cards.length.toLocaleString()+' meaning & class cards · '+ranks.size.toLocaleString()+' original ranks';
 $('knownCount').textContent=studied.toLocaleString();$('accuracyCount').textContent=asked?Math.round(100*correct/asked)+'%':'—';
}
function renderJapanese(c,settings){
 const d=el('div','japanese');d.lang='ja';const lines=japaneseDisplay(c,settings);
 lines.forEach((s,i)=>{const p=el('span',i?'jp-sub':'jp-main',s);if(s===c.romaji)p.lang='ja-Latn';d.append(p)});return d;
}
function setProgress(){
 $('progressText').textContent='Question '+Math.min(session.answered+1,session.total)+' of '+session.total;
 $('scoreText').textContent=session.correct+' correct';
 $('progress').max=session.total;$('progress').value=session.answered;
}
async function start(){
 if(busy||session)return;
 readSettings();if(!Number.isInteger(config.count)||config.count<1||config.count>1000){info('Enter a whole number of questions from 1 to 1,000.');$('count').focus();return}
 if(!config.kanji&&!config.kana&&!config.romaji){info('Choose at least one Japanese display option.');return}
 saveSettings();info();session={total:config.count,answered:0,correct:0,presented:0,settings:{...config},usedGroups:new Set(),usedCards:new Set(),current:null,locked:false};
 lockSettings(true);show('quiz');await nextQuestion();
}
async function nextQuestion(){
 if(!session)return;
 if(session.answered>=session.total){finish(false);return}
 busy=true;session.locked=true;
 try{
  const selected=pickQuestion(index,session.settings,session.usedGroups,session.usedCards);
  if(!selected){info('Not enough non-ambiguous answer choices are available in this database.');finish(true);return}
  // Increment when presented, not when answered. Persist before showing it.
  const updated={...selected.target,asked:selected.target.asked+1};
  await saveCard(updated); Object.assign(selected.target,updated);
  if(!session)return;
  session.presented++;session.current=selected;session.locked=false;
  renderQuestion();
 }catch(e){info('Could not save the next question: '+e.message);finish(true)}
 finally{busy=false}
}
function renderQuestion(){
 const {target,options}=session.current,settings=session.settings;
 const japanese=settings.direction==='ja-en';
 $('promptLabel').textContent=japanese?'Choose the English meaning':'Choose the Japanese translation';
 const word=$('word');word.replaceChildren();
 if(japanese)word.append(renderJapanese(target,settings));else word.textContent=target.english;
 $('wordClass').textContent=target.pos;
 $('answers').replaceChildren();$('feedback').textContent='\u00a0';$('feedback').className='feedback';
 options.forEach((c,i)=>{
  const b=el('button','answer');b.type='button';b.dataset.card=c.id;
  const key=el('span','key',String(i+1));key.setAttribute('aria-hidden','true');
  const label=el('span','choice-label');if(japanese)label.textContent=c.english;else label.append(renderJapanese(c,settings));
  const mark=el('span','answer-icon');mark.setAttribute('aria-hidden','true');
  b.append(key,label,mark);b.addEventListener('click',()=>answer(i));$('answers').append(b);
 });
 setProgress();word.focus({preventScroll:true});
}
async function answer(i){
 if(!session||!session.current||session.locked||busy)return;
 const s=session,current=s.current,chosen=current.options[i];if(!chosen)return;
 s.locked=true;busy=true;
 const correct=chosen.id===current.target.id;
 for(const b of $('answers').children){
  b.disabled=true;
  if(b.dataset.card===current.target.id){b.classList.add('correct');b.querySelector('.answer-icon').textContent='✓'}
  else if(b.dataset.card===chosen.id){b.classList.add('wrong');b.querySelector('.answer-icon').textContent='×'}
 }
 $('feedback').textContent=correct?'Correct!':'Incorrect — correct answer highlighted.';
 $('feedback').className='feedback '+(correct?'good':'bad');
 // The 400 ms display period starts immediately; do not move on until the
 // database transaction has committed as well.
 const delay=new Promise(resolve=>setTimeout(resolve,400));
 try{
  if(correct){const updated={...current.target,correct:current.target.correct+1};await saveCard(updated);Object.assign(current.target,updated);s.correct++}
  s.answered++;
  $('scoreText').textContent=s.correct+' correct';$('progress').value=s.answered;
  await delay;
  if(session===s)await nextQuestion();
 }catch(e){info('Could not save your answer: '+e.message);finish(true)}
 finally{busy=false}
}
function finish(early){
 if(!session)return;
 const s=session;session=null;clearTimeout(timer);lockSettings(false);updateOverview();
 $('resultScore').textContent=s.correct+' / '+s.answered;
 const unanswered=s.presented-s.answered;
 $('resultText').textContent=(early?'Ended early. ':'')+(s.answered?Math.round(s.correct/s.answered*100)+'% correct. ':'No answers submitted. ')+(unanswered?'The displayed unanswered card is counted as asked.':'Your progress has been saved.');
 show('result');
}
$('start').addEventListener('click',start);$('again').addEventListener('click',start);$('back').addEventListener('click',()=>{show('welcome');info()});
$('end').addEventListener('click',()=>{if(!busy)finish(true);else if(session&&session.locked)info('Wait for the current answer to finish saving.')});
document.addEventListener('keydown',e=>{if(view==='practice'&&session&&/^[123]$/.test(e.key)&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();answer(Number(e.key)-1)}});
function setView(v){
 if(session||busy)return;view=v;setHidden('practiceView',v!=='practice');setHidden('vocabView',v!=='vocab');
 $('practiceTab').classList.toggle('active',v==='practice');$('vocabTab').classList.toggle('active',v==='vocab');
 $('practiceTab').setAttribute('aria-current',v==='practice'?'page':'false');$('vocabTab').setAttribute('aria-current',v==='vocab'?'page':'false');
 if(v==='vocab'){populateClasses();renderVocab()}else updateOverview();
}
$('practiceTab').addEventListener('click',()=>setView('practice'));$('vocabTab').addEventListener('click',()=>setView('vocab'));
function populateClasses(){
 const select=$('classFilter'),old=select.value;select.replaceChildren(new Option('All classes',''));
 for(const p of [...new Set(cards.map(c=>c.pos))].sort())select.append(new Option(p,p));
 select.value=[...select.options].some(o=>o.value===old)?old:'';
}
const value=(c,k)=>k==='accuracy'?(c.asked?c.correct/c.asked:null):k==='kanji'?(c.kanji||c.kana):c[k];
function renderVocab(){
 const q=norm($('search').value),cls=$('classFilter').value,filter=$('progressFilter').value;
 const filtered=cards.filter(c=>(!q||[c.kanji,c.kana,c.romaji,c.english,c.pos].some(s=>norm(s).includes(q)))&&(!cls||c.pos===cls)&&(!filter||(filter==='new'&&!c.asked)||(filter==='weak'&&c.asked>c.correct)||(filter==='review'&&['review','approximate'].includes(c.classification))));
 filtered.sort((a,b)=>{const x=value(a,sortKey),y=value(b,sortKey);if(x==null)return y==null?0:1;if(y==null)return -1;const r=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ja');return sortDir*r||a.sourceRank-b.sourceRank||a.english.localeCompare(b.english)});
 const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));page=Math.min(page,pages-1);
 $('vocabSummary').textContent=cards.length.toLocaleString()+' cards · '+cards.filter(c=>c.asked>0).length.toLocaleString()+' studied';
 $('vocabRows').replaceChildren();
 for(const c of filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
  const tr=el('tr');
  const rank=el('td','num',String(c.sourceRank));if(c.alsoSourceRanks?.length)rank.title='Also listed at '+c.alsoSourceRanks.join(', ');const corpus=el('td','num',c.corpusRank==null?'—':String(c.corpusRank)); if(c.frequencyForm)corpus.title='Frequency of written form: '+c.frequencyForm;
  const jp=el('td','jp-cell');jp.append(el('div','jp-cell-primary',c.kanji||c.kana));
  if(c.kanji&&c.kana!==c.kanji)jp.append(el('small','',c.kana));jp.append(el('small','',c.romaji));tr.append(jp,el('td','english-cell',c.english));
  const pos=el('td','class-cell',c.pos);if(['review','approximate'].includes(c.classification))pos.append(el('small','flag',c.classification==='review'?'Review':'Approximate'));tr.append(pos);
  tr.append(el('td','num',String(c.asked)),el('td','num',String(c.correct)),el('td','num',c.asked?Math.round(100*c.correct/c.asked)+'%':'—'),rank,corpus);$('vocabRows').append(tr);
 }
 $('pageInfo').textContent=filtered.length?((page*PAGE_SIZE+1)+'–'+Math.min(filtered.length,(page+1)*PAGE_SIZE)+' of '+filtered.length):'No matching cards';
 $('prevPage').disabled=page===0;$('nextPage').disabled=page===pages-1;
 for(const b of document.querySelectorAll('[data-sort]')){
  const selected=b.dataset.sort===sortKey;b.parentElement.setAttribute('aria-sort',selected?(sortDir===1?'ascending':'descending'):'none');
  const labels={sourceRank:'List rank',corpusRank:'Corpus rank',kanji:'Japanese',english:'English',pos:'Class',asked:'Asked',correct:'Correct',accuracy:'%'};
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
  const saved=await allCards(),backup={format:'nihongo-db',version:1,exportedAt:new Date().toISOString(),cards:saved};
  const a=el('a');const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));a.href=url;a.download='nihongo-db-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);info('Database backup exported.');
 }catch(e){info('Export failed: '+e.message)}
});
$('importDb').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async()=>{
 const file=$('file').files[0];$('file').value='';if(!file)return;
 if(file.size>50*1024*1024){info('Backup file is too large.');return}
 try{
  const imported=validateBackup(JSON.parse(await file.text()));
  if(!confirm('Replace the current database with '+imported.length.toLocaleString()+' cards from this backup? Existing progress will be overwritten. Export a backup first if needed.'))return;
  busy=true;$('importDb').disabled=$('exportDb').disabled=true;
  await replaceCards(imported);assignCards(imported);populateClasses();page=0;renderVocab();updateOverview();info('Database imported successfully.');
 }catch(e){info('Database import failed: '+e.message)}
 finally{busy=false;$('importDb').disabled=$('exportDb').disabled=false}
});
let installPrompt;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;$('installHint').hidden=true});
$('install').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('install').hidden=true}});
window.addEventListener('appinstalled',()=>{$('install').hidden=true;$('installHint').hidden=true});
if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)$('installHint').hidden=true;
if('serviceWorker' in navigator){
 navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offlineState').textContent='Offline ready · saved on this device'}).catch(()=>{$('offlineState').textContent='Offline cache not ready; use HTTPS or localhost'});
}else $('offlineState').textContent='Offline install unavailable; use HTTPS or localhost';
initialize().catch(e=>{info('Could not open vocabulary: '+e.message);$('loading').textContent='Please reload after checking that the app files are available and storage is enabled.'});

from playwright.sync_api import sync_playwright
import json, os
from pathlib import Path
seed=json.loads((Path(__file__).resolve().parent.parent/'vocab.json').read_text())
with sync_playwright() as p:
    browser=p.chromium.launch(**({'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}),args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
    page=ctx.new_page()
    errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
    base=os.environ.get('QUIZ_URL','http://127.0.0.1:8000/').rstrip('/')+'/'
    page.goto(base+'manifest.webmanifest')
    seed_id=seed[0]['id']
    page.evaluate("""async cards=>{await new Promise((resolve,reject)=>{const r=indexedDB.open('nihongo-quiz-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('cards',{keyPath:'id'});r.onsuccess=()=>{const d=r.result,t=d.transaction('cards','readwrite');cards.forEach((c,i)=>t.objectStore('cards').put({...c,asked:i===0?7:0,correct:i===0?5:0}));t.oncomplete=()=>{d.close();resolve()};t.onerror=()=>reject(t.error)};r.onerror=()=>reject(r.error)})}""",seed)
    page.goto(base)
    page.locator('#welcome').wait_for()
    def db():
        return page.evaluate("""async()=>{const d=await new Promise((ok,fail)=>{const r=indexedDB.open('nihongo-quiz-v1',2);r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});const result={};for(const n of d.objectStoreNames){result[n]=await new Promise((ok,fail)=>{const r=d.transaction(n).objectStore(n).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}d.close();return result}""")
    existing=db();assert len(existing['cards'])==len(seed);c=next(c for c in existing['cards'] if c['id']==seed_id);assert (c['asked'],c['correct'])==(7,5)
    page.locator('#textbookTab').click()
    page.locator('#importLanguage').select_option('en')
    page.locator('#passage').fill('What is the time? What ZZZZZ')
    page.locator('#splitWords').click()
    assert page.locator('#importTokens').input_value().splitlines()==['What','is','the','time','What','ZZZZZ']
    page.locator('#addWords').click();page.wait_for_function("document.getElementById('status').textContent.startsWith('Saved:')")
    data=db();assert data['meta'][0]['wordOrder']==5
    page.locator('#reviewWordsTab').click();page.locator('#reviewSearch').fill('ZZZZZ');page.locator('#reviewRows button').click()
    page.locator('#reviewKanji').fill('試験語');page.locator('#reviewKana').fill('しけんご');page.locator('#makeRomaji').click()
    assert page.locator('#reviewRomaji').input_value()=='shikengo'
    page.locator('#reviewEnglish').fill('test nonce word');page.locator('#reviewPos').select_option('Noun');page.locator('#saveReview').click()
    page.wait_for_function("document.getElementById('status').textContent.startsWith('Word saved')")
    c=next(c for c in db()['cards'] if c['english']=='test nonce word');assert c['inputOrder']==5
    page.locator('#importWordsTab').click();page.locator('#importTokens').fill('ZZZZZ\nQQQQQ');page.locator('#addWords').click()
    page.wait_for_function("document.getElementById('status').textContent.startsWith('Saved:')")
    assert db()['meta'][0]['wordOrder']==6
    page.locator('#sentencesTab').click();page.locator('summary',has_text='Import several sentences').click()
    page.locator('#sentenceBatch').fill('私は学生です。\tI am a student.\n今日は良い天気です。\tThe weather is good today.\nこれは本です。\tThis is a book.\n猫がいます。')
    page.locator('#addSentenceBatch').click();page.wait_for_function("document.getElementById('sentenceSummary').textContent.startsWith('4 saved')")
    page.locator('#sentenceFilter').select_option('draft');page.locator('#sentenceRows button',has_text='Edit').click()
    page.locator('#sentenceEn').fill('There is a cat.');page.locator('#saveSentence').click()
    page.wait_for_function("document.getElementById('sentenceSummary').textContent.includes('4 translated')")
    page.locator('#practiceTab').click()
    page.locator('#practiceMode').select_option('sentences');page.locator('#sentenceMode').select_option('whole')
    page.locator('#count').fill('1');page.locator('#start').click()
    page.locator('#answers .answer').first.wait_for()
    assert page.locator('#word').inner_text()=='I am a student.'
    assert page.locator('#answers .listen').count()==3
    page.locator('#answers .answer',has_text='私は学生です。').click()
    page.locator('#result').wait_for();assert page.locator('#resultScore').inner_text()=='1 / 1'
    data=db();assert [(s['asked'],s['correct']) for s in data['sentences'] if s['inputOrder']==1]==[(1,1)]
    page.locator('#back').click();page.locator('input[name=direction][value=ja-en]').check();page.locator('#sentenceMode').select_option('words')
    page.locator('#start').click();page.locator('#answers .answer').first.wait_for()
    assert page.locator('#word').inner_text()=='今日は良い天気です。'
    # wrong first part, remaining words correct: correct count must stay unchanged.
    for i,t in enumerate(['The','weather','is','good','today']):
        page.wait_for_function(f"document.querySelector('.sentence-build-label')?.textContent.startsWith('Part {i+1} of')")
        buttons=page.locator('#answers .answer')
        if i==0:
            # choose by exact visible text in case substring appears in a distractor
            for k in range(3):
                if buttons.nth(k).locator('.choice-label').inner_text()!=t:
                    buttons.nth(k).click();break
        else: page.locator('#answers .answer').filter(has=page.get_by_text(t,exact=True)).click()
    page.locator('#result').wait_for();assert page.locator('#resultScore').inner_text()=='0 / 1'
    assert [(s['asked'],s['correct']) for s in db()['sentences'] if s['inputOrder']==2]==[(1,0)]
    page.locator('#back').click();page.locator('#start').click();page.locator('#answers .answer').first.wait_for()
    assert page.locator('#word').inner_text()=='これは本です。'
    for i,t in enumerate(['This','is','a','book']):
        page.wait_for_function(f"document.querySelector('.sentence-build-label')?.textContent.startsWith('Part {i+1} of')")
        page.locator('#answers .answer').filter(has=page.get_by_text(t,exact=True)).click()
    page.locator('#result').wait_for();assert page.locator('#resultScore').inner_text()=='1 / 1'
    assert [(s['asked'],s['correct']) for s in db()['sentences'] if s['inputOrder']==3]==[(1,1)]
    page.locator('#vocabTab').click();page.locator('#progressFilter').select_option('ordered')
    assert 'Input order' in page.locator('[data-sort=inputOrder]').inner_text()
    with page.expect_download() as dl:page.locator('#exportDb').click()
    backup=json.loads(Path(dl.value.path()).read_text());assert backup['version']==2 and len(backup['sentences'])==4 and backup['sequence']['wordOrder']==6
    page.on('dialog',lambda d:d.accept())
    page.locator('#file').set_input_files({'name':'backup.json','mimeType':'application/json','buffer':json.dumps(backup).encode()})
    page.wait_for_function("document.getElementById('status').textContent==='Database imported successfully.'")
    assert db()['meta'][0]['wordOrder']==6
    page.wait_for_function("document.getElementById('offlineState').textContent.startsWith('Offline ready')")
    ctx.set_offline(True);page.reload();page.locator('#welcome').wait_for()
    assert len(db()['sentences'])==4
    assert not errors,errors
    print('PASS: 390px mobile browser; version 1 migration, import, review, sequence, sentence entry/edit, whole and word quiz scoring, backup round-trip, offline reload; no JS errors')
    browser.close()

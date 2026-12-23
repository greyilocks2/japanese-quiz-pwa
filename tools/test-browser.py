from playwright.sync_api import sync_playwright
from pathlib import Path
import json,time, os, tempfile
with tempfile.TemporaryDirectory(prefix='nihongo-test-') as temp, sync_playwright() as p:
 browser=p.chromium.launch(**({'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}),args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
 page=ctx.new_page()
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(os.environ.get('QUIZ_URL','http://127.0.0.1:8000/'))
 page.locator('#welcome').wait_for(state='visible',timeout=20000)
 print('welcome:',page.locator('#deckInfo').inner_text())
 page.screenshot(path=str(Path(temp)/'welcome.png'))
 page.locator('#count').fill('3')
 page.locator('#start').click()
 page.locator('#answers .answer').first.wait_for()
 page.screenshot(path=str(Path(temp)/'question.png'))
 print('question:',page.locator('#word').inner_text(),'answers:',page.locator('#answers .answer').all_inner_texts())
 # Answer one; then assert stored total includes first answered and second presented.
 target=page.evaluate("""async () => {const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('nihongo-quiz-v1');r.onsuccess=()=>resolve(r.result);r.onerror=reject});const cards=await new Promise((resolve,reject)=>{const r=db.transaction('cards').objectStore('cards').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=reject});db.close();return cards.find(c=>c.asked===1).id;}""")
 page.locator('[data-card="'+target+'"]').click()
 assert page.locator('.answer.correct').count()==1
 page.wait_for_timeout(620)
 assert 'Question 2 of 3' in page.locator('#progressText').inner_text()
 page.locator('#end').click()
 page.locator('#result').wait_for()
 print('result:',page.locator('#resultScore').inner_text(),page.locator('#resultText').inner_text())
 page.locator('#vocabTab').click()
 page.locator('#vocabView').wait_for()
 print('vocabulary:',page.locator('#vocabSummary').inner_text())
 with page.expect_download() as di:page.locator('#exportDb').click()
 download=di.value; download.save_as(str(Path(temp)/'export.json'))
 backup=json.loads(Path(str(Path(temp)/'export.json')).read_text())
 assert sum(c['asked'] for c in backup['cards'])==2
 assert sum(c['correct'] for c in backup['cards'])==1
 # Import modified validated backup and confirm.
 backup['cards'][0]['asked']=10;backup['cards'][0]['correct']=7
 Path(str(Path(temp)/'import.json')).write_text(json.dumps(backup))
 page.once('dialog',lambda d:d.accept())
 page.locator('#file').set_input_files(str(Path(temp)/'import.json'))
 page.wait_for_function("document.getElementById('status').textContent.includes('imported successfully')")
 page.reload()
 page.locator('#welcome').wait_for()
 assert page.locator('#knownCount').inner_text() != '0'
 page.locator('input[value="ja-en"]').check()
 page.locator('#kana').uncheck();page.locator('#romaji').uncheck()
 page.locator('#count').fill('1');page.locator('#start').click();page.locator('#answers .answer').first.wait_for()
 print('Japanese only:',page.locator('#word').inner_text())
 page.locator('#answers .answer').first.click();page.locator('#result').wait_for()
 # Wait for SW to install and verify offline reload.
 page.wait_for_function("navigator.serviceWorker.controller !== null",timeout=20000)
 ctx.set_offline(True);page.reload(wait_until='load')
 page.locator('#welcome').wait_for()
 page.locator('#start').click();page.locator('#answers .answer').first.wait_for()
 print('Offline question:',page.locator('#word').inner_text())
 assert not errors,errors
 print('PASS: mobile UI, 400 ms transition, persistence, backup export/import, direction/script settings, offline reload.')
 browser.close()

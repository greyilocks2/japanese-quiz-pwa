#!/usr/bin/env python3
"""Rebuild vocab.json using the original source, JMdict_e.gz and wordfreq 3.1.1.
Usage: python3 tools/build_data.py tools/source.html /path/to/JMdict_e.gz
Dependencies: lxml, wordfreq (data dictionary lookup; no tokenizer needed).
"""
import sys, re, html, gzip, json, collections, hashlib, csv, math, unicodedata
from pathlib import Path
from lxml import etree
from wordfreq import get_frequency_dict

BASE=Path(__file__).resolve().parent.parent
src=Path(sys.argv[1]).read_text(encoding='utf8')
matches=re.findall(r'<tr class="([^"]+)-row">(.*?)</tr>\s*<!--\s*(\d+)\s*-->',src,re.S)
source=[]
for cl,body,rank in matches:
    vals=[html.unescape(re.sub('<[^>]*>','',x)).strip() for x in re.findall(r'<td>(.*?)</td>',body,re.S)]
    assert len(vals)==4,(rank,vals)
    source.append(dict(rank=int(rank),originalClass=cl,kanji=vals[0],kana=vals[1],romaji=vals[2],english=vals[3]))
assert sorted(r['rank'] for r in source)==list(range(1,1001))
# Explicit corrections of evident source transcription problems.
fix={
  2: {'english':'see, look at'}, 93:{'originalClass':'pronoun'},
  136:{'kana':'じゅぎょう','romaji':'jugyou'},
  147:{'kana':'いっしょに'}, 168:{'kana':'おんなのこ'},169:{'kana':'おとこのこ'},
  185:{'kana':'つづく','romaji':'tsuzuku'},263:{'kana':'こんしゅう','romaji':'konshuu'},
  274:{'kana':'のみもの','romaji':'nomimono'},278:{'romaji':'kocchi'},
  301:{'kana':'やさしい','romaji':'yasashii'},312:{'kana':'きゅう','romaji':'kyuu'},
  321:{'kana':'なな','romaji':'nana','english':'seven'},322:{'english':'twenty days, twentieth of the month'},
  347:{'kana':'はは'},370:{'kana':'いつつ'},419:{'kana':'つづける','romaji':'tsuzukeru'},
  502:{'kana':'こんや','romaji':'konya'},520:{'kana':'みょうごにち/あさって','romaji':'myougonichi/asatte'},
  585:{'kana':'てんぷら','romaji':'tenpura'},609:{'kana':'いや','romaji':'iya','english':'unpleasant, dislike'},
  777:{'kana':'しち','romaji':'shichi','english':'seven'},908:{'kana':'まいとし/まいねん','romaji':'maitoshi/mainen'},
  989:{'kana':'なくなる','romaji':'nakunaru'},
 700:{'romaji':'seiki'},967:{'romaji':'chuushoku'},245:{'kana':'きんようび','romaji':'kinyoubi'},249:{'kana':'きいろい','romaji':'kiiroi'},
 267:{'kana':'に','romaji':'ni'},287:{'kana':'おねえさん','romaji':'oneesan'},
 302:{'kana':'おにいさん','romaji':'oniisan'},303:{'kana':'おおきい','romaji':'ookii'},
 304:{'kana':'ちいさい','romaji':'chiisai'},316:{'kana':'みっつ','romaji':'mittsu'},
 318:{'kana':'こうこうせい','romaji':'koukousei'},325:{'kana':'よっつ','romaji':'yottsu'},
 331:{'kana':'おいしい','romaji':'oishii'},356:{'kana':'ななつ','romaji':'nanatsu'},
 373:{'english':'stop (a car)'},396:{'english':'wife'},514:{'english':'dictionary'},
 624:{'english':'boy'},648:{'romaji':'chokusetsu'},749:{'kana':'ほんや','romaji':'honya'},
 433:{'english':'programme booklet'},492:{'english':'sold out'},655:{'english':'opposition'},
 659:{'english':'celebration'},879:{'english':'business, errand'},816:{'english':'driving'},
 850:{'english':'passing an examination'},926:{'english':'hospital admission'},
 943:{'english':'study abroad'},986:{'english':'school admission'},

}
# Meaning lists where punctuation is part of a qualification, not another gloss.
gloss_overrides={
  123:['pay (money)','pay (attention or respect)'],
  183:['open (doors or windows)','unlock'],184:['shut (doors or windows)','close (doors or windows)'],
  201:['shut (books or eyes)','close (books or eyes)'],264:['open (books or eyes)'],
  405:['last year (formal)'],509:['put on (shoes)','wear (trousers or a skirt)'],
  550:['fall (rain or snow)','come down (rain or snow)'],
  609:['unpleasant','dislike'], 555:['good'],328:['good'],
  339:['cold (weather)'],230:['hot (weather)'],484:['cool (temperature)'],124:['light (weight)'],
  695:['international'],365:['I (male speaker)','me (male speaker)'],
  991:['woman','female'],312:['nine'], 590:['person (polite)'],
  738:['wear (on the head)','put on (the head)'], 
  232:['evening','night'], 366:['want','desire'], 627:['high school'],
  425:['go up','rise'],258:['hair','strand of hair'], 
  256:['meal','cooked rice'], 768:['plate','counter for plates or helpings'],
}
for r in source:
    r.update(fix.get(r['rank'],{}))
# A slash in the source means explicitly listed alternative readings. Retain
# both as separate reading-forms with the same original rank.
forms=[]
for r in source:
    ks=r['kana'].split('/'); rs=r['romaji'].split('/')
    for i,k in enumerate(ks):
        forms.append({**r,'kana':k.strip(),'romaji':rs[i].strip() if i<len(rs) else r['romaji']})
forms.append({**next(r for r in source if r['rank']==373),'kanji':'止める','kana':'やめる','romaji':'yameru','english':'give up'})
forms.append({**next(r for r in source if r['rank']==609),'kanji':'嫌い','kana':'きらい','romaji':'kirai','english':'dislike'})
# Use JMdict's sense restrictions: orthography AND reading, then gloss scoring.
def normja(x):
    return unicodedata.normalize('NFKC',x).replace(' ','')
def hir(x):
    return ''.join(chr(ord(c)-96) if 'ァ'<=c<='ヶ' else c for c in normja(x))
keys={normja(r['kanji']) for r in forms if r['kanji']}|{hir(r['kana']) for r in forms}
index=collections.defaultdict(list)
with gzip.open(sys.argv[2]) as f:
    for _,e in etree.iterparse(f,events=('end',),tag='entry',load_dtd=True,resolve_entities=True,no_network=True):
        kebs=[x.text for x in e.findall('k_ele/keb')]
        readings=[(x.findtext('reb'),[y.text for y in x.findall('re_restr')]) for x in e.findall('r_ele')]
        hit=({normja(k) for k in kebs}|{hir(k) for k,_ in readings})&keys
        if hit:
            senses=[]; current=[]
            for s in e.findall('sense'):
                current=[x.text for x in s.findall('pos')] or current
                senses.append(dict(pos=current,gloss=[x.text for x in s.findall('gloss') if x.text],stagk=[x.text for x in s.findall('stagk')],stagr=[x.text for x in s.findall('stagr')]))
            d=dict(id=e.findtext('ent_seq'),kanji=kebs,readings=readings,senses=senses)
            for k in hit:index[k].append(d)
        e.clear()
        while e.getprevious() is not None: del e.getparent()[0]

def ennorm(x):
    x=x.lower().replace('’',"'")
    while re.search(r'\([^()]*\)',x): x=re.sub(r'\([^()]*\)','',x)
    return re.sub(r'[^a-z0-9 ]',' ',x).strip()
def tokens(x):
    return set(re.findall(r'[a-z0-9]+',ennorm(x)))-{'to','a','an','the','of','be','one','s','something','someone','somebody'}
def score(a,b):
    a0,b0=ennorm(a),ennorm(b)
    if a0==b0 or re.sub(r'^to ','',a0)==re.sub(r'^to ','',b0):return 1
    at,bt=tokens(a),tokens(b)
    if not at or not bt:return 0
    if at==bt:return .95
    inter=at&bt
    return 2*len(inter)/(len(at)+len(bt))*.85

def categories(pos):
    classes=[]
    for p in pos:
        if 'takes the aux. verb suru' in p: classes.append('Suru verb')
        elif 'adverb' in p: classes.append('Adverb')
        elif 'adjective (keiyoushi)' in p or 'adjective (keiyoushi) - yoi' in p: classes.append('I-adjective')
        elif 'adjectival nouns' in p or 'na-adjective' in p: classes.append('Na-adjective')
        elif 'no-adjective' in p or 'genitive case particle' in p: classes.append('No-adjective')
        elif 'pre-noun adjectival' in p: classes.append('Prenominal')
        elif 'adjective' in p or 'adjectival' in p: classes.append('Adjective')
        elif 'pronoun' in p: classes.append('Pronoun')
        elif 'counter' in p: classes.append('Counter')
        elif 'numeric' in p: classes.append('Number')
        elif 'noun' in p: classes.append('Noun')
        elif 'verb' in p: classes.append('Verb')
        elif 'particle' in p: classes.append('Particle')
        elif 'conjunction' in p: classes.append('Conjunction')
        elif 'interjection' in p: classes.append('Interjection')
        elif 'expression' in p: classes.append('Expression')
        elif 'prefix' in p: classes.append('Prefix')
        elif 'suffix' in p: classes.append('Suffix')
        elif 'copula' in p: classes.append('Copula')
    classes=list(dict.fromkeys(classes))
    # In entries with suru + transitivity, the bare form is a suru noun,
    # not a second independent inflecting verb.
    if 'Suru verb' in classes and 'Verb' in classes:classes.remove('Verb')
    return classes

fallback={'noun':'Noun','verb':'Verb','adverb':'Adverb','adjective':'Adjective','pronoun':'Pronoun','adveradverb':'Adverb','unknown':'Unclassified'}
# Clean obvious source labels. Preserve usage cues in parentheses otherwise.
def clean(s):
    s=re.sub(r'\s+loan word\s*$','',s,flags=re.I)
    s=re.sub(r'\s+(polite form|polite|casual|formal|informal/spoken form|formal/written form)$',r' (\1)',s)
    return s.strip()
def meanings(r):
    if r['rank']==609 and r['kana']=='きらい': return ['dislike']
    if r['rank'] in gloss_overrides:return gloss_overrides[r['rank']]
    s=clean(r['english'])
    return list(dict.fromkeys(clean(i) for i in re.split(r'[,;](?![^()]*\))',s) if i.strip()))
freq=get_frequency_dict('ja','best')
# Tied global frequency ranks over dictionary token forms.
freq_rank={};previous=None
for i,(w,f) in enumerate(sorted(freq.items(),key=lambda p:-p[1]),1):
    if f!=previous: rank=i;previous=f
    freq_rank[w]=rank
matched=[]; review=[]; out=[]
for r in sorted(forms,key=lambda r:r['rank']):
    k=normja(r['kanji']); kana=hir(r['kana'])
    candidates=index.get(k or kana,[])
    possibilities=[]
    for e in candidates:
        if k and k not in [normja(x) for x in e['kanji']]:continue
        valid=[rb for rb,restr in e['readings'] if (not k or not restr or r['kanji'] in restr)]
        if not any(hir(rb)==kana for rb in valid):continue
        # For kana-only source forms allow kanji forms sharing the reading.
        # Gloss scoring still has to support the sense.
        for s in e['senses']:
            if s['stagk'] and k and r['kanji'] not in s['stagk']:continue
            if s['stagr'] and kana not in [hir(x) for x in s['stagr']]:continue
            if categories(s['pos']):possibilities.append((e['id'],s))
    ms=meanings(r)
    for m in ms:
        scored=sorted([(max([score(m,g) for g in s['gloss']] or [0]),id,s) for id,s in possibilities],key=lambda x:-x[0])
        best=scored[0][0] if scored else 0
        choice=[(id,s) for sc,id,s in scored if sc>=max(.57,best-.05)] if best>=.57 else []
        # When the source contains a sense that isn't a literal JMdict gloss,
        # let the other glosses on that source row identify the likely entry.
        if not choice and possibilities:
            related=sorted([(max([score(m2,g) for m2 in ms for g in s['gloss']] or [0]),id,s) for id,s in possibilities],key=lambda x:-x[0])
            if related[0][0]>=.85:
                choice=[(id,s) for sc,id,s in related if sc>=max(.85,related[0][0]-.05)]
        klass=list(dict.fromkeys(p for id,s in choice for p in categories(s['pos'])))
        certainty='matched' if best>=.85 else ('approximate' if choice else 'review')
        if not klass:klass=[fallback.get(r['originalClass'],'Unclassified')]
        # A selected entry may have a separate suru sense: use only sense's own POS.
        # Manual overrides for especially important known source categories.
        if r['rank'] in [5,6,93,128,517,721,477,278,702,518,703,528]: klass=['Pronoun'];certainty='reviewed'
        if r['rank'] in [196,312,321,777,228]: klass=['Number'];certainty='reviewed'
        if r['rank'] in [317,341,362,322,324,310,286,353,374,391,361]:klass=['Noun'];certainty='reviewed'
        if r['rank'] in [24,31,42,48,431,648]:klass=['Adverb'];certainty='reviewed'
        if r['rank'] in [46,283,316,325,335,356,370,372,387,267,290,340]:klass=['Number'];certainty='reviewed'
        if r['rank'] in [34,249,303,304,301,331,350,366,116]:klass=['I-adjective'];certainty='reviewed'
        if r['rank'] in [84,90,244,530,757]:klass=['Na-adjective'];certainty='reviewed'
        if r['rank'] in [245,433,492,514,624,659,762,787,790,792,879]:klass=['Noun'];certainty='reviewed'
        if r['rank'] in [655,816,850,926,943,986]:klass=['Noun','Suru verb'];certainty='reviewed'
        if r['rank'] in [386,701,737,793]:klass=[p for p in klass if p!='Suru verb'] or ['Adverb' if r['rank'] in [386,701] else 'Noun']

        if r['rank'] in [609]:klass=['Na-adjective'];certainty='reviewed'
        if r['rank']==825:klass=['Noun'];certainty='reviewed'
        if certainty in ('review','approximate'):review.append((r['rank'],r['kanji'],r['kana'],m,' / '.join(klass),round(best,2)))
        ids=list(dict.fromkeys(id for id,s in choice))
        aliases=list(dict.fromkeys(g for id,s in choice for g in s['gloss']))[:25]
        # Exact written form only: do not substitute a homophonic kana token
        # for a missing kanji word or pretend a multi-token phrase has a rank.
        written=r['kanji'] or r['kana']
        cf=freq.get(written)
        for cl in klass:
            card={'sourceRank':r['rank'],'frequencyForm':written,'corpusRank':freq_rank.get(written),'zipf':round(math.log10(cf)+9,2) if cf else None,'kanji':r['kanji'],'kana':r['kana'],'romaji':r['romaji'],'english':m,'pos':cl,
                  'sourcePos':r['originalClass'],'classification':certainty,'dictionaryIds':ids,'aliases':aliases}
            if cl=='Suru verb':
                # The bare noun acts as a verb with する. Use a real verb form and gloss.
                card['kanji']=(r['kanji']+'する') if r['kanji'] else ''
                card['kana']=r['kana']+'する';card['romaji']=r['romaji']+' suru'
                # Use a verbal gloss from dictionary where one is explicit.
                # Otherwise leave the noun gloss only on noun card; create natural verb prompt below.
                verbs=[g for id,s in choice for g in s['gloss'] if g.startswith('to ')]
                if verbs:card['english']=verbs[0]
                else:
                    # Many JMdict English glosses are nominal. Use conservative clear phrasing.
                    card['english']='do '+m if cl=='Suru verb' else m
                card['classification']='approximate'
            out.append(card)
# Normalize common suru-verb prompts rather than mechanically "do job".
suru_gloss={
'意味':'mean','ゆっくり':'take it easy','ごちそう':'treat someone to a meal','復習':'review','帰国':'return to one’s country','火傷':'get burnt','テスト':'test','試験':'test','食事':'have a meal','位置':'be situated','用意':'prepare','運転':'drive','合格':'pass an examination','入院':'be admitted to hospital','お祝い':'celebrate','仕事':'work','勉強':'study','電話':'phone','練習':'practise','運動':'exercise','料理':'cook','旅行':'travel','説明':'explain','質問':'ask a question','返事':'reply','相談':'consult','約束':'promise','準備':'prepare','経験':'experience','注意':'take care','努力':'make an effort','生活':'live','買い物':'shop','買物':'shop','反対':'oppose','賛成':'agree','会議':'hold a meeting','提案':'propose','出発':'depart','入学':'enter a school','洗濯':'do the laundry','掃除':'clean','結婚':'marry','心配':'worry','安心':'feel relieved','失敗':'fail','成功':'succeed','故障':'break down','注文':'order','予約':'reserve','散歩':'take a walk','喧嘩':'fight','けんか':'fight','サービス':'provide a service','クリーニング':'dry-clean','ゴルフ':'play golf','スポーツ':'play sport','利用':'use','連絡':'contact','紹介':'introduce','研究':'research','予定':'plan','確認':'check','調査':'investigate','移動':'move','参加':'participate','開始':'start','終了':'finish','変化':'change','比較':'compare','教育':'educate','発表':'present','発見':'discover','卒業':'graduate','留学':'study abroad','計画':'plan','修理':'repair','招待':'invite','病気':'be ill','邪魔':'interrupt','遠慮':'hold back','いたずら':'play a prank','遅刻':'be late','コピー':'copy','チェック':'check','メール':'email',
}
# For additional suru senses whose English gloss is nominal, don't invent
# dubious translations: make explicit the verbal construction in the prompt.
for c in out:
    if c['pos']=='Suru verb':
        stem=c['kanji'][:-2] if c['kanji'] else c['kana'][:-2]
        if stem in suru_gloss:c['english']=suru_gloss[stem]
        elif c['english'].startswith('do '):c['english']=c['english'][3:]+' (perform as an action)'
# Remove exact duplicates within a single list rank; consolidate identical
# spelling/reading + gloss + class across different ranks, recording both.
dedup={}
for c in out:
    key=(c['kanji'],c['kana'],c['romaji'],c['english'].casefold(),c['pos'])
    if key in dedup:
        a=dedup[key]
        a.setdefault('alsoSourceRanks',[]).append(c['sourceRank'])
        continue
    c['id']='j'+hashlib.sha256('\x1f'.join(key).encode()).hexdigest()[:18]
    dedup[key]=c
out=list(dedup.values())
# Rank among source items with actual exact-form frequency evidence.
cr=sorted({c['corpusRank'] for c in out if c['corpusRank'] is not None})
for c in out:
    c['frequencyOrder']=int(round(1+(cr.index(c['corpusRank'])/(max(len(cr)-1,1)))*999)) if c['corpusRank'] is not None else None
# Data export keeps all evidence. User counters belong to IndexedDB.
(BASE/'vocab.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')),encoding='utf8')
with (BASE/'vocabulary.csv').open('w',encoding='utf-8-sig',newline='') as f:
    fields=['id','sourceRank','alsoSourceRanks','frequencyForm','corpusRank','zipf','frequencyOrder','kanji','kana','romaji','english','pos','sourcePos','classification','dictionaryIds']
    w=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');w.writeheader();w.writerows(out)
with (BASE/'tools'/'review.tsv').open('w',encoding='utf8',newline='') as f:
    w=csv.writer(f,delimiter='\t');w.writerow(['rank','kanji','kana','english','class','gloss_score']);w.writerows(review)
print('source',len(source),'forms',len(forms),'cards',len(out),'corpus ranked',sum(c['corpusRank'] is not None for c in out),'review/approx pairs',len(review))
print(collections.Counter(c['pos'] for c in out));print(collections.Counter(c['classification'] for c in out))
print('Missing source ranks:', sorted(set(range(1,1001))-set(c['sourceRank'] for c in out)-{r for c in out for r in c.get('alsoSourceRanks',[])}))

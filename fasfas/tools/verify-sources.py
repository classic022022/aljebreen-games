# يطابق أسئلة content/sources.txt مع مقدمات مقالات ويكيبيديا المحفوظة، ويكتب data/verified.json
import json,re,glob,sys,urllib.parse
pages={};alias={}
def eat(raw):
    raw=re.sub(r'^.*?<pre[^>]*>','',raw,flags=re.S) if '<pre' in raw[:400] else raw
    raw=re.sub(r'</pre>.*$','',raw,flags=re.S)
    if '&quot;' in raw[:300] : import html; raw=html.unescape(raw)
    try:d=json.loads(raw)
    except Exception as e:print('bad',e,raw[:120]);return
    q=d['query']
    for k in('normalized','redirects'):
        for x in q.get(k,[]):alias[x['from']]=x['to']
    for p in q['pages'].values():
        if 'extract' in p:pages[p['title']]=p['extract']
def walk(o):
    if isinstance(o,dict):
        for k,v in o.items():
            if k=='rawHtml':eat(v)
            else:walk(v)
    elif isinstance(o,list):
        for v in o:walk(v)
for f in glob.glob(sys.argv[1]):walk(json.load(open(f)))
print('pages',len(pages))
ok={};bad=[]
for l in open('content/sources.txt'):
    p=l.rstrip('\n').split('|')
    if len(p)<3:continue
    t=p[1]
    for _ in range(3):t=alias.get(t,t)
    ex=pages.get(t)
    m=ex and re.search('|'.join(p[2:]),ex,re.I)
    for i in p[0].split(','):
        if m:ok[i]={'title':t,'url':'https://en.wikipedia.org/wiki/'+urllib.parse.quote(t.replace(' ','_'))}
        else:bad.append((i,p[1],'NOPAGE' if not ex else ex[:160].replace('\n',' ')))
json.dump(ok,open('data/verified.json','w'),ensure_ascii=False,indent=0)
print('ok',len(ok),'bad',len(bad))
for b in bad:print(b)

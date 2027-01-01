import os,re,json,html,collections as C
D='d/dist';IMG=re.compile(r'<img\b(?:"[^"]*"|\'[^\']*\'|[^>"\'])*>')
pages=[];kinds=C.Counter();lazy=0
for d,_,fs in os.walk(D):
  for f in fs:
    if not f.endswith('.html'): continue
    p=os.path.join(d,f);t=open(p,encoding='utf8',errors='replace').read();m=t.find('<main');t=t[m:] if m>=0 else t
    e=[]
    for g in IMG.findall(t):
      a=re.sub(r'\s(?:data-[\w-]+)=("[^"]*"|\'[^\']*\')','',g)
      if re.search(r'\sloading=',a): lazy+=1; continue
      s=re.search(r'\ssrc="([^"]*)"',a)
      if not s: continue
      s=html.unescape(s.group(1)); k='data' if s.startswith('data:') else 'remote' if re.match(r'(https?:)?//',s) else s.split('/')[1]
      kinds[k]+=1
      if k=='data': continue
      q=D+s.split('?')[0]; e.append((s,os.path.getsize(q) if os.path.isfile(q) else 0))
    if e: u='/'+os.path.relpath(p,D); pages.append((re.sub(r'index\.html$','',u),sum({s:z for s,z in e}.values()),len(e),e))
pages.sort(key=lambda x:-x[1])
print('RESULT imgs already with loading attr',lazy,'| without',sum(kinds.values()),dict(kinds),'| pages',len(pages))
print('RESULT pages over 500KB',sum(1 for p in pages if p[1]>5e5),'over 100KB',sum(1 for p in pages if p[1]>1e5),'total MB',round(sum(p[1] for p in pages)/1e6,1))
ex=C.Counter(s for p in pages for s,_ in p[3]);print('RESULT commonest',ex.most_common(6))
rem=[p for p in pages if any('//' in s[:8] for s,_ in p[3])]
json.dump([p[0] for p in pages[:45]]+[p[0] for p in rem[:10]],open('pages.json','w'))

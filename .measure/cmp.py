
import os,re
def load(r):
  o={}
  for d,_,fs in os.walk(r+'/dist'):
    for f in fs:
      if f.endswith(('.html','.md')): p=os.path.join(d,f);o[os.path.relpath(p,r+'/dist')]=p
  return o
a,b=load('d'),load('e');print('RESULT files',len(a),len(b),'same set',set(a)==set(b))
imgs=re.compile(r'<img\b(?:"[^"]*"|\'[^\']*\'|[^>"\'])*>');ch=gain=txt=md=order=0;ex=[]
strip=lambda t:re.sub(r'<[^>]*>','',re.sub(r'<(script|style)\b.*?</\1>','',t,flags=re.S))
for k in a:
  if k not in b: continue
  x,y=(open(z[k],encoding='utf8',errors='replace').read() for z in (a,b))
  if k.endswith('.md'): md+=x!=y; continue
  i,j=imgs.findall(x),imgs.findall(y)
  g=sum(' loading=' in q for q in j)-sum(' loading=' in q for q in i); gain+=g; ch+=g!=0
  c=lambda q:[re.sub(r'\sloading="lazy"','',z) for z in q]
  if c(i)!=c(j): order+=1; len(ex)<4 and ex.append(k)
  if strip(x)!=strip(y): txt+=1
print('RESULT images gaining lazy',gain,'on pages',ch,'| pages whose images differ otherwise',order,ex,'| pages whose text differs',txt,'| md files differing',md)

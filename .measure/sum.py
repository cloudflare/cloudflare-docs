import json,glob,collections as C,re
m=C.defaultdict(lambda:[0,0,0]);fs=glob.glob('/tmp/gc/*.json')
for f in fs:
  for k,v in json.load(open(f)):
    k=re.sub(r'_[\w-]{8}(?=\.)','',k)
    for i in range(3): m[k][i]+=v[i]
c=C.defaultdict(lambda:[0,0])
for k,v in m.items(): c[k.split('|')[0]][0]+=v[0]; c[k.split('|')[0]][1]+=v[1]
print('RESULT threads',len(fs),'calls',sum(v[0] for v in m.values()),'CPU s',round(sum(v[1] for v in m.values())/1e3,1))
for k,v in sorted(c.items(),key=lambda x:-x[1][1])[:10]: print('RESULT coll',k,'calls',v[0],'s',round(v[1]/1e3,1))
for k,v in sorted(m.items(),key=lambda x:-x[1][1])[:16]: print('RESULT caller',k,'calls',v[0],'s',round(v[1]/1e3,2),'ms/call',round(v[1]/v[0],1))

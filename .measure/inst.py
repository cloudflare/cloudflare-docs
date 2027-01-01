import sys
p=sys.argv[1];t=open(p).read()
def r(a,b):
  global t
  assert t.count(a)==1,a; t=t.replace(a,b)
r('return async function getCollection(collectionOrQuery, positionalFilter) {','return async function getCollection(collectionOrQuery, positionalFilter) {\n\t\tconst __s=(new Error().stack||"").split("\\n").slice(2,5).map(x=>(x.match(/([^\\/\\\\(]+?)(?:\\?[^:]*)?:\\d+:\\d+\\)?$/)||[])[1]).find(x=>x&&!/^(runtime|content|_astro_content)/.test(x))||"?";')
r('for (const rawEntry of await store.values(collection, options)) {','const __v = await store.values(collection, options); const __t = performance.now();\n\t\t\tfor (const rawEntry of __v) {')
r('				result.push(markWithoutContent(entry, options));\n			}\n','				result.push(markWithoutContent(entry, options));\n			}\n			__rec(collection, __s, performance.now() - __t, __v.length ?? 0);\n')
t+='''
import * as __fs from "node:fs";
const __m = (globalThis.__gcm ??= new Map());
if (!globalThis.__gch) { globalThis.__gch = true; globalThis.__gct = 0;
	const flush = () => { try { __fs.writeFileSync(`/tmp/gc/${process.pid}-${globalThis.__gcid ??= Math.random().toString(36).slice(2)}.json`, JSON.stringify([...__m])); } catch {} };
	globalThis.__gcf = flush; process.on("exit", flush); }
function __rec(c, s, ms, n) { const k = c + "|" + s; const v = __m.get(k) ?? [0, 0, 0]; v[0]++; v[1] += ms; v[2] += n; __m.set(k, v); if (performance.now() - globalThis.__gct > 500) { globalThis.__gct = performance.now(); globalThis.__gcf(); } }
'''
open(p,'w').write(t)

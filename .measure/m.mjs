import {chromium} from "playwright-core";import fs from "node:fs";
const pages=[...new Set(JSON.parse(fs.readFileSync("pages.json")))];const O="http://127.0.0.1:8123";
const b=await chromium.launch({channel:"chrome"});
const IMG=/<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
async function run(p,fix,slow){const c=await b.newContext({viewport:{width:1440,height:900}});const g=await c.newPage();const cdp=await c.newCDPSession(g);await cdp.send("Network.enable");
 const im=new Map();let bytes=0;cdp.on("Network.responseReceived",e=>{if(e.type==="Image")im.set(e.requestId,1)});cdp.on("Network.loadingFinished",e=>{if(im.has(e.requestId))bytes+=e.encodedDataLength});
 if(slow)await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:150,downloadThroughput:2e5,uploadThroughput:9e4});
 await g.addInitScript(()=>{window.__l=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.__l=e.startTime}).observe({type:"largest-contentful-paint",buffered:true})});
 await g.route(u=>u.origin===O&&u.pathname===p,async r=>{let t=fs.readFileSync("d/dist"+(p.endsWith("/")?p+"index.html":p),"utf8");if(fix){const i=Math.max(0,t.indexOf("<main"));t=t.slice(0,i)+t.slice(i).replace(IMG,x=>/\sloading=/.test(x)?x:x.replace("<img",'<img loading="lazy"'))}await r.fulfill({body:t,contentType:"text/html; charset=utf-8"})});
 try{await g.goto(O+p,{waitUntil:"load",timeout:90000})}catch(e){console.log("RESULT err",p,String(e).slice(0,80))}
 await g.waitForTimeout(slow?300:500);const r=await g.evaluate(()=>[performance.getEntriesByType("navigation")[0].loadEventEnd,window.__l]);await c.close();return {bytes,load:r[0],lcp:r[1]}}
const out=[];let i=0;await Promise.all([1,2,3].map(async()=>{while(i<pages.length){const p=pages[i++];const a=await run(p,0),f=await run(p,1);out.push([p,a.bytes,f.bytes])}}));
out.sort((x,y)=>(y[1]-y[2])-(x[1]-x[2]));const mb=x=>(x/1e6).toFixed(2);
console.log("RESULT pages opened",out.length,"image MB on load",mb(out.reduce((s,x)=>s+x[1],0)),"->",mb(out.reduce((s,x)=>s+x[2],0)),"| pages saving >0.1MB",out.filter(x=>x[1]-x[2]>1e5).length);
for(const x of out.slice(0,16))console.log("RESULT",x[0],mb(x[1]),"->",mb(x[2]));
for(const x of out.slice(0,5)){const a=[],f=[];for(let k=0;k<3;k++){a.push(await run(x[0],0,1));f.push(await run(x[0],1,1))}const md=(v,k)=>(v.map(z=>z[k]).sort((m,n)=>m-n)[1]/1000).toFixed(1);console.log("RESULT slow",x[0],"load s",md(a,"load"),"->",md(f,"load"),"lcp s",md(a,"lcp"),"->",md(f,"lcp"))}
await b.close();

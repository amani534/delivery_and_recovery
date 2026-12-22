import {setTimeout as sleep} from 'node:timers/promises';
const base=()=>process.env.TMS_BASE_URL;
class MinuteLimiter{
 constructor(max=25){this.max=max;this.times=[];}
 async take(){for(;;){const now=Date.now();this.times=this.times.filter(t=>now-t<60000);if(this.times.length<this.max){this.times.push(now);return;}await sleep(Math.max(50,60000-(now-this.times[0])));}}
}
const limiter=new MinuteLimiter(Number(process.env.TMS_REQUESTS_PER_MINUTE||25));
export class TMSClient{
 constructor(key=process.env.TMS_API_KEY){this.key=key;}
 async request(method,path,{body,headers={},attempts=5}={}){
  let last;
  for(let i=0;i<attempts;i++){
   await limiter.take();
   try{
    const r=await fetch(new URL(path,base()),{method,headers:{'Authorization':`Bearer ${this.key}`,'X-API-Key':this.key,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
    if(r.status===429||r.status>=500){last=new Error(`TMS ${r.status}`);await sleep(Math.min(8000,300*2**i+Math.random()*250));continue;}
    if(!r.ok)throw new Error(`TMS ${r.status}: ${(await r.text()).slice(0,300)}`);
    if(r.status===204)return {};
    return await r.json();
   }catch(e){last=e;if(i===attempts-1)break;await sleep(Math.min(8000,300*2**i+Math.random()*250));}
  } throw last||new Error('TMS request failed');
 }
 async getNdrByAwb(awb){const p=process.env.TMS_NDR_PATH||'/v1/ndr';const data=await this.request('GET',`${p}?awb=${encodeURIComponent(awb)}`);return data.items?.[0]||data.data?.[0]||data.ndr||data;}
 async listNdr({page=1,limit=100}={}){const p=process.env.TMS_NDR_PATH||'/v1/ndr';return this.request('GET',`${p}?page=${page}&limit=${limit}`);}
 async *allNdr(){let page=1;for(;;){const d=await this.listNdr({page,limit:Number(process.env.TMS_PAGE_SIZE||100)});const rows=d.items||d.data||d.results||[];yield* rows;if(!rows.length||d.next_page===null||d.has_more===false||(!d.next_page&&rows.length<Number(process.env.TMS_PAGE_SIZE||100)))break;page=d.next_page||page+1;}}
 async writeAction(awb,action,payload,key){
  const existing=await import('./db.js').then(m=>m.db.prepare('SELECT * FROM writebacks WHERE idempotency_key=?').get(key));
  if(existing?.status==='success')return JSON.parse(existing.payload);
  const db=(await import('./db.js')).db;
  db.prepare(`INSERT INTO writebacks(idempotency_key,awb,action,payload,status,created_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(idempotency_key) DO UPDATE SET status='pending'`).run(key,awb,action,JSON.stringify(payload),'pending',new Date().toISOString());
  // Reuse the same idempotency key on every retry. The sandbox should deduplicate it.
  try{
   const path=process.env.TMS_ACTIONS_PATH||'/v1/ndr/actions';
   const result=await this.request('POST',path,{body:{awb,action,...payload},headers:{'Idempotency-Key':key}});
   db.prepare("UPDATE writebacks SET status='success',payload=? WHERE idempotency_key=?").run(JSON.stringify(result),key);
   return result;
  }catch(err){
   // Keep pending state. A retry with the same key is safe only if the server honours Idempotency-Key.
   db.prepare("UPDATE writebacks SET status='unknown' WHERE idempotency_key=?").run(key);
   throw err;
  }
 }
}

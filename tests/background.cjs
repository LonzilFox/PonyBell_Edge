// node tests/background.cjs    No network, no extension install. Uses a stubbed
// Chromium message bus, in-memory storage, clock and Audio to exercise real scripts.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'../PonyBell');
const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));
const channels=['local','party','personal','disconnect','reconnecting','recovered'];
let count=0;
const test=(c,explain)=>{assert.ok(c,explain);count++;console.log('  OK',explain)};
const files=[manifest.action.default_popup,manifest.background.service_worker,...manifest.content_scripts.flatMap(s=>s.js),...Object.values(manifest.icons),'speaker.html','speaker.js','popup.css','popup.js',...channels.map(k=>'sounds/'+k+'.wav')];
test(files.every(f=>fs.existsSync(path.join(dir,f))),'Extension resources present');
test(manifest.permissions.join(',')==='storage,offscreen,alarms'&&manifest.content_scripts[0].matches.join('')==='https://pony.town/*','Least-privilege manifest');
let now=Date.now(),next=1,opening=0,failAudio=false,worker,speaker,hooks={};
const timers=new Map(),active=new Set(),history=[],local={},session={};
const timeOut=(fn,ms)=>{const id=next++;timers.set(id,{fn,time:now+ms});return id};
const settle=async()=>{for(let k=0;k<5;k++)await new Promise(resolve=>setImmediate(resolve))};
async function advance(dt){
  now+=dt;
  for(const [id,t] of timers){if(t.time<=now){timers.delete(id);t.fn()}}
  await settle();
}
class SimAudio{
  constructor(url){this.url=url;this.handlers={}}
  addEventListener(kind,callback){this.handlers[kind]=callback}
  pause(){active.delete(this)}
  async play(){
    if(failAudio)throw Error('mock audio error');
    active.add(this);history.push(this);
    timeOut(()=>{active.delete(this);this.handlers.ended?.()},1000)
  }
}
const id='bell';
const url=f=>'chrome-extension://'+id+'/'+f;
const sender=name=>({id,url:url(name)});
const game={id,url:'https://pony.town/main',tab:{id:42},frameId:0,documentId:'doc1'};
const ready={ready:true,game:true,active:'local',down:'',bg:true};
const storage=obj=>({
  get:async keys=>Object.fromEntries((keys===null?Object.keys(obj):[keys].flat()).filter(k=>k in obj).map(k=>[k,structuredClone(obj[k])])),
  set:async data=>Object.assign(obj,structuredClone(data)),remove:async key=>delete obj[key]});
function dispatch(listener,msg,from){
  return new Promise((res,rej)=>{
    if(!listener)return rej(Error('Receiving end does not exist'));
    const keep=listener(msg,from,res);
    if(!keep)res(undefined);
  });
}
function load(kind){
  const api={
    runtime:{id,getURL:url,onMessage:{addListener:fn=>{if(kind==='worker')worker=fn;else speaker=fn}},
      sendMessage:msg=>dispatch(msg.to==='worker'?worker:speaker,msg,sender(kind==='worker'?'worker.js':'speaker.html')),
      getContexts:async()=>speaker?[{}]:[]},
    storage:{local:storage(local),session:storage(session)},
    tabs:{update:async()=>({}),onUpdated:{addListener:fn=>hooks.update=fn},onRemoved:{addListener:fn=>hooks.remove=fn},
          query:async()=>[{id:13}],sendMessage:async(tab,msg,opts)=> {
            if(tab!==42||msg.op!=='probe'||opts.documentId!=='doc1')throw Error('Unknown tab');
            return ready;
          }},
    offscreen:{closeDocument:async()=>{speaker=undefined;},createDocument:async options=>{
      assert.equal(options.reasons[0],'AUDIO_PLAYBACK');assert.equal(options.url,'speaker.html');
      opening++;await settle();load('speaker');
    }}
  };
  const ctx=vm.createContext({console,chrome:api,Audio:SimAudio,Date:{now:()=>now},setTimeout:timeOut,clearTimeout:id=>timers.delete(id),importScripts:file=>execute(file)});
  function execute(f){vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f})}
  execute(kind+'.js');
}
const request=(op,data={},from=game)=>dispatch(worker,{to:'worker',op,...data},from);
const popup=(op,data)=>request(op,data,sender('popup.html'));
const alert=(kind,bg=true)=>request('alert',{kind,bg,source:'line'});
const played=kind=>history.at(-1)?.url===url('sounds/'+kind+'.wav');
(async()=>{
 load('worker');
 await request('state',{state:{...ready,extra:'private chat'}});
 test(session['game:42'].ready&&JSON.stringify(session).indexOf('private chat')<0,'No message text saved');
 test((await popup('inspect')).game.id===42,'Detects game in a different tab');
 test((await alert('personal',false)).skipped&&!history.length,'Foreground silent by default');
 test(session.decision.id===42 && session.decision.code==='foreground' && session.decision.kind==='personal','Panel identifies the foreground filter');
 await Promise.all([alert('local'),alert('party'),alert('personal')]);
 test(opening===1,'Only one offscreen page on simultaneous cold starts');
 test(played('personal')&&active.size===1,'Private sound wins over nearby signals');
 test(history.at(-1).volume===.72,'Default volume reaches speaker');
 test(session.decision.code==='started','Panel distinguishes playback start from detection');
 test((await alert('personal')).skipped,'Limits burst within channel');
 test(session.decision.code==='cooldown','Panel explains a blocked repeat');
 await advance(500);
 test((await alert('local')).skipped,'Local rate limit');
 await advance(600);
 test((await alert('personal')).ok&&played('personal'),'Local limit never blocks private notification');
 await advance(10000);
 speaker=undefined;
 await alert('party');
 test(played('party')&&opening===2,'An idle player is recreated');
 local.config={volume:35,local:false};
 test((await alert('local')).skipped,'Channel disabled');
 test(session.decision.code==='channel','Panel identifies disabled channels');
 await advance(3000);await alert('party');
 test(history.at(-1).volume===.35,'Custom volume');
 test(await request('alert',{kind:'personal',bg:true},{...game,url:'https://invalid.example/'})===undefined,'Reject unexpected host');
 test(await request('alert',{kind:'personal',bg:true},{...game,frameId:3})===undefined,'Reject iframe');
 test(await request('preview',{kind:'personal'})===undefined,'Page cannot request popup-only commands');
 test((await popup('preview',{kind:'local',volume:25})).ok&&played('local'),'Preview independent of channel toggle');
 const n=history.length;
 test((await popup('schedule')).ok,'Delayed preview scheduled');
 await advance(4500);
 test(history.length===n,'No early sound');
 load('worker'); // resets volatile state, as when the popup closes and worker restarts
 await advance(500);
 test(history.length===n+1&&played('personal')&&session.test.scope==='background'&&session.test.ok,'Audio after popup closed with background probe and worker restart');
 await advance(5000);
 test(history.length===n+1,'Secondary timer does not duplicate test sound');
 await popup('schedule');
 const primary=[...timers.entries()].find(([,v])=>v.time===now+5000);
 timers.delete(primary[0]); speaker=undefined;
 await advance(5400);await settle(); // finish the mock cold start
 test(history.length===n+2&&session.test.ok,'Test survives a player that expires during the countdown');
 await advance(3000);
 hooks.update(42,{frozen:true});await settle();
 test(played('disconnect')&&session['game:42'].down==='frozen','Frozen background game reports loss of monitoring');
 const interrupted=history.length;
 hooks.update(42,{discarded:true});await settle();
 test(session['game:42'].down==='discarded'&&history.length===interrupted,'Do not re-alert when a frozen page is discarded');
 hooks.update(42,{status:'loading'}); await settle();
 test(!session['game:42'],'Clear on reload');
 await request('state',{state:ready});hooks.update(42,{frozen:true});await settle();
 hooks.update(42,{frozen:false});await settle();
 test(session['game:42']?.ready&&session['game:42'].down==='','Recheck tab when unfrozen');
 await advance(30000);
 failAudio=true;
 test(!(await alert('personal')).ok&&!session.latest.ok,'Record playback errors');
 test(session.decision.code==='error','Distinguish a playback error from filtering');
 failAudio=false;
 test((await alert('personal')).ok&&session.latest.ok,'Failed playback does not consume cooldown');
 hooks.remove(42);await settle();
 test(!session['game:42'],'Tab removal clears state');
 test(!session.decision,'Tab removal clears the old result');
 await popup('schedule');await advance(5000);
 test(session.test.scope==='audio','Distinguish audio-only tests without game');
 local.config={volume:0};
 test((await popup('schedule')).error==='volume','Warn about zero volume');
 test(session.audioLog.some(x=>x.stage==='audio response' && x.ok===false),'Playback failure diagnostic');
 test(session.audioLog.length<=40,'Bounded diagnostics');
 test((await popup('resetAudio')).ok && session.audioLog.at(-1).stage==='audio reset','Reset recreates player');
 local.config={volume:72};
 test((await popup('preview',{kind:'personal',volume:72})).ok,'Preview after reset');
 await advance(2000);
 await request('state',{state:{...ready,rows:100,roots:3,tabs:4,received:9,changes:12,mode:'shift'}});
 test(session['game:42'].received===9&&session['game:42'].mode==='shift','Keep transcript change counters');
 await request('alert',{kind:'personal',bg:true,source:'popup'});
 test(session.decision.source==='popup'&&session.decision.code==='started'&&played('personal'),'Accept a floating whisper');
 await request('watchDiagnostic',{stage:'row filtered',kind:'local',detail:'keyword',bg:true});
 test(session.decision.code==='keyword','Local keyword filter visible in panel');
 await request('watchDiagnostic',{stage:'arbitrary chat',kind:'arbitrary chat',detail:'arbitrary chat'});
 await request('state',{state:{...ready,rows:'arbitrary chat',mode:'arbitrary chat',received:-1}});
 test(session['game:42'].rows===0 && session['game:42'].received===0 && !JSON.stringify(session).includes('arbitrary chat'),'Diagnostics retain only recognized metadata');
 local.config={volume:0};
 await alert('personal');test(session.decision.code==='volume','Zero volume is reported');
 local.config={enabled:false};
 await alert('party');test(session.decision.code==='master','Disabled master switch is reported');
 console.log('PASS',count,'tests');
})().catch(e=>{console.error(e);process.exitCode=1});

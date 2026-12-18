'use strict';
importScripts('common.js');
const P = globalThis.PonyBell;
const session = chrome.storage.session;
const speakerURL = chrome.runtime.getURL('speaker.html');
const popupURL = chrome.runtime.getURL('popup.html');
const gameKey = id => P.prefix + id;
const config = async () => P.settings((await chrome.storage.local.get('config')).config);
let opening;
let logQueue = Promise.resolve();
function diagnostic(stage, data = {}) {
  logQueue = logQueue.catch(()=>{}).then(async()=>{
    const {audioLog=[]} = await session.get('audioLog');
    await session.set({audioLog:[...audioLog,{time:Date.now(),stage,...data}].slice(-40)});
  });
  return logQueue.catch(()=>{});
}
async function ensurePlayer() {
  if (!opening) {
    opening = (async () => {
      const docs = await chrome.runtime.getContexts({
        contextTypes:['OFFSCREEN_DOCUMENT'], documentUrls:[speakerURL]
      });
      if (!docs.length) {
        await chrome.offscreen.createDocument({
          url:'speaker.html', reasons:['AUDIO_PLAYBACK'],
          justification:'Play a short local sound for Pony Town messages, disconnections or the requested audio test.'
        });
      }
    })().finally(() => { opening = undefined; });
  }
  await opening;
}
async function speaker(op, options) {
  await diagnostic("audio request",{op,kind:options.kind});
  for (let i = 0; i < 2; i++) {
    try {
      await ensurePlayer();
      const result = await chrome.runtime.sendMessage({to:'speaker',op,...options});
      if (!result) throw Error('Missing audio response');
      await diagnostic("audio response",{op,kind:options.kind,...result});
      return result;
    } catch (e) {
      await diagnostic("audio transport error",{detail:String(e.message || e)});
      if (i === 0) await new Promise(resolve => setTimeout(resolve,150));
    }
  }
  return {ok:false, error:'player'};
}
// Serialize state changes per tab. A later navigation must not inherit an old
// disconnected state. No URL, sender name or text is kept in storage.
const queues = new Map();
function serial(id, task) {
  const next = (queues.get(id) || Promise.resolve()).catch(() => {}).then(task);
  queues.set(id,next);
  const tidy = () => { if (queues.get(id) === next) queues.delete(id); };
  next.then(tidy,tidy);
  return next;
}
async function getGame(id) {
  const key = gameKey(id);
  return (await session.get(key))[key];
}
async function record(sender, data) {
  const id = sender.tab.id;
  const state = {
    id, documentId:sender.documentId, time:Date.now(),
    ready:!!data.ready, game:!!data.game, bg:!!data.bg,
    active:P.channels.slice(0,3).includes(data.active) ? data.active : '',
    down:['network','dialog','menu','reconnecting'].includes(data.down) ? data.down : ''
  };
  const previous = await getGame(id);
  const s = await config();
  state.keepActive = s.keepActive;
  for (const k of ['rows','roots','tabs','changes','received','filtered','standalone','mutations']) {
    state[k] = Number.isSafeInteger(data[k]) && data[k]>=0 ? data[k] : 0;
  }
  state.mode = ['startup','empty','tab','baseline','append','shift','head','slot','edit','move','trim','history'].includes(data.mode) ? data.mode : '';
  if (!previous || ['ready','rows','roots','tabs','bg','down','active','changes','received','filtered','standalone'].some(k=>previous[k]!==state[k])) {
    const {id:unused,documentId:doc,time:stamp,keepActive:keep,game:playing,...summary} = state;
    await diagnostic('watch state',summary);
  }
  await session.set({[gameKey(id)]:state});
  if (!previous || previous.keepActive !== s.keepActive) {
    try { await chrome.tabs.update(id,{autoDiscardable:!s.keepActive}); } catch {}
  }
  if (previous?.down === "heartbeat" && !state.down && state.game) await alertFor(id,"recovered",state.bg,"browser","recovered");
  return {ok:true};
}
const limits = new Map();
async function alertFor(id, kind, bg, source, why) {
  const s = await config();
  const now = Date.now();
  const event = {kind,bg,source};
  const resultFor = code => ({id,kind,bg,source,code,time:now});
  await diagnostic('event',event);
  if (!P.enabledFor(kind,bg,s)) {
    const reason = !s.enabled ? 'master' : !s[kind] ? 'channel' : !s.volume ? 'volume' : 'foreground';
    await diagnostic('filtered',{...event,reason,enabled:s.enabled,channel:s[kind],volume:s.volume,backgroundOnly:s.backgroundOnly});
    await session.set({decision:resultFor(reason)});
    return {ok:true, skipped:true};
  }
  const key = id + '/' + kind;
  if (limits.has(key) && now-limits.get(key) < P.gap(kind,s)) {
    await diagnostic('cooldown',{kind});
    await session.set({decision:resultFor('cooldown')});
    return {ok:true, skipped:true};
  }
  limits.set(key,now);
  const response = await speaker('play',{kind,volume:s.volume});
  if (!response.ok && limits.get(key) === now) limits.delete(key);
  const decision=resultFor(!response.ok ? 'error' : response.merged ? 'merged' : 'started');
  if (!response.merged) {
    const latest = {kind,time:now,ok:!!response.ok,source,why};
    await session.set({latest,decision});
  } else {
    await session.set({decision});
  }
  return response;
}
async function forgetTab(id) {
  await session.remove(gameKey(id));
  if ((await session.get('decision')).decision?.id===id) await session.remove('decision');
}
async function browserState(id, change) {
  const game = await getGame(id);
  if (!game) return;
  if (change.discarded || change.frozen) {
    const why = change.discarded ? 'discarded' : 'frozen';
    await session.set({[gameKey(id)]:{...game,time:Date.now(),down:why,ready:false,bg:true}});
    if (!game.down && (game.game || game.ready)) await alertFor(id,'disconnect',true,'browser',why);
  } else if (change.status === 'loading') {
    await forgetTab(id);
  } else if (change.frozen === false && game.down === 'frozen') {
    const probed = await probe(game);
    if (probed) await record({tab:{id},documentId:game.documentId},probed);
  }
}
chrome.tabs.onUpdated.addListener((id,change) => {
  if (change.status !== 'loading' && !('frozen' in change) && !change.discarded) return;
  serial(id,() => browserState(id,change)).catch(() => {});
});
chrome.tabs.onRemoved.addListener(id => {
  for (const kind of P.channels) limits.delete(id + '/' + kind);
  serial(id,() => forgetTab(id)).catch(() => {});
});
async function probe(game) {
  if (!game) return null;
  let timer;
  try {
    const options = game.documentId ? {documentId:game.documentId} : {frameId:0};
    return await Promise.race([
      chrome.tabs.sendMessage(game.id,{to:'watch',op:'probe'},options),
      new Promise(resolve => {timer=setTimeout(() => resolve(null),1500);})
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
async function inspect() {
  const snapshot = await session.get(null);
  const active = (await chrome.tabs.query({active:true,currentWindow:true}))[0];
  const game = (active && snapshot[gameKey(active.id)]) || P.newest(snapshot);
  if (!game || game.down === 'frozen' || game.down === 'discarded') return {ok:true, game};
  const live = await probe(game);
  return {ok:true, game:live ? {...game,...live} : {...game, ready:false,unreachable:true}};
}
async function scheduleTest() {
  const s = await config();
  if (!s.volume) return {ok:false, error:'volume'};
  const game = P.newest(await session.get(null));
  const due = Date.now() + 5000;
  const response = await speaker('schedule',{due,tab:game?.id});
  if (response.ok) {
    await session.set({due});
    // The player can be near its idle timeout when the button is pressed.
    // Its own timer is primary. Keep a short independent fallback while the
    // worker is awake, consuming the same request at most once.
    setTimeout(() => finishTest(game?.id,due).catch(() => {}),Math.max(0,due-Date.now()+350));
  }
  return response;
}
function finishTest(id,due) {
  return serial('test',() => runTest(id,due));
}
// The offscreen timer survives popup dismissal. Check the actual game tab at
// test time; audio works even without a live game, and the UI says which was tested.
async function runTest(id, due) {
  if ((await session.get('due')).due !== due) return {ok:false};
  const game = Number.isInteger(id) ? await getGame(id) : null;
  const state = await probe(game);
  const s = await config();
  const result = s.volume ? await speaker('play',{kind:'personal',volume:s.volume,preview:true}) : {ok:false,error:'volume'};
  const scope = !game ? 'audio' : !state ? 'unreachable' : state.down || !state.ready ? 'nochat' : state.bg ? 'background' : 'front';
  await session.set({due:0,test:{time:Date.now(),ok:!!result.ok,scope}});
  return {ok:!!result.ok};
}
function handle(msg,sender) {
  if (sender.id !== chrome.runtime.id) return;
  if (sender.url === popupURL) {
    if (msg.op === 'resetAudio') return (async()=>{
      try {
        if (opening) await opening;
        const docs = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[speakerURL]});
        if (docs.length) await chrome.offscreen.closeDocument();
        await session.set({due:0});
        limits.clear();
        await ensurePlayer();
        await diagnostic('audio reset');
        return {ok:true};
      } catch(e) { await diagnostic('reset error',{detail:String(e.message||e)}); return {ok:false,error:'player'}; }
    })();
    if (msg.op === 'inspect') return inspect();
    if (msg.op === 'schedule') return scheduleTest();
    if (msg.op === 'preview' && P.channels.includes(msg.kind)) {
      const volume = Math.max(0,Math.min(100,Number(msg.volume) || 0));
      return volume ? speaker('play',{kind:msg.kind,volume,preview:true}) : Promise.resolve({ok:false,error:'volume'});
    }
    return;
  }
  if (sender.url === speakerURL && msg.op === 'testDue') return finishTest(msg.tab,msg.due);
  if (!Number.isInteger(sender.tab?.id) || sender.frameId !== 0 || !sender.url?.startsWith('https://pony.town/')) return;
  const id = sender.tab.id;
  if (msg.op === 'watchDiagnostic') {
    const stage=['watch started','scan error','startup error','row filtered'].includes(msg.stage) ? msg.stage : 'watch error';
    const kind=P.channels.includes(msg.kind) ? msg.kind : undefined;
    const detail=['self','keyword','connection','TypeError','ReferenceError','RangeError','SyntaxError','Error'].includes(msg.detail) ? msg.detail : '';
    return diagnostic(stage,{kind,detail}).then(async()=>{
      if (stage==='row filtered' && kind && ['self','keyword','connection'].includes(detail)) {
        await session.set({decision:{id,kind,source:'row',bg:msg.bg===true,code:detail,time:Date.now()}});
      }
      return {ok:true};
    });
  }
  if (msg.op === 'state' && msg.state) return serial(id,() => record(sender,msg.state));
  if (msg.op === 'alert' && P.channels.includes(msg.kind)) {
    const source = ['line','popup','badge','status'].includes(msg.source) ? msg.source : 'line';
    const why = ['dialog','network','menu','reconnecting','recovered'].includes(msg.why) ? msg.why : '';
    return alertFor(id,msg.kind,msg.bg === true,source,why);
  }
}
chrome.runtime.onMessage.addListener((msg,sender,respond) => {
  if (msg?.to !== 'worker') return;
  const result = handle(msg,sender);
  if (!result) return;
  result.then(respond,() => respond({ok:false,error:'worker'}));
  return true;
});

// Browser-side watchdog runs even when the game renderer is throttled.
if (chrome.alarms) {
 const arm = () => chrome.alarms.create('ponybell-watchdog',{periodInMinutes:0.5});
 arm(); chrome.runtime.onStartup?.addListener(arm); chrome.runtime.onInstalled?.addListener(arm);
 chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== 'ponybell-watchdog') return;
  const snapshot = await session.get(null);
  for (const game of Object.values(snapshot).filter(v=>v && Number.isInteger(v.id) && (v.game || v.ready))) {
   await serial(game.id,async()=>{
    const current = await getGame(game.id); if (!current) return;
    const live = await probe(current);
    if (live) { await record({tab:{id:game.id},documentId:current.documentId},live); return; }
    if (!current.down && Date.now()-current.time>20000) {
     await session.set({[gameKey(game.id)]:{...current,down:'heartbeat',ready:false}});
     await alertFor(game.id,'disconnect',true,'browser','heartbeat');
    }
   }).catch(()=>{});
  }
 });
}

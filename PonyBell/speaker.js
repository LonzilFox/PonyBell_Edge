'use strict';
// This extension page has its own audio output, independent of the game tab.
const active = new Map();
const priority = {local:1, party:2, personal:3, disconnect:4, reconnecting:4, recovered:4};
let timer;
async function play(kind,level,preview) {
  if (!Object.hasOwn(priority,kind) || !Number.isFinite(level) || level <= 0) return {ok:false,error:'volume'};
  const now = Date.now();
  for (const [key,item] of active) {
    if (preview || item.preview || priority[key] <= priority[kind]) {
      item.player.pause();
      active.delete(key);
    } else if (now - item.start < 550) {
      // A nearby public message should never drown out a whisper.
      return {ok:true, merged:true};
    }
  }
  const player = new Audio(chrome.runtime.getURL('sounds/' + kind + '.wav'));
  player.volume = Math.min(level / 100,1);
  player.muted = false;
  const entry = {player,start:now,preview:!!preview};
  active.set(kind,entry);
  const done = () => { if (active.get(kind) === entry) active.delete(kind); };
  player.addEventListener('ended',done,{once:true});
  player.addEventListener('error',done,{once:true});
  let deadline;
  try {
    await Promise.race([player.play(), new Promise((_,reject) => {
      deadline = setTimeout(() => reject(Error('timeout')),4000);
    })]);
    return {ok:true};
  } catch (e) {
    const superseded = e.name === 'AbortError' && active.get(kind) !== entry;
    player.pause();
    done();
    return superseded ? {ok:true,merged:true} : {ok:false,error:'playback',detail:String(e.name || 'Error') + ': ' + String(e.message || e)};
  } finally {
    clearTimeout(deadline);
  }
}
chrome.runtime.onMessage.addListener((msg,sender,respond) => {
  if (sender.id !== chrome.runtime.id || msg?.to !== 'speaker') return;
  if (msg.op === 'schedule') {
    clearTimeout(timer);
    timer = setTimeout(() => {
      chrome.runtime.sendMessage({to:'worker',op:'testDue',tab:msg.tab,due:msg.due}).catch(() => {});
    }, Math.max(0,Math.min(5000,msg.due-Date.now())));
    respond({ok:true});
    return;
  }
  if (msg.op === 'play') {
    play(msg.kind,msg.volume,msg.preview).then(respond,() => respond({ok:false,error:'playback'}));
    return true;
  }
});

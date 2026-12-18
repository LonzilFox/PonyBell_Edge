'use strict';
const P = globalThis.PonyBell;
const $ = id => document.getElementById(id);
const rows = [
  ['personal','Personal','私聊','private','#81ebc4','#204239'],
  ['party','Party','队伍','party','#c0afff','#393454'],
  ['local','Local','附近','local','#8fcbff','#213b54'],
  ['disconnect','掉线','连接中断','down','#ffb28d','#4a322e'],
  ['reconnecting','正在重连','尝试恢复连接','clock','#ffd080','#4a402e'],
  ['recovered','恢复连接','连接恢复','local','#81ebc4','#204239']
];
const reasons = {reconnecting:'正在重连', heartbeat:'后台页面未响应', recovered:'恢复连接',dialog:'游戏提示已断线',network:'网络中断',menu:'已返回选服页',frozen:'标签页已冻结',discarded:'标签页已被卸载'};
const scopeText = {audio:'仅试听声音，未找到游戏页', background:'后台已响应，已请求播放', front:'已试听，游戏仍在前台', nochat:'已试听，未检测到可用聊天框', unreachable:'已试听，游戏页未响应'};
const send = (op,data = {}) => chrome.runtime.sendMessage({to:'worker',op,...data});
const timeText = stamp => new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false});
const decisions = {
  started:'已启动播放', foreground:'仅限后台，本次在前台', cooldown:'未到提醒间隔',
  channel:'此类提醒已关闭', volume:'提示音量为零', master:'总开关已关闭',
  merged:'与其他提示音合并', error:'播放失败', self:'忽略本人消息', keyword:'未匹配关键词', connection:'连接中断'
};
const modes = {
  startup:'等待页面', empty:'等待消息', baseline:'载入记录', tab:'切换频道',
  append:'追加消息', shift:'滚动更新', head:'顶部更新', slot:'改写消息',
  move:'调整顺序', trim:'移除旧行', edit:'编辑旧行', history:'载入历史'
};
const traceFields = ['ready','bg','active','down','rows','roots','tabs','mode','mutations','changes','received','standalone','filtered'];
let cfg, game, test, latest, decision, due = 0, ticker = 0, noticeUntil = 0, revision = 0;
const svg = name => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg','use');
  use.setAttribute('href','#s-' + name);
  icon.setAttribute('aria-hidden','true');
  icon.append(use);
  return icon;
};
function makeRow([id,name,hint,icon,tone,back]) {
  const el = document.createElement('div');
  el.className = 'channel';
  el.style.setProperty('--tone',tone);
  el.style.setProperty('--back',back);
  const accent = document.createElement('span');
  accent.className = 'icon';
  accent.append(svg(icon));
  const label = document.createElement('label');
  label.className = 'name';
  label.htmlFor = id;
  const text = document.createElement('strong');
  text.textContent = name;
  const desc = document.createElement('small');
  desc.textContent = hint;
  label.append(text,desc);
  const preview = document.createElement('button');
  preview.type = 'button';
  preview.className = 'preview';
  preview.title = '试听' + P.labels[id] + '提示音';
  preview.setAttribute('aria-label',preview.title);
  preview.append(svg('play'));
  preview.addEventListener('click',async () => {
    preview.classList.add('playing');
    setTimeout(() => preview.classList.remove('playing'),650);
    const result = await send('preview',{kind:id,volume:Number($('volume').value)}).catch(() => null);
    if (!result?.ok) playbackError(result);
    else notice('正在试听' + P.labels[id] + '提示音',false,1500);
  });
  const control = document.createElement('label');
  control.className = 'switch';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.id = id;
  box.setAttribute('aria-label',name+'提醒');
  control.append(box,document.createElement('span'));
  el.append(accent,label,preview,control);
  $('channels').append(el);
}
function notice(text,fail = false,ms = 3500) {
  noticeUntil = Date.now()+ms;
  $('feedback').textContent = text;
  $('feedback').classList.toggle('error',fail);
  setTimeout(() => { if (Date.now() >= noticeUntil) renderDetails(); },ms+30);
}
function playbackError(result) {
  notice(result?.error === 'volume' ? '请先调高提示音量' : '声音启动失败，请检查扩展和 Edge 混音器',true);
}
function renderState() {
  if (!cfg) return;
  let state = '', hint = '', style = '';
  const channel = {personal:'Personal',party:'Party',local:'Local'}[game?.active];
  if (!cfg.enabled || !cfg.volume || P.channels.every(key => !cfg[key])) {
    state = !cfg.enabled ? '已暂停提醒' : !cfg.volume ? '音量为零' : '所有提醒均已关闭';
    style = 'paused';
  } else if (!game) {
    state = '等待游戏页面';
    hint = '请刷新 pony.town，进入游戏后展开聊天记录。';
  } else if (game.down) {
    state = reasons[game.down] || '连接中断';
    hint = '请切回游戏检查连接。扩展不会自动重连。';
    style = 'error';
  } else if (game.unreachable) {
    state = '页面未响应';
    hint = '请恢复游戏标签页并刷新，再展开聊天记录。';
  } else if (!game.ready) {
    state = '等待聊天记录';
    hint = '进入游戏后展开聊天记录，建议停在 Local。';
  } else {
    state = '已找到聊天框' + (channel ? ' · '+channel : '');
    style = 'good';
    if (game.active && game.active !== 'local') hint = '建议选 Local 并显示三类消息，避免漏掉被过滤的内容。';
  }
  $('status').className = style;
  $('statusText').textContent = state;
  $('hint').textContent = hint;
  $('hint').hidden = !hint;
}
function renderListening() {
  const result = decision && game?.id===decision.id ? decision : null;
  const line = $('decisionText');
  line.hidden = !result;
  line.dataset.state = result?.code || '';
  line.textContent = result ? [timeText(result.time),P.labels[result.kind],decisions[result.code] || '已识别'].join(' · ') : '';
  $('watchSummary').textContent = game && !game.unreachable ?
    '聊天记录 '+(game.rows||0)+' 行 · '+(modes[game.mode] || '监听中')+
    '\n本页识别 '+(game.received||0)+' 次 · 筛掉 '+(game.filtered||0)+' 次 · 弹出 '+(game.standalone||0)+' 次' :
    '尚未连接到游戏页，请刷新游戏并展开聊天记录。';
  $('listenTip').textContent = cfg.backgroundOnly ?
    '游戏在前台时不会自动响。想在前台测试新消息，请关闭「仅在后台提醒」。' :
    '前台、后台都可提醒。试听只检查播放，测试消息识别需要一条新消息。';
}
async function renderLog() {
  const {audioLog=[]} = await chrome.storage.session.get('audioLog');
  const lines = audioLog.map(({time,stage,...data})=>timeText(time)+' '+stage+' '+JSON.stringify(data));
  if (game) {
    const snapshot=Object.fromEntries(traceFields.map(k=>[k,game[k]]));
    lines.unshift('watch snapshot '+JSON.stringify(snapshot));
  }
  const box=$('audioLog');
  const pinned=box.scrollTop+box.clientHeight>=box.scrollHeight-8;
  const value=lines.join('\n') || '暂无记录';
  if (box.textContent!==value) {
    box.textContent=value;
    if (pinned) box.scrollTop=box.scrollHeight;
  }
}
function renderDetails() {
  renderListening();
  const seen = game?.observed;
  $('observed').textContent = seen ? '最近识别　'+timeText(seen.time)+' · '+P.labels[seen.kind]+(seen.source === 'badge' ? '未读标记' : seen.source === 'popup' ? '弹出消息' : '消息') : '本页暂无新消息记录';
  const last = latest && (timeText(latest.time)+' · '+(reasons[latest.why] || P.labels[latest.kind])+(latest.ok ? '' : '播放失败'));
  $('latest').textContent = last ? '最近提醒　'+last : '本次浏览器会话暂无提醒';
  const result = test && (test.ok ? scopeText[test.scope] : '试听失败，请检查音量及扩展');
  $('testResult').textContent = test ? '后台试听　'+timeText(test.time)+' · '+result : '本次浏览器会话尚未试听';
  if (Date.now() < noticeUntil) return;
  const testing = due > Date.now() - 2500;
  const justTested = test && Date.now()-test.time < 45000;
  $('feedback').textContent = testing ? '现在切换到其他软件，关闭面板也能试听' :
    justTested ? result : last ? '上次提醒　'+last : '点击后可切换到其他软件';
  $('feedback').classList.toggle('error',Boolean(!testing && (justTested ? !test.ok : latest && !latest.ok)));
}
function countdown() {
  clearInterval(ticker);
  const update = () => {
    const left = Math.ceil((due - Date.now())/1000);
    $('delayed').disabled = left > -2;
    $('delayed').querySelector('span').textContent = left > 0 ? left + ' 秒后响起' : left > -2 ? '正在检查游戏页面…' : '5 秒后后台试听';
    if (left <= -2) clearInterval(ticker);
  };
  if (due > Date.now()-2000) ticker = setInterval(update,200);
  update();
  renderDetails();
}
function volume() {
  $('level').textContent = $('volume').value+'%';
  $('volume').style.setProperty('--fill',$('volume').value+'%');
}
async function refresh() {
  const tick = ++revision;
  const [state,values] = await Promise.all([
    send('inspect').catch(() => null),
    chrome.storage.session.get(['due','test','latest','decision'])
  ]);
  if (tick !== revision) return;
  game = state?.game;
  ({due=0,test,latest,decision}=values);
  renderState(); countdown();
  if ($('audioDiagnostics').open) await renderLog();
}
async function init() {
  rows.forEach(makeRow);
  cfg = P.settings((await chrome.storage.local.get('config')).config);
  for (const key of Object.keys(cfg)) {
    const el = $(key);
    const check = el.type === 'checkbox';
    if (check) el.checked = cfg[key]; else el.value = String(cfg[key]);
    el.addEventListener(check || key.endsWith('Gap') ? 'change' : 'input', () => {
      if (key.endsWith('Gap') && (!el.value.trim() || !el.validity.valid || !Number.isFinite(el.valueAsNumber))) {
        el.value = String(cfg[key]);
        notice('请输入 0–86400 秒，已保留原设置',true);
        return;
      }
      cfg[key] = check ? el.checked : typeof P.defaults[key] === 'number' ? Number(el.value) : el.value;
      if (key === 'volume') volume();
      renderState(); renderListening();
      chrome.storage.local.set({config:{...cfg}}).catch(() => notice('设置保存失败，请重新加载扩展',true));
    });
  }
  volume();
  $('delayed').addEventListener('click',async () => {
    $('delayed').disabled = true;
    noticeUntil = 0;
    const result = await send('schedule').catch(() => null);
    if (!result?.ok) {
      $('delayed').disabled = false;
      playbackError(result);
    } else {
      await refresh();
    }
  });
  $('audioDiagnostics').addEventListener('toggle',async () => {
    if (!$('audioDiagnostics').open) return;
    await refresh();
    $('audioLog').scrollTop=$('audioLog').scrollHeight;
    $('audioDiagnostics').scrollIntoView({block:'nearest'});
  });
  $('resetAudio').addEventListener('click',async()=>{
    const r=await send('resetAudio').catch(()=>null);
    notice(r?.ok?'后台播放器已重置':'重置失败',!r?.ok); await renderLog();
  });
  let directPlayer;
  $('directAudio').addEventListener('click',async()=>{
    try { directPlayer?.pause(); directPlayer=new Audio(chrome.runtime.getURL('sounds/personal.wav')); directPlayer.volume=Number($('volume').value)/100; await directPlayer.play(); notice('直接试听已启动'); }
    catch(e) { notice('直接试听失败：'+e.message,true); }
  });
  $('copyAudioLog').addEventListener('click',async()=>{
    try { await renderLog(); await navigator.clipboard.writeText($('audioLog').textContent); notice('日志已复制'); } catch { notice('复制失败，请手动选择日志',true); }
  });
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='session' && changes.audioLog && $('audioDiagnostics').open) renderLog();});
  $('settings').addEventListener('toggle',() => {
    if ($('settings').open) {
      refresh();
      requestAnimationFrame(() => $('settings').scrollIntoView({block:'nearest'}));
    }
  });
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'session' && Object.keys(changes).some(k=>k !== 'audioLog')) refresh();
  });
  await refresh();
}
init().catch(() => notice('初始化失败，请重新加载扩展',true));

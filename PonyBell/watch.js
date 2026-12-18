// Read-only. Never inject code into the page, send game commands, or change a DOM node.
(() => {
  'use strict';
  const P = globalThis.PonyBell;
  const LOG = '.chat-log-scroll-inner, .chat-log-scroll, .chat-log, chat-log, [data-chat-log]';
  const TABS = '.chat-log-tab, .chat-log-tabs [role="tab"], .chat-log-tabs-container [role="tab"]';
  const LINE = '.chat-line, [data-chat-line]';
  const DIALOG = '[role="alert"], [role="dialog"], dialog, .modal, .modal-body, .modal-content, .alert, .game-error, .disconnect, .disconnected, .connection-error, .error-message, .disconnect-message, .toast, .toast-message, .notification, .game-message, .game-status, .game-overlay, .game-notice, .connecting';
  const PLAY = 'button.btn-success, .play-button, .btn-play, [data-action="play"]';
  const GAME = '#game-canvas, canvas.game-canvas, .game-ui, .game-controls, .game-chat, .chat-box, .chat-log-button, .game canvas';
  const NAME = '.chat-line-name, .chat-message-name, [data-chat-sender]';
  const BUBBLE = ['.chat-message', '.chat-bubble', '.chat-balloon', '.chat-notification',
    '.chat-log-notification', '.whisper-notification', '.party-notification', '[data-chat-message]',
    '.notification[data-channel]', '.toast[data-channel]', '[role="alert"][data-channel]'].join(',');
  const FLOAT = [LINE,BUBBLE,'.chat-line-party','.chat-line-whisper','.chat-line-say'].join(',');
  const CHAT = [LOG,TABS,FLOAT].join(',');
  const INTEREST = [CHAT,DIALOG,PLAY,GAME].join(',');
  const META = '.chat-line-announcement, .chat-line-system, .chat-line-server, .chat-line-error, .chat-line-command, [data-type="system"], [data-type="announcement"]';
  const OUT = '.chat-line-own, .chat-line-me, .chat-line-self, .chat-line-outgoing, .chat-line-whisper-to, [data-self="true"], [data-outgoing="true"]';
  const ALERT_TEXT = /\b(?:disconnected|disconnect(?:ion)? from (?:the )?server|reconnecting|connection (?:was |has been )?(?:lost|closed|interrupted|timed out|failed)|lost (?:the |your )?connection|no (?:internet |server )?connection|(?:could(?:n.t| not)|cannot|failed to|unable to) (?:re)?connect|server (?:is |has )?(?:offline|closed|restarting|shut down|shutdown)|session (?:has )?(?:ended|expired)|(?:you(?:.ve| have| were| are)? (?:been )?)?(?:kicked|logged out) (?:from|due to|for|because|of)|(?:afk|idle|inactive|away) for too long|(?:due to|for) inactivity|inactivity timeout)\b|断开连接|连接(?:已)?(?:中断|断开|丢失|超时|失败)|正在重连|重新连接中|掉线|被踢出|被移出游戏|长时间(?:未操作|不活动)|離線過久|斷開連線|連線中斷|отключены от сервера|соединение (?:потеряно|разорвано)/i;
  const nativeHidden = Object.getOwnPropertyDescriptor(Document.prototype,"hidden")?.get;
  const BACKGROUND = () => (nativeHidden ? nativeHidden.call(document) : document.hidden) || !document.hasFocus();
  const text = el => P.clean(el?.textContent);
  function shown(el) {
    if (!el || !el.isConnected) return false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.hidden || n.getAttribute('aria-hidden') === 'true') return false;
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
    }
    return true;
  }
  function kindOf(raw) {
    const label = P.clean(raw);
    if (/whisper|personal|private|悄悄话|私[聊信語语]|密语|密語|個人|个人|личн|ш[её]пот/.test(label)) return 'personal';
    if (/party|team.chat|队伍|隊伍|组队|組隊|团队|派[对對]|групп/.test(label)) return 'party';
    if (/local|nearby|public|附近|本[地區区]|公共|公聊|местн|локаль/.test(label)) return 'local';
    return '';
  }
  function tabKind(tab, index) {
    const tag = [tab.className, tab.getAttribute('data-channel'), tab.getAttribute('data-type')].join(' ');
    if (/whisper/i.test(tag)) return 'personal';
    return kindOf(tag) || kindOf(tab.getAttribute('aria-label') || tab.getAttribute('title') || text(tab)) ||
      (index >= 3 ? 'personal' : '');
  }
  function readTabs() {
    const tabs = [...document.querySelectorAll(TABS)];
    const active = tabs.findIndex(t => t.matches('.active, .selected, [aria-selected="true"]'));
    const kind = active < 0 ? '' : tabKind(tabs[active], active);
    // Never persist tab labels, which can include another player's name.
    return { tabs, kind, active, token: active + '/' + kind };
  }
  function unreadCount(tab) {
    const marker = tab.querySelector('.badge, [data-unread], .unread, .unread-count, .chat-log-tab-count, .chat-log-tab-unread, .chat-log-tab-notification, .notification-dot, [class*="unread-"], [class*="-unread"]');
    const flag = /(?:^|[\s_-])(?:unread|new-messages?|has-new|has-notification|highlight-new|unseen|blinking)(?:$|[\s_-])/i.test(tab.className);
    const direct = tab.getAttribute('data-unread') || tab.getAttribute('data-unread-count');
    const label = tab.getAttribute('aria-label') || '';
    const described = /unread|new message|未[读讀]/i.test(label);
    const badge = marker && shown(marker);
    if (!flag && !direct && !badge && !described) return 0;
    const value = direct || (badge && (marker.getAttribute('data-unread') || text(marker))) || (described ? label : '');
    if (/^(?:false|no|0)$/.test(value)) return 0;
    const count = String(value).match(/\d+/);
    return count ? Number(count[0]) : 1;
  }
  function channelTag(line) {
    return kindOf([line.className, line.getAttribute('data-type'), line.getAttribute('data-channel')].join(' '));
  }
  function rowKind(line, active, wrapper) {
    const tagged = channelTag(line);
    if (tagged) return tagged;
    if (line.querySelector('.chat-line-whisper, .chat-line-whisper-thinking, [data-channel="whisper"]')) return 'personal';
    if (line.querySelector('.chat-line-party, .chat-line-party-thinking, [data-channel="party"]')) return 'party';
    if (wrapper) return wrapper;
    // The game can mix all three types in the same tab. Untagged speech is public.
    if (line.matches('.chat-line-say, .chat-line-thinking') || line.querySelector('.chat-line-name')) return 'local';
    return active || 'local';
  }
  function isMine(line, kind) {
    if (line.matches(OUT) || line.querySelector('.chat-line-name.me, .chat-line-name.self, .chat-line-name-own, .chat-line-name[data-self="true"]')) return true;
    if (kind === 'personal') {
      // Ignore prefixes like "To [name]" and "Thinks to [name]". Never interpret a
      // phrase after the sender's name as an outgoing-message prefix.
      const name = line.querySelector(NAME);
      let lead;
      if (name) {
        const range = document.createRange();
        range.setStart(line,0);
        range.setEndBefore(name);
        const before = range.cloneContents();
        before.querySelectorAll('.chat-line-timestamp, time').forEach(e => e.remove());
        lead = text(before);
      } else {
        lead = text(line).replace(/^\[?\d\d?:\d\d(?::\d\d)?\]?\s*/, '');
      }
      if (/^(?:(?:thinks? |whispers? )?to\b|you (?:whisper|think)\b|发给|發給|你对|你對|你向|悄悄話給|密语给|致\s*[\[【])/i.test(lead)) return true;
    }
    const own = P.clean(config.selfName).replace(/^\[|\]$/g,'').trim();
    const sender = text(line.querySelector(NAME)).replace(/^\[|\]$/g,'').trim();
    return !!own && sender === own;
  }
  function localMatch(line) {
    const filters = P.keywords(config.keywords);
    if (!filters.length) return true;
    if (!line) return false;
    const value = text(line);
    return filters.some(k => value.includes(k));
  }
  // Keep only per-page numeric fingerprints. Neither text nor these hashes
  // are passed to the worker, diagnostics or browser storage.
  const salt = (Math.random()*4294967296) >>> 0;
  const identities = new WeakMap();
  let serial = 0;
  function identity(node) {
    if (!identities.has(node)) identities.set(node, ++serial);
    return identities.get(node);
  }
  function fingerprint(value) {
    if (!value) return 0;
    let h = salt ^ 2166136261;
    for (let i=0;i<value.length;i++) h = Math.imul(h ^ value.charCodeAt(i),16777619);
    return h >>> 0;
  }
  function entry(line, active, wrapper) {
    const raw = (line.textContent || '').replace(/\s+/g,' ').trim();
    const media = [...line.querySelectorAll('img, .emoji, [data-emoji]')];
    if (!raw && !media.length) return null;
    const clock = line.querySelector('.chat-line-timestamp, time, [data-timestamp]');
    const time = line.getAttribute('data-timestamp') || clock?.getAttribute('datetime') ||
      clock?.getAttribute('data-timestamp') || clock?.getAttribute('title') || text(clock);
    const sender = fingerprint(text(line.querySelector(NAME)));
    const mid = fingerprint(line.getAttribute('data-message-id') || line.getAttribute('data-chat-id'));
    const stamp = fingerprint(time);
    const parts = line.querySelectorAll('.chat-line-message, .chat-line-text, [data-message-part]').length;
    const body = fingerprint(raw+'\x1f'+media.map(el => el.getAttribute('alt') || el.getAttribute('data-emoji') ||
        el.getAttribute('title') || el.getAttribute('src') || el.className).join('\x1f'));
    const system = line.matches(META) || (line.matches('.chat-line-meta-line') && !sender);
    const kind = system ? 'system' : rowKind(line,active,wrapper);
    const match = (time || '').match(/(?:^|\D)(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const seconds = match ? +match[1]*3600 + +match[2]*60 + +(match[3] || 0) : null;
    return {node:identity(line), key:[mid,stamp,body,kind].join('/'), body, kind, seconds, sender, mid, stamp, parts};
  }
  function orderOf(root, records) {
    if (getComputedStyle(root).flexDirection === 'column-reverse') return -1;
    let sign=0, last=null;
    for (const {seconds} of records) {
      if (seconds === null) continue;
      if (last !== null && last !== seconds) {
        const delta = seconds-last;
        const step = Math.sign(delta)*(Math.abs(delta)>43200 ? -1 : 1);
        if (sign && sign !== step) return 0;
        sign = step;
      }
      last=seconds;
    }
    return sign;
  }
  function chooseLog(roots) {
    // Prefer the actual scroll contents to a parent that also holds tab
    // badges, individual notifications or a hidden copy of the transcript.
    const sorted = roots.slice().sort((a,b) => {
      const rank = x => x.matches('.chat-log-scroll-inner') ? 0 : x.matches('.chat-log-scroll') ? 1 : 2;
      return rank(a)-rank(b);
    });
    const visible = sorted.filter(shown);
    return visible.find(node => node.querySelector(LINE)) || visible[0] ||
      sorted.find(node => node.querySelector(LINE)) || sorted[0] || null;
  }
  let config = P.defaults;
  let list = null, tabToken = null, previous = [], priorBadges = new Map(), floats = new Map();
  let lastSignature = '', gone = false, armed = false, down = '', lostAt = 0, details = {}, observed = null;
  let recoveryCheck = 0, interval = 0, missingSince = 0, mountedAt = 0, cachedReconnect = false;
  let mode = 'startup', mutations = 0, changes = 0, received = 0, filtered = 0, standalone = 0;
  let observedStyle = new Set(), bubbleNodes = [];
  const lastCue = new Map();
  const observer = new MutationObserver(onMutation);
  const styleObserver = new MutationObserver(records => {
    // Transient notifications may reuse the same element and only toggle
    // display or visibility. Ignore position updates during animations.
    let checkRows=false, checkStatus=false;
    for (const m of records) {
      if (m.target.matches(BUBBLE)) {
        const hiddenStyle = /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i;
        if (hiddenStyle.test(m.oldValue || '') !== hiddenStyle.test(m.target.getAttribute('style') || '')) checkRows=true;
      } else checkStatus=true;
    }
    if (checkRows || checkStatus) scan(checkRows,false,checkStatus);
  });
  function stop() {
    gone = true;
    observer.disconnect();
    styleObserver.disconnect();
    clearInterval(interval);
    clearTimeout(recoveryCheck);
  }
  function tell(data) {
    if (gone) return;
    try {
      if (!chrome.runtime.id) return stop();
      chrome.runtime.sendMessage({to:'worker', ...data}).catch(() => {
        try { if (!chrome.runtime.id) stop(); } catch { stop(); }
      });
    } catch { stop(); }
  }
  function signal(kind, source, why = '') {
    const bg = BACKGROUND();
    // Worker owns filtering and cooldown, including diagnostic records.
    tell({op:'alert', kind, bg, source, why});
  }
  function report(force = false) {
    details.bg = BACKGROUND();
    // Cosmetic class changes can arrive many times a second. Report their
    // count on a heartbeat or the next meaningful change only.
    const key = JSON.stringify({...details,mutations:undefined});
    if (key === lastSignature && !force) return;
    lastSignature = key;
    tell({op:'state', state:details});
  }
  function isConnectionNotice(value, strict = false) {
    const label = value.replace(/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*/, '').slice(0,500);
    // A notice that somebody ELSE left a party is not our own disconnect.
    if (strict && !/^(?:(?:you\b|your\b|server\b|error\b|network\b|session\b|game\b|connection\b|disconnect|reconnect|lost\b|failed\b|unable\b|cannot\b|could|no connection|kicked\b|afk\b|inactive\b|idle\b|logged out)|[你您已因未連连网服与與断斷正长長])/.test(label)) return false;
    if (/^(?:your friend |(?:a |the )?(?:player|party member) |friend |好友|队友|隊友)/.test(label)) return false;
    return ALERT_TEXT.test(label) || /^(?:(?:kicked|reconnect|disconnected)\b|已断开|已斷線)|\byou(?:'ve| have| were| are)? (?:been )?kicked\b/i.test(label);
  }
  function reconnectNotice() {
    const re = /^(?:reconnect(?:ing)?(?:\b|…)|attempting to reconnect|trying to reconnect|正在重连|重新连接中|正在重新连接|重连中|重新連線中)/i;
    return [...document.querySelectorAll(DIALOG + ", button, [class*=reconnect], [class*=connection]")].some(el => !el.closest(LOG + "," + FLOAT) && shown(el) && re.test(text(el)) && text(el).length < 180) || [...document.querySelectorAll("body div, body span")].some(el => !el.children.length && !el.closest(LOG + "," + FLOAT) && re.test(text(el)) && text(el).length < 180 && shown(el));
  }
  function dialogDown() {
    for (const el of document.querySelectorAll(DIALOG)) {
      if (el.closest(LOG + ',' + FLOAT) || el.querySelector(FLOAT) || !shown(el)) continue;
      if (isConnectionNotice(text(el),el.matches('.notification, .toast, .toast-message'))) return true;
    }
    return false;
  }
  function atMenu() {
    return [...document.querySelectorAll(PLAY)].some(b => shown(b) &&
      (/^(?:play\b|join game\b|开始游戏|进入游戏|開始遊戲|進入遊戲|游玩|играть)/i.test(text(b)) ||
       b.matches('.play-button, .btn-play, [data-action="play"]')));
  }
  function trackStyle(elements) {
    const refs = new Set(elements.filter(Boolean));
    if (refs.size === observedStyle.size && [...refs].every(n => observedStyle.has(n))) return;
    styleObserver.disconnect();
    observedStyle = refs;
    for (const n of refs) styleObserver.observe(n,{attributes:true, attributeOldValue:true, attributeFilter:['style']});
  }
  function scan(maybeRows = true, force = false, checkNotices = false) {
    try { scanImpl(maybeRows,force,checkNotices); } catch(e) { tell({op:"watchDiagnostic",stage:"scan error",detail:String(e.name)}); }
  }
  function scanImpl(maybeRows = true, force = false, checkNotices = false) {
    if (gone) return;
    const now = Date.now();
    const roots = [...document.querySelectorAll(LOG)];
    const root = chooseLog(roots);
    const holder = root?.closest('.chat-log, chat-log, [data-chat-log]') || root;
    const open = shown(holder) && shown(root);
    const view = readTabs();
    const start = tabToken === null;
    const switched = !start && tabToken !== view.token;
    const moved = root !== list;
    const pending = new Map(), found = new Set(), muted = new Map();
    let systemLost = false, count = details.rows || 0;
    const candidate = (line, rec, source) => {
      if (rec.kind === 'system') {
        if (!line.querySelector(NAME) && line.matches('.chat-line-meta-line, .chat-line-system, .chat-line-error, [data-type="system"]') &&
            isConnectionNotice(text(line),true)) systemLost = true;
        return;
      }
      const kind = rec.kind;
      found.add(kind);
      const reason = isMine(line,kind) ? 'self' : kind === 'local' && !localMatch(line) ? 'keyword' : '';
      if (reason) {
        muted.set(kind,reason);
        filtered++;
        return;
      }
      if (!pending.has(kind)) pending.set(kind,source);
    };
    if (start || switched || (moved && !previous.length)) mountedAt=now;
    if (switched) {
      previous = [];
      lastCue.clear();
      missingSince=0;
    }
    list = root;
    if (maybeRows || moved || switched || start) {
      const rows = root ? [...root.querySelectorAll(LINE)] : [];
      count = rows.length;
      const live = [], nodes = [];
      for (const line of rows) {
        const rec = entry(line,view.kind);
        if (!rec) continue; // a placeholder only becomes a message when filled
        nodes.push(line);
        live.push(rec);
      }
      if (missingSince && now-missingSince > 2500) previous=[];
      if (!live.length) {
        if (!missingSince) missingSince=now;
        if (start || switched || moved) mode='empty';
      } else {
        const orientation = orderOf(root,live);
        let diff;
        if (start || switched) {
          diff = {mode:switched ? 'tab' : 'baseline',indexes:[]};
        } else if (!previous.length) {
          // A single row arriving in an already mounted empty chat is live.
          // A bulk load on join is silent even after a slow initial load.
          const first = !moved && (live.length===1 || (live.length<=5 && now-mountedAt>1000));
          diff = {mode:first ? 'append' : 'baseline',indexes:first ? live.map((_,i)=>i) : []};
        } else {
          diff = globalThis.PonyBellRows.compare(previous,live,orientation);
        }
        if (diff.mode !== 'stable') {
          mode=diff.mode;
          changes++;
        }
        for (const i of diff.indexes) candidate(nodes[i],live[i],'line');
        previous=live;
        missingSince=0;
      }
      // A whisper can be rendered as a floating chat line even while the
      // selected transcript does not change. Never parse arbitrary toast text.
      const nextFloats=new Map();
      bubbleNodes=[];
      for (const el of document.querySelectorAll(FLOAT)) {
        if (root?.contains(el) || el.closest(TABS) || el.parentElement?.closest(FLOAT)) continue;
        if (el.matches(BUBBLE)) bubbleNodes.push(el);
        else if (el.closest(LOG)) continue;
        if (!shown(el)) continue;
        const inner=el.matches(LINE) ? el : el.querySelector(LINE) || el;
        const wrapper=channelTag(el);
        const rec=entry(inner,'local',wrapper);
        if (!rec) continue;
        nextFloats.set(rec.node,rec.key);
        if (start || switched || floats.get(rec.node)===rec.key) continue;
        if (rec.kind==='system') continue;
        if (!el.matches(LINE) && !el.querySelector(LINE) && !el.querySelector(NAME) &&
            !wrapper && !el.matches('[data-chat-message], .chat-bubble, .chat-message, .chat-balloon, .chat-line-say')) continue;
        standalone++;
        candidate(el,rec,'popup');
      }
      floats=nextFloats;
    }
    for (const [kind,detail] of muted) {
      if (!pending.has(kind)) tell({op:'watchDiagnostic',stage:'row filtered',kind,detail,bg:BACKGROUND()});
    }
    const nextBadges = new Map();
    for (const [i,tab] of view.tabs.entries()) {
      const kind = tabKind(tab,i);
      if (!kind) continue;
      const n = unreadCount(tab);
      const token = kind + '/' + i;
      const old = priorBadges.get(token) || 0;
      nextBadges.set(token,n);
      if (start || switched || !n || n<=old || found.has(kind)) continue;
      if (i === view.active && !BACKGROUND()) continue;
      if (kind === 'local' && (!localMatch(null) || found.size)) continue;
      if (kind === 'party' && found.has('personal')) continue;
      if (!pending.has(kind)) pending.set(kind,'badge');
    }
    priorBadges = nextBadges;
    tabToken = view.token;
    const game = open || [...document.querySelectorAll(GAME)].some(shown);
    const menu = !open && armed && atMenu();
    if (start || force || checkNotices || cachedReconnect) cachedReconnect = reconnectNotice();
    const reason = !navigator.onLine ? 'network' : cachedReconnect ? 'reconnecting' : (systemLost || dialogDown()) ? 'dialog' : menu ? 'menu' : '';
    if (!reason && game) armed = true;
    if (reason && armed) {
      if (!down) {
        lostAt = now;
        if (reason !== 'reconnecting') signal('disconnect','status',reason);
      }
      if (reason === 'reconnecting' && down !== reason) signal('reconnecting','status',reason);
      down = reason;
    } else if (!reason && down && (game || down === 'network')) {
      if (now - lostAt >= 1400) { down = ''; if (game && navigator.onLine) signal('recovered','status','recovered'); }
      else if (!recoveryCheck) {
        recoveryCheck = setTimeout(() => { recoveryCheck = 0; scan(false); }, 1450 - (now - lostAt));
      }
    }
    for (const kind of ['local','party','personal']) {
      const source = pending.get(kind);
      if (!source) continue;
      if (down || reason) {
        filtered++;
        tell({op:'watchDiagnostic',stage:'row filtered',kind,detail:'connection',bg:BACKGROUND()});
        continue;
      }
      // Badges, floating lines and log entries can land in separate DOM
      // updates. Merge only different signals, never two ordinary chat lines.
      const other = lastCue.get(kind);
      if (other && other.source!==source && now-other.time<650) {
        if (source==='line') lastCue.set(kind,{source,time:other.time});
        continue;
      }
      observed = {kind, source, time:now};
      lastCue.set(kind,observed);
      received++;
      signal(kind,source);
    }
    details = {ready:!!open, active:view.kind, game:!!game, down, bg:BACKGROUND(), rows:count,
      roots:roots.length, tabs:view.tabs.length, mode, changes, received, filtered, standalone, mutations};
    report(force);
    trackStyle([holder,list,...bubbleNodes,...document.querySelectorAll('.modal, .alert, .disconnect, [role="dialog"], .game-error, .play-button, button.btn-success')]);
  }
  function onMutation(records) {
    if (gone) return;
    let relevant=false, rows=false, notice=false;
    for (const m of records) {
      const target = m.target.nodeType===1 ? m.target : m.target.parentElement;
      if (!target) continue;
      // Edits to an existing text node are important when the game reuses
      // all 100 elements. Checking a WeakSet of seen nodes would miss them.
      if (list?.contains(target) || target.closest(CHAT)) {
        relevant=rows=true;
        continue;
      }
      if (target.closest(DIALOG + ',' + PLAY) || target.matches(GAME)) {
        relevant=notice=true;
      }
      if (m.type==='attributes' && ((list && target.contains(list)) ||
          /chat-log|chat-line|reconnect|disconnect|modal|alert/.test(m.oldValue || ''))) {
        relevant=rows=true;
        notice=true;
      }
      if (m.type==='childList') {
        for (const node of [...m.addedNodes,...m.removedNodes]) {
          if (node.nodeType===1 && (node.matches(INTEREST) || node.querySelector(INTEREST))) {
            relevant=rows=true;
            if (node.matches(DIALOG) || node.querySelector(DIALOG)) notice=true;
          }
        }
      }
      if (!notice && m.type!=='attributes' && target.childElementCount===0 &&
          /reconnect|重连|重新连接|重新連線/i.test(target.textContent?.slice(0,160) || '')) {
        relevant=notice=true;
      }
    }
    if (rows) mutations++;
    if (relevant) scan(rows,false,notice);
  }
  function focusChanged() { if (!gone) report(); }
  const rescan = () => scan(true,true);
  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (msg?.to !== 'watch' || msg.op !== 'probe' || gone) return;
    scan(true);
    respond({...details, observed});
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.config) { config = P.settings(changes.config.newValue); applyActivity(); }
  });
  function applyActivity() { document.dispatchEvent(new CustomEvent('ponybell-activity',{detail:config.keepActive})); }
  chrome.storage.local.get('config').then(({config:value}) => {
    config = P.settings(value);
    applyActivity();
    tell({op:"watchDiagnostic",stage:"watch started"});
    scan();
    interval = setInterval(() => { if (!gone) scan(true,true); }, 5000);
    observer.observe(document.documentElement,{
      subtree:true, childList:true, characterData:true, attributes:true, attributeOldValue:true,
      attributeFilter:['class','hidden','aria-hidden','aria-selected','aria-label','data-unread','data-unread-count','data-type','data-channel','data-message-id','data-chat-id','data-timestamp','alt','datetime']
    });
    for (const type of ['focus','blur']) window.addEventListener(type,focusChanged);
    for (const type of ['pageshow','offline','online']) window.addEventListener(type,rescan);
    document.addEventListener('visibilitychange',rescan);
    document.addEventListener('resume',rescan);
  }).catch(e => { tell({op:"watchDiagnostic",stage:"startup error",detail:String(e.name)}); stop(); });
})();

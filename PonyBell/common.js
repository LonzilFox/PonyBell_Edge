// Loaded in the isolated content world, extension popup and service worker.
'use strict';
globalThis.PonyBell = (() => {
  const channels = ['personal', 'party', 'local', 'disconnect', 'reconnecting', 'recovered'];
  const labels = { personal: '私聊', party: '队伍', local: '附近', disconnect: '掉线', reconnecting:'正在重连', recovered:'恢复连接' };
  const defaults = Object.freeze({
    enabled: true, backgroundOnly: true, volume: 72,
    personal: true, party: true, local: true, disconnect: true, reconnecting:true, recovered:true, keepActive:true, reconnectingGap:0, recoveredGap:0,
    personalGap: 1, partyGap: 1, localGap: 1, disconnectGap: 20, keywords: '', selfName: ''
  });
  function settings(data = {}) {
    const s = { ...defaults };
    for (const key of Object.keys(defaults)) {
      if (typeof data[key] === typeof defaults[key]) s[key] = data[key];
    }
    s.volume = Number.isFinite(s.volume) ? Math.min(100, Math.max(0, Math.round(s.volume))) : defaults.volume;
    for (const key of ['personalGap','partyGap','localGap','disconnectGap','reconnectingGap','recoveredGap']) {
      if (!Number.isFinite(s[key]) || s[key] < 0 || s[key] > 86400) s[key] = defaults[key];
    }
    s.keywords = s.keywords.slice(0, 180);
    s.selfName = s.selfName.slice(0, 100);
    return s;
  }
  const clean = value => String(value || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const keywords = text => clean(text).split(/[,，、\n]+/).map(x => x.trim()).filter(Boolean);
  const gap = (kind, s) => s[kind + 'Gap'] * 1000;
  const enabledFor = (kind, bg, s) => channels.includes(kind) && s.enabled && s.volume > 0 && s[kind] && (!s.backgroundOnly || bg);
  const prefix = 'game:';
  function newest(snapshot) {
    return Object.entries(snapshot)
      .filter(([key, val]) => key.startsWith(prefix) && val && Number.isInteger(val.id))
      .map(([, val]) => val)
      .sort((a, b) => Number(b.ready || b.down) - Number(a.ready || a.down) || b.time - a.time)[0];
  }
  return Object.freeze({channels, labels, defaults, settings, clean, keywords, gap, enabledFor, prefix, newest});
})();

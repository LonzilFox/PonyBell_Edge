// Sequence comparison for a bounded chat log. Only opaque, page-local row
// signatures reach this function. Indexes always refer to the current snapshot.
'use strict';
globalThis.PonyBellRows = (() => {
  function overlap(left, right) {
    // Longest suffix of left that is a prefix of right. The prefix table
    // keeps repeated messages linear, even in a crowded room.
    if (!right.length) return 0;
    const prefix = new Array(right.length).fill(0);
    for (let i = 1, n = 0; i < right.length; i++) {
      while (n && right[n].key !== right[i].key) n = prefix[n - 1];
      if (right[n].key === right[i].key) n++;
      prefix[i] = n;
    }
    let n = 0;
    for (const row of left) {
      while (n && (n === right.length || row.key !== right[n].key)) n = prefix[n - 1];
      if (row.key === right[n].key) n++;
    }
    return n;
  }
  const indexes = (start, end) => Array.from({length:end-start}, (_, i) => start+i);
  const quiet = mode => ({mode, indexes:[]});
  function compare(before, after, order = 0) {
    // order is 1 for oldest first, -1 for newest first, 0 when unknown.
    if (!before.length) return quiet('baseline');
    if (!after.length) return quiet('empty');
    const head = order < 0;
    const prev = head ? before.slice().reverse() : before;
    const next = head ? after.slice().reverse() : after;
    const m = prev.length, n = next.length;
    const last = prev[m-1], end = next[n-1];
    const result = (mode, ids) => ({mode, indexes:head ? ids.map(i => n-i-1) : ids});
    const suffix = (mode, start) => result(mode, indexes(start,n));

    // An actual insertion can repeat the exact same text and timestamp.
    // The old final node is useful evidence, but its absence proves nothing.
    const at = next.findIndex(r => r.node === last.node && r.key === last.key);
    if (at >= 0 && at < n-1 && (at === 0 || m === 1 || next[at-1].key === prev[m-2].key)) {
      const prior = new Map(prev.map(r => [r.node,r.key]));
      const added = indexes(at+1,n).filter(i => prior.get(next[i].node) !== next[i].key);
      if (added.length) return result('append',added);
      return quiet('move');
    }
    const shared = overlap(prev,next);
    if (shared === n) return quiet(m === n ? 'stable' : 'trim');
    const reverse = overlap(next,prev);
    if (reverse === m && n > m) return quiet('history');
    if (!order && n === m && reverse > shared && reverse >= Math.min(2,m-1) && reverse) {
      // Some lists put the latest row first, with no flex-direction hint.
      return result('head',indexes(0,n-reverse));
    }
    if (shared && shared >= reverse && (shared >= 2 || Math.min(n,m) <= 2)) {
      return suffix(shared === m ? 'append' : 'shift',shared);
    }
    if (reverse && n !== m) return quiet('history');
    if (n === m) {
      // A fixed slot or a grouped last row can change without any insertion.
      const changed = [];
      for (let i=0;i<n;i++) if (prev[i].key !== next[i].key) changed.push(i);
      if (!changed.length) return quiet('stable');
      const fresh = changed.filter(i => {
        const a = prev[i], b = next[i];
        if (a.mid && b.mid && a.mid === b.mid) return false;
        if (b.mid && b.mid !== a.mid) return true;
        if (b.stamp && a.stamp !== b.stamp && a.body !== b.body) return true;
        if (b.parts > a.parts && b.parts > 1) return true;
        if (i !== n-1 && (i !== 0 || order)) return false;
        if (b.body === a.body) return false;
        // In a full window a recycled edge slot can be the only change.
        return n >= 100 || a.node !== b.node || a.sender !== b.sender || a.kind !== b.kind;
      });
      if (changed.length <= Math.max(1,Math.floor(n/4)) && fresh.length) return result('slot',fresh);
      if (changed.length === 1) return quiet('edit');
    }
    // An unrelated history load has no reliable boundary. Use it as the new
    // baseline, so changing a filter or opening a tab never replays the log.
    return quiet('history');
  }
  return Object.freeze({compare});
})();

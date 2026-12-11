/* Shared checklist storage. GitHub Pages -> Apps Script bridge -> 체크 sheet. */
(() => {
  'use strict';
  const endpoint = 'https://script.google.com/macros/s/AKfycbybqH98vMkTbhk694ijMihIWJcu2su5bFEtD0yc_rx5P2nNxTAen_HOQwHf56NepEjCpQ/exec';
  const date = document.getElementById('check-date');
  const tasks = [...document.querySelectorAll('#panel-check input[data-task]')];
  const progress = document.getElementById('check-progress');
  const count = document.getElementById('check-count');
  const status = document.getElementById('check-storage');
  const day = document.getElementById('check-day');
  const floor = document.getElementById('check-floor-detail');
  const reset = document.getElementById('check-reset');
  const retry = document.getElementById('check-retry');
  const storageKey = 'ione-check-pending-v2';
  const snapshots = new Map(), loaded = new Set(), pendingCalls = new Map();
  let queue = [], bridge, bridgeOrigin, frame, sending = false, loading = false;
  let error = '', loadVersion = 0, readOnly = true, storageAvailable = true;
  let today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul'}).format(new Date());
  date.value = today;
  date.max = today;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) queue = saved.filter(p => p && /^20\d{2}-\d{2}-\d{2}$/.test(p.date) &&
      typeof p.requestId === 'string' && Array.isArray(p.changes) && p.changes.length &&
      p.changes.every(c => tasks.some(t => t.dataset.task === c.task) && typeof c.checked === 'boolean'));
  } catch (_) { storageAvailable = false; }
  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(queue)); }
    catch (_) { storageAvailable = false; }
  }
  function render() {
    const weekday = new Date(date.value+'T12:00:00Z').getUTCDay();
    const scheduled = tasks.find(t => t.dataset.task === 'room-back-balls');
    const due = scheduled.dataset.weekdays.split(',').map(Number).includes(weekday);
    const state = {...snapshots.get(date.value)};
    queue.filter(p => p.date === date.value).forEach(p => p.changes.forEach(c => { state[c.task] = c.checked; }));
    readOnly = date.value !== today;
    tasks.forEach(t => {
      t.checked = state[t.dataset.task] === true;
      t.disabled = readOnly || !loaded.has(date.value) || (t === scheduled && !due);
    });
    reset.disabled = readOnly || !loaded.has(date.value) || !tasks.some(t => t.checked && !t.disabled);
    document.getElementById('check-back-balls-detail').textContent = due ? '화요일 · 금요일 — 오늘 실시' : '화요일 · 금요일 — 선택한 날짜는 해당 없음';
    document.querySelectorAll('#check-back-balls [data-cycle-weekday]').forEach(el => el.setAttribute('aria-current', String(Number(el.dataset.cycleWeekday) === weekday)));
    const daily = tasks.filter(t => !t.dataset.weekdays || t.dataset.weekdays.split(',').map(Number).includes(weekday));
    const done = daily.filter(t => t.checked).length;
    progress.max = daily.length; progress.value = done;
    count.textContent = done+' / '+daily.length+' · '+Math.round(done/daily.length*100)+'%';
    document.querySelectorAll('[data-group-count]').forEach(el => {
      const group = daily.filter(t => t.dataset.group === el.dataset.groupCount);
      el.textContent = group.filter(t => t.checked).length+' / '+group.length;
    });
    const odd = Number(date.value.slice(-2))%2 === 1, mode = odd ? '청소기만' : '대걸레만';
    document.querySelectorAll('#check-floor-days [data-cycle-parity]').forEach(el => el.setAttribute('aria-current', String(el.dataset.cycleParity === (odd ? 'odd' : 'even'))));
    day.textContent = '격일 청소 예시 기준 · '+(odd ? '홀수 날' : '짝수 날')+' → '+mode+' (전체 룸 홀 바닥)';
    floor.textContent = '격일 청소 예시 기준: '+mode+' · 음료 자국은 수시로';
    retry.hidden = !error;
    if (error) status.textContent = error + (queue.length ? ' · 저장 대기 '+queue.length+'건. 다시 연결을 눌러 주세요.' : ' · 다시 연결을 눌러 주세요.');
    else if (!bridge) status.textContent = '공유 저장소에 연결 중입니다…';
    else if (queue.length) status.textContent = '체크 탭에 저장 중… '+queue.length+'건'+(!storageAvailable ? ' · 이 창을 닫지 마세요.' : '');
    else if (!loaded.has(date.value) || loading) status.textContent = '선택한 날짜의 기록을 불러오는 중입니다…';
    else status.textContent = (readOnly ? '지난 기록 · 조회 전용. 수정·삭제는 관리자에게 요청하세요.' : '체크 탭에 자동 저장됩니다. 다른 기기에서도 확인할 수 있습니다.') + (!storageAvailable ? ' · 브라우저 임시 저장 사용 불가.' : '');
  }
  function rpc(action, payload) {
    return new Promise((resolve, reject) => {
      if (!bridge) return reject(new Error('저장 서버에 연결되지 않았습니다.'));
      const id = crypto.randomUUID();
      const timer = setTimeout(() => {
        pendingCalls.delete(id); reject(new Error('저장 서버 응답이 지연되고 있습니다.'));
      }, 45000);
      pendingCalls.set(id, {resolve, reject, timer});
      bridge.postMessage({service:'ione-check-v1',channel,id,action,...payload},bridgeOrigin);
    });
  }
  function accept(result) {
    if (!result || typeof result.date !== 'string' || !result.state || typeof result.today !== 'string') throw new Error('서버 응답을 확인하지 못했습니다.');
    snapshots.set(result.date, result.state); loaded.add(result.date);
    today = result.today; date.max = today;
  }
  async function load() {
    if (!bridge || sending || queue.length) return;
    const version = ++loadVersion, selected = date.value;
    loading = true; render();
    try {
      const result = await rpc('load', {date:selected});
      if (version !== loadVersion) return;
      accept(result); error = '';
    } catch (e) { if (version === loadVersion) error = e.message; }
    finally { if (version === loadVersion) { loading = false; render(); } }
  }
  async function flush() {
    if (!bridge || sending || !queue.length) return;
    sending = true; ++loadVersion; loading = false; render();
    try {
      while (queue.length) {
        const next = queue[0];
        const result = await rpc('save', {payload:next});
        accept(result); queue.shift(); persist(); error = ''; render();
      }
    } catch (e) { error = e.message; }
    finally { sending = false; render(); }
    if (!queue.length) await load();
  }
  function enqueue(changes) {
    if (readOnly || !loaded.has(date.value) || !changes.length) return;
    queue.push({date:date.value, requestId:crypto.randomUUID(), changes});
    persist(); error = ''; render(); flush();
  }
  const channel = [...crypto.getRandomValues(new Uint8Array(16))].map(v => v.toString(16).padStart(2,'0')).join('');
  window.addEventListener('message', event => {
    const m = event.data;
    if (!m || m.service !== 'ione-check-v1' || m.channel !== channel ||
        !/^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/.test(event.origin)) return;
    if (m.ready && !bridge) {
      bridge = event.source; bridgeOrigin = event.origin;
      clearTimeout(connectionTimer); error = ''; render();
      if (queue.length) flush(); else load();
      return;
    }
    if (event.source !== bridge || event.origin !== bridgeOrigin) return;
    const call = pendingCalls.get(m.id);
    if (!call) return;
    clearTimeout(call.timer); pendingCalls.delete(m.id);
    if (m.error) call.reject(new Error(m.error)); else call.resolve(m.result);
  });
  let connectionTimer;
  function connect() {
    if (sending) return;
    clearTimeout(connectionTimer);
    if (frame) frame.remove();
    bridge = null; error = '';
    frame = document.createElement('iframe'); frame.hidden = true;
    frame.title = '체크리스트 저장 연결'; frame.referrerPolicy = 'no-referrer';
    frame.src = endpoint+'?channel='+channel;
    connectionTimer = setTimeout(() => { error = '공유 저장소 연결에 실패했습니다.'; render(); },45000);
    document.body.append(frame); render();
  }
  tasks.forEach(t => t.addEventListener('change', () => enqueue([{task:t.dataset.task, checked:t.checked}])));
  date.addEventListener('change', () => {
    if (!date.value) date.value = today;
    ++loadVersion; loading = false; render(); load();
  });
  reset.addEventListener('click', () => {
    if (readOnly || !confirm(date.value+' 체크를 모두 해제할까요? 기존 누적 기록은 지워지지 않습니다.')) return;
    enqueue(tasks.filter(t => t.checked && !t.disabled).map(t => ({task:t.dataset.task,checked:false})));
  });
  retry.addEventListener('click', () => {
    const stale = queue.filter(p => p.date !== today);
    if (stale.length) {
      if (!confirm('업무일이 지난 미전송 기록 '+stale.length+'건은 자동 저장할 수 없습니다. 미전송 요청을 취소하고 다시 연결할까요? 시트의 기존 기록은 유지됩니다.')) return;
      queue = queue.filter(p => p.date === today); persist();
    }
    if (!bridge) connect(); else if (queue.length) flush(); else load();
  });
  window.addEventListener('online', () => { if (!bridge) connect(); else if (queue.length) flush(); else load(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (queue.length) flush(); else load(); } });
  setInterval(() => {
    if (!document.hidden && !document.getElementById('panel-check').hidden && !loading) {
      if (queue.length && !error) flush(); else if (!queue.length) load();
    }
  }, 30000);
  window.addEventListener('beforeunload', event => { if (queue.length) { event.preventDefault(); event.returnValue = ''; } });
  connect();
})();

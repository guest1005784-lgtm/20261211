/* PC-only checklist persistence. No Apps Script, Sheets, or network calls. */
(() => {
  'use strict';
  const pairParam =
    typeof location === 'object' && location.search && typeof URLSearchParams === 'function'
      ? new URLSearchParams(location.search).get('pair') || ''
      : '';
  if (pairParam) return;
  const log = window.IoneLogStore,
    get = (id) => document.getElementById(id);
  const date = get('check-date'),
    status = get('check-storage'),
    folderLabel = get('check-folder');
  const choose = get('check-choose-folder'),
    retry = get('check-retry'),
    reset = get('check-reset');
  const tasks = [...document.querySelectorAll('#panel-check input[data-task]')];
  const taskNames = Object.fromEntries(
    tasks.map((t) => [
      t.dataset.task,
      t.closest('label').querySelector('strong').textContent.trim(),
    ]),
  );
  const snapshots = new Map();
  const supported = typeof window.showDirectoryPicker === 'function' && !!navigator.locks;
  let db,
    directory,
    pending = [],
    busy = true,
    connected = false,
    writer = false;
  let error = '',
    loadedDate = '',
    releaseWriter;
  let saving = null,
    journal = Promise.resolve(),
    reading = false,
    revision = 0;
  const listeners = new Set();
  let today = log.timestamp().slice(0, 10);
  date.value = today;
  date.max = today;
  function currentMergedState() {
    const merged = { ...snapshots.get(date.value) };
    pending
      .filter((e) => e.at.slice(0, 10) === date.value)
      .forEach((e) => {
        merged[e.task] = e.checked;
      });
    return merged;
  }
  function bridgeState() {
    const editable =
      supported &&
      connected &&
      writer &&
      !busy &&
      !error &&
      date.value === today &&
      loadedDate === date.value;
    return {
      date: date.value,
      today,
      editable,
      state: currentMergedState(),
      pendingCount: pending.length,
      error,
      connected,
      writer,
      supported,
      directoryName: directory ? directory.name : '',
    };
  }
  function notifyListeners() {
    if (!listeners.size) return;
    const snap = bridgeState();
    listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch (_) {}
    });
  }
  function describe(e) {
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      return '폴더 쓰기 권한이 없습니다. 다시 연결을 눌러 허용해 주세요.';
    if (e.name === 'NotFoundError')
      return '저장 폴더나 파일을 찾을 수 없습니다. 폴더 위치를 확인해 주세요.';
    if (e.name === 'QuotaExceededError') return '디스크 또는 브라우저 저장 공간이 부족합니다.';
    return e.message || '로그 파일에 접근하지 못했습니다.';
  }
  function render() {
    const weekday = new Date(date.value + 'T12:00:00Z').getUTCDay(),
      due = [2, 5].includes(weekday);
    const state = { ...snapshots.get(date.value) };
    pending
      .filter((e) => e.at.slice(0, 10) === date.value)
      .forEach((e) => {
        state[e.task] = e.checked;
      });
    const editable =
      supported &&
      connected &&
      writer &&
      !busy &&
      !error &&
      date.value === today &&
      loadedDate === date.value;
    tasks.forEach((t) => {
      t.checked = state[t.dataset.task] === true;
      t.disabled =
        !editable ||
        (t.dataset.weekdays && !t.dataset.weekdays.split(',').map(Number).includes(weekday));
    });
    reset.disabled = !editable || !tasks.some((t) => t.checked && !t.disabled);
    date.disabled = busy || reading || !!saving || pending.length > 0;
    choose.disabled =
      !supported || !db || busy || reading || !!saving || !writer || pending.length > 0;
    choose.textContent = directory ? '저장 폴더 변경' : '로그 저장 폴더 선택';
    retry.hidden = !directory && !error && writer;
    retry.disabled = busy || reading || !!saving || !supported || !db;
    retry.textContent =
      connected && writer && !error && !pending.length ? '기록 새로고침' : '다시 연결';
    folderLabel.textContent = directory
      ? '저장 위치: ' + directory.name + ' / ' + date.value + '.log'
      : '내 문서 안에 전용 폴더를 만든 뒤 선택해 주세요. 기록은 이 PC에만 저장됩니다.';
    if (!supported)
      status.textContent =
        '이 브라우저는 폴더 자동 저장을 지원하지 않습니다. PC용 Chrome 또는 Edge로 열어 주세요.';
    else if (error)
      status.textContent =
        error +
        (pending.length ? ' · 파일 저장 대기 ' + pending.length + '건. 이 창을 닫지 마세요.' : '');
    else if (pending.length || saving)
      status.textContent =
        'PC 로그 파일에 저장 중… ' + pending.length + '건 · 계속 체크할 수 있습니다.';
    else if (busy)
      status.textContent = pending.length
        ? 'PC 로그 파일에 저장 중… ' + pending.length + '건'
        : '로그 파일을 확인하는 중입니다…';
    else if (!writer)
      status.textContent =
        '다른 탭에서 체크리스트를 편집 중입니다. 그 탭을 닫고 다시 연결을 눌러 주세요. 현재 탭은 조회만 가능합니다.';
    else if (!directory)
      status.textContent = '저장 폴더를 선택하면 체크리스트를 사용할 수 있습니다.';
    else if (!connected)
      status.textContent =
        '저장 폴더 연결이 필요합니다. 다시 연결을 눌러 읽기·쓰기를 허용해 주세요.';
    else if (date.value !== today)
      status.textContent =
        '지난 기록 · 조회 전용' +
        (Object.keys(state).length ? '' : ' · 해당 날짜의 기록이 없습니다.');
    else status.textContent = 'PC 로그 파일에 자동 저장됩니다. 체크 해제도 기록에 남습니다.';
    get('check-back-balls-detail').textContent = due
      ? '화요일 · 금요일 — 오늘 실시'
      : '화요일 · 금요일 — 선택한 날짜는 해당 없음';
    document
      .querySelectorAll('#check-back-balls [data-cycle-weekday]')
      .forEach((el) =>
        el.setAttribute('aria-current', String(Number(el.dataset.cycleWeekday) === weekday)),
      );
    const daily = tasks.filter(
      (t) => !t.dataset.weekdays || t.dataset.weekdays.split(',').map(Number).includes(weekday),
    );
    const done = daily.filter((t) => t.checked).length;
    get('check-progress').max = daily.length;
    get('check-progress').value = done;
    get('check-count').textContent =
      done + ' / ' + daily.length + ' · ' + Math.round((done / daily.length) * 100) + '%';
    document.querySelectorAll('[data-group-count]').forEach((el) => {
      const group = daily.filter((t) => t.dataset.group === el.dataset.groupCount);
      el.textContent = group.filter((t) => t.checked).length + ' / ' + group.length;
    });
    const odd = Number(date.value.slice(-2)) % 2 === 1,
      mode = odd ? '청소기만' : '대걸레만';
    document
      .querySelectorAll('#check-floor-days [data-cycle-parity]')
      .forEach((el) =>
        el.setAttribute('aria-current', String(el.dataset.cycleParity === (odd ? 'odd' : 'even'))),
      );
    get('check-day').textContent =
      '격일 청소 예시 기준 · ' +
      (odd ? '홀수 날' : '짝수 날') +
      ' → ' +
      mode +
      ' (전체 룸 홀 바닥)';
    get('check-floor-detail').textContent =
      '격일 청소 예시 기준: ' + mode + ' · 음료 자국은 수시로';
    notifyListeners();
  }
  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('ione-local-checklist-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('settings');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('다른 탭을 닫고 페이지를 다시 열어 주세요.'));
    });
  }
  function setting(value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('settings', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('settings');
      const request = value === undefined ? store.get('local') : store.put(value, 'local');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () =>
        reject(tx.error || request.error || new Error('브라우저 임시 저장에 실패했습니다.'));
    });
  }
  function persistPending() {
    // Serialize journal writes as well as file writes; an old acknowledgement must
    // never overwrite newly queued clicks in IndexedDB.
    const write = journal.catch(() => {}).then(() => setting({ directory, pending: [...pending] }));
    journal = write;
    return write;
  }
  async function acquireWriter() {
    if (writer) return true;
    return new Promise((resolve) => {
      navigator.locks
        .request('ione-local-checklist-session', { ifAvailable: true }, (lock) => {
          writer = !!lock;
          resolve(writer);
          if (lock)
            return new Promise((release) => {
              releaseWriter = release;
            });
        })
        .catch(() => resolve(false));
    });
  }
  async function readSelected() {
    const selected = date.value,
      result = await log.read(directory, selected);
    snapshots.set(selected, result.state);
    loadedDate = selected;
  }
  function flush() {
    if (saving) return saving;
    saving = (async () => {
      if (pending.length && !writer) throw new Error('다른 탭이 편집 중이라 저장하지 않았습니다.');
      if ((await directory.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        connected = false;
        throw new DOMException('Permission required', 'NotAllowedError');
      }
      while (pending.length) {
        const selected = pending[0].at.slice(0, 10),
          batch = pending.filter((e) => e.at.slice(0, 10) === selected);
        // Capture a batch first, then confirm it is journalled before file I/O.
        await persistPending();
        const result = await log.append(directory, selected, batch);
        snapshots.set(selected, result.state);
        const ids = new Set(batch.map((e) => e.id));
        // Keep every click added during the awaited append; remove only this batch.
        pending = pending.filter((e) => !ids.has(e.id));
        await persistPending();
        render();
      }
      error = '';
    })().finally(() => {
      saving = null;
      render();
    });
    render();
    return saving;
  }
  async function refresh() {
    if (busy || reading || saving || !directory || !connected || pending.length) return;
    const selected = date.value,
      version = revision,
      blocking = loadedDate !== selected;
    reading = true;
    if (blocking) busy = true;
    render();
    try {
      const result = await log.read(directory, selected);
      // Ignore a background read overtaken by a click or a date change.
      if (version === revision && date.value === selected && !pending.length && !saving) {
        snapshots.set(selected, result.state);
        loadedDate = selected;
        error = '';
      }
    } catch (e) {
      error = describe(e);
      if (e.name === 'NotAllowedError') connected = false;
    } finally {
      reading = false;
      if (blocking) busy = false;
      render();
    }
  }
  async function enqueue(changes) {
    if (busy || !writer || !connected || date.value !== today || error) {
      render();
      return;
    }
    const at = log.timestamp();
    if (at.slice(0, 10) !== date.value) {
      await rollover();
      return;
    }
    const events = changes.map((c) => ({
      id: crypto.randomUUID(),
      at,
      task: c.task,
      label: taskNames[c.task],
      checked: c.checked,
    }));
    if (!events.length) return;
    ++revision;
    pending.push(...events);
    render();
    try {
      // Journal durably before writing to disk, so failed writes can be retried.
      await persistPending();
      await flush();
    } catch (e) {
      error = describe(e);
    } finally {
      render();
    }
  }
  async function connectFromGesture() {
    if (busy || saving || !db || !directory) return;
    // Invoke permission UI before awaiting unrelated work: requires user activation.
    const permission = directory.requestPermission({ mode: 'readwrite' });
    busy = true;
    render();
    try {
      if ((await permission) !== 'granted')
        throw new DOMException('Permission required', 'NotAllowedError');
      connected = true;
      await acquireWriter();
      const saved = await setting();
      if (saved && writer && !pending.length) {
        directory = saved.directory || directory;
        pending = saved.pending || [];
      }
      if (writer && pending.length) await persistPending();
      if (pending.length && writer) await flush();
      await readSelected();
      error = '';
    } catch (e) {
      error = describe(e);
    } finally {
      busy = false;
      render();
    }
  }
  choose.addEventListener('click', async () => {
    if (busy || pending.length || !writer) return;
    let selected;
    try {
      selected = await window.showDirectoryPicker({
        id: 'ione-check-logs',
        mode: 'readwrite',
        startIn: 'documents',
      });
    } catch (e) {
      if (e.name !== 'AbortError') error = describe(e);
      render();
      return;
    }
    busy = true;
    render();
    try {
      // Validate the existing log before replacing the remembered folder.
      const result = await log.read(selected, date.value);
      await setting({ directory: selected, pending: [] });
      directory = selected;
      pending = [];
      connected = true;
      snapshots.clear();
      snapshots.set(date.value, result.state);
      loadedDate = date.value;
      error = '';
    } catch (e) {
      error = describe(e);
    } finally {
      busy = false;
      render();
    }
  });
  retry.addEventListener('click', () => {
    if (!directory) location.reload();
    else connectFromGesture();
  });
  date.addEventListener('change', () => {
    if (!log.validDate(date.value) || date.value > today) date.value = today;
    error = '';
    loadedDate = '';
    render();
    refresh();
  });
  tasks.forEach((t) =>
    t.addEventListener('change', () => enqueue([{ task: t.dataset.task, checked: t.checked }])),
  );
  reset.addEventListener('click', () => {
    if (
      reset.disabled ||
      !confirm(date.value + ' 체크를 모두 해제할까요? 기존 로그는 지워지지 않습니다.')
    )
      return;
    enqueue(
      tasks
        .filter((t) => t.checked && !t.disabled)
        .map((t) => ({ task: t.dataset.task, checked: false })),
    );
  });
  async function rollover() {
    if (busy || saving || pending.length) return;
    const next = log.timestamp().slice(0, 10);
    if (next !== today) {
      if (date.value === today) {
        date.value = next;
        loadedDate = '';
      }
      today = next;
      date.max = today;
      render();
    }
    await refresh();
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) rollover();
  });
  setInterval(() => {
    if (!document.hidden && !get('panel-check').hidden && !error) rollover();
  }, 15000);
  window.addEventListener('beforeunload', (event) => {
    if (pending.length || busy) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => {
    if (releaseWriter) {
      releaseWriter();
      writer = false;
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });
  async function boot() {
    render();
    if (!supported) {
      busy = false;
      render();
      return;
    }
    try {
      db = await openDatabase();
      await acquireWriter();
      const saved = await setting();
      if (saved) {
        directory = saved.directory;
        pending = writer ? saved.pending || [] : [];
        if (!Array.isArray(pending))
          throw new Error(
            '임시 저장 기록을 읽을 수 없습니다. 브라우저 데이터를 삭제하지 말고 관리자에게 문의하세요.',
          );
        pending.forEach((e) => log.encode(e, e.at.slice(0, 10)));
        if (directory) {
          connected = (await directory.queryPermission({ mode: 'readwrite' })) === 'granted';
          if (connected) {
            if (pending.length && writer) await flush();
            await readSelected();
          }
        }
      }
    } catch (e) {
      error = describe(e);
    } finally {
      busy = false;
      render();
    }
  }
  window.IoneChecklistBridge = {
    getState: bridgeState,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async applyRemoteToggle(taskId, checked) {
      if (typeof taskId !== 'string' || !Object.prototype.hasOwnProperty.call(taskNames, taskId)) {
        return { ok: false, reason: '알 수 없는 체크리스트 항목입니다.' };
      }
      if (typeof checked !== 'boolean') {
        return { ok: false, reason: '잘못된 체크 상태 요청입니다.' };
      }
      const target = tasks.find((t) => t.dataset.task === taskId);
      if (!target || target.disabled) {
        return {
          ok: false,
          reason:
            date.value !== today
              ? '카운터 PC가 지난 날짜 조회 중이라 수정할 수 없습니다.'
              : '현재 카운터 PC에서 편집할 수 없는 항목입니다.',
        };
      }
      await enqueue([{ task: taskId, checked }]);
      return { ok: true };
    },
  };
  boot();
})();

/* WebRTC (PeerJS) QR pairing between counter PC host and mobile remote checklist. */
(() => {
  'use strict';

  const PEER_URLS = [
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  ];
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  const PAIR_RE = /^(ione-[a-f0-9]{16})\.([a-f0-9]{16})$/;
  const get = (id) => document.getElementById(id);

  function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  let peerLoader = null;
  function loadPeerCtor() {
    if (typeof window.__IONE_PEER_FACTORY__ === 'function') {
      return Promise.resolve(window.__IONE_PEER_FACTORY__);
    }
    if (typeof window.Peer === 'function') return Promise.resolve(window.Peer);
    if (peerLoader) return peerLoader;
    peerLoader = (async () => {
      for (const src of PEER_URLS) {
        try {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.async = true;
            script.onload = resolve;
            script.onerror = () => reject(new Error('load failed'));
            document.head.appendChild(script);
          });
          if (typeof window.Peer === 'function') return window.Peer;
        } catch (_) {}
      }
      peerLoader = null;
      throw new Error('연동 라이브러리(PeerJS)를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.');
    })();
    return peerLoader;
  }

  function createPeer(PeerCtor, id) {
    const opts = { debug: 0, config: { iceServers: ICE_SERVERS } };
    return id ? new PeerCtor(id, opts) : new PeerCtor(opts);
  }

  const pairParam =
    typeof location === 'object' && location.search && typeof URLSearchParams === 'function'
      ? new URLSearchParams(location.search).get('pair') || ''
      : '';

  if (pairParam) {
    bootMobileClient(pairParam);
  } else {
    bootPcHost();
  }

  function bootPcHost() {
    const bridge = window.IoneChecklistBridge;
    const qrApi = window.IoneQrCode;
    const toggleBtn = get('check-qr-toggle');
    const banner = get('check-qr-banner');
    const bannerText = get('check-qr-banner-text');
    const bannerOpen = get('check-qr-banner-open');
    const bannerStop = get('check-qr-banner-stop');
    const dialog = get('qr-dialog');
    const closeBtn = get('qr-close');
    const qrBox = get('qr-code-box');
    const qrStatus = get('qr-status');
    const regenBtn = get('qr-regenerate');
    const stopBtn = get('qr-stop');
    if (!bridge || !qrApi || !toggleBtn || !dialog) return;

    let peer = null;
    let hostId = '';
    let secret = '';
    let active = false;
    let hostReady = false;
    let hostError = '';
    let wakeLock = null;
    const clients = new Set();

    async function requestWakeLock() {
      try {
        if (navigator.wakeLock && !wakeLock) {
          wakeLock = await navigator.wakeLock.request('screen');
          wakeLock.addEventListener('release', () => {
            wakeLock = null;
          });
        }
      } catch (_) {}
    }

    function releaseWakeLock() {
      if (wakeLock) {
        wakeLock.release().catch(() => {});
        wakeLock = null;
      }
    }

    function canHost(state) {
      return Boolean(state && state.supported && state.connected && state.writer && !state.error);
    }

    function updateUi(snap = bridge.getState()) {
      const readyToStart = canHost(snap);
      toggleBtn.disabled = !active && !readyToStart;
      toggleBtn.title = readyToStart || active ? '' : '로그 저장 폴더를 먼저 연결해 주세요.';
      toggleBtn.textContent = active ? '휴대폰 연동 QR 보기' : '휴대폰 연동 QR';

      if (banner) {
        banner.hidden = !active;
        if (active) {
          if (hostError) bannerText.textContent = '휴대폰 연동 오류 · ' + hostError;
          else if (!hostReady) bannerText.textContent = '휴대폰 연동 준비 중…';
          else if (clients.size > 0)
            bannerText.textContent = `휴대폰 ${clients.size}대 연결됨 · 실시간 동기화 중`;
          else bannerText.textContent = '휴대폰 연결 대기 중 · QR을 스캔하세요';
        }
      }

      if (qrStatus) {
        qrStatus.classList.toggle('is-connected', active && hostReady && clients.size > 0 && !hostError);
        qrStatus.classList.toggle('is-error', Boolean(hostError));
        if (hostError) qrStatus.textContent = hostError;
        else if (!active) qrStatus.textContent = '연동이 꺼져 있습니다.';
        else if (!hostReady) qrStatus.textContent = '연동 서버에 연결하는 중입니다…';
        else if (clients.size > 0)
          qrStatus.textContent = `휴대폰 ${clients.size}대 연결됨 · 체크 시 PC 로그에 자동 저장`;
        else qrStatus.textContent = '연결 대기 중 · 휴대폰 카메라로 QR을 스캔하세요';
      }
    }

    function broadcastState(snap = bridge.getState()) {
      if (!clients.size) return;
      const payload = { type: 'state', ...snap };
      clients.forEach((conn) => {
        if (conn.open) {
          try {
            conn.send(payload);
          } catch (_) {}
        }
      });
    }

    function stopHost() {
      active = false;
      hostReady = false;
      hostError = '';
      hostId = '';
      secret = '';
      clients.forEach((conn) => {
        try {
          conn.close();
        } catch (_) {}
      });
      clients.clear();
      if (peer) {
        try {
          peer.destroy();
        } catch (_) {}
        peer = null;
      }
      if (qrBox) qrBox.innerHTML = '';
      releaseWakeLock();
      if (dialog.open) dialog.close();
      updateUi();
    }

    async function startHost() {
      stopHost();
      active = true;
      hostReady = false;
      hostError = '';
      hostId = 'ione-' + randomHex(8);
      secret = randomHex(8);
      const pairUrl = new URL(
        location.pathname + '?pair=' + hostId + '.' + secret + '#check-overview',
        location.origin,
      ).href;

      if (qrBox) qrBox.innerHTML = qrApi.toSvg(pairUrl, '휴대폰 체크리스트 연동 QR 코드');
      if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
      updateUi();
      requestWakeLock();

      let PeerCtor;
      try {
        PeerCtor = await loadPeerCtor();
      } catch (e) {
        hostError = e.message || '연동 라이브러리를 불러오지 못했습니다.';
        updateUi();
        return;
      }
      if (!active) return;

      const currentSecret = secret;
      const instance = createPeer(PeerCtor, hostId);
      peer = instance;

      instance.on('open', () => {
        if (peer !== instance) return;
        hostReady = true;
        hostError = '';
        updateUi();
      });

      instance.on('connection', (conn) => {
        if (peer !== instance) return;
        let authed = false;
        const authTimer = setTimeout(() => {
          if (!authed) {
            try {
              conn.close();
            } catch (_) {}
          }
        }, 10000);

        conn.on('data', async (msg) => {
          if (peer !== instance || !msg || typeof msg !== 'object') return;
          if (!authed) {
            if (msg.type === 'hello' && msg.secret === currentSecret) {
              authed = true;
              clearTimeout(authTimer);
              clients.add(conn);
              updateUi();
              try {
                conn.send({ type: 'state', ...bridge.getState() });
              } catch (_) {}
            } else {
              clearTimeout(authTimer);
              try {
                conn.close();
              } catch (_) {}
            }
            return;
          }

          if (msg.type === 'toggle' && msg.secret === currentSecret) {
            const result = await bridge.applyRemoteToggle(msg.task, msg.checked);
            if (!result.ok) {
              try {
                conn.send({ type: 'notice', message: result.reason });
                conn.send({ type: 'state', ...bridge.getState() });
              } catch (_) {}
            }
          }
        });

        const cleanup = () => {
          clearTimeout(authTimer);
          if (clients.delete(conn)) updateUi();
        };
        conn.on('close', cleanup);
        conn.on('error', cleanup);
      });

      instance.on('disconnected', () => {
        if (peer !== instance || !active) return;
        hostReady = false;
        updateUi();
        try {
          instance.reconnect();
        } catch (_) {}
      });

      instance.on('error', (err) => {
        if (peer !== instance) return;
        hostReady = false;
        hostError =
          err && err.type === 'unavailable-id'
            ? '연동 코드를 다시 발급해 주세요.'
            : '연동 서버 연결이 원활하지 않습니다. 새 QR 발급을 눌러 다시 시도해 주세요.';
        updateUi();
      });
    }

    bridge.subscribe((snap) => {
      updateUi(snap);
      broadcastState(snap);
    });

    toggleBtn.addEventListener('click', () => {
      if (active) {
        if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
        updateUi();
      } else {
        startHost();
      }
    });
    if (bannerOpen) {
      bannerOpen.addEventListener('click', () => {
        if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
      });
    }
    if (bannerStop) bannerStop.addEventListener('click', stopHost);
    if (stopBtn) stopBtn.addEventListener('click', stopHost);
    if (regenBtn) regenBtn.addEventListener('click', startHost);
    if (closeBtn) closeBtn.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && active) requestWakeLock();
    });
    window.addEventListener('pagehide', stopHost);

    updateUi();
    window.IoneRemoteChecklist = { mode: 'host', startHost, stopHost };
  }

  function bootMobileClient(rawPair) {
    const dateInput = get('check-date');
    const status = get('check-storage');
    const folderLabel = get('check-folder');
    const choose = get('check-choose-folder');
    const retry = get('check-retry');
    const reset = get('check-reset');
    const qrToggle = get('check-qr-toggle');
    const qrBanner = get('check-qr-banner');
    const tasks = [...document.querySelectorAll('#panel-check input[data-task]')];

    if (choose) choose.hidden = true;
    if (qrToggle) qrToggle.hidden = true;
    if (qrBanner) qrBanner.hidden = true;
    if (reset) reset.hidden = true;
    if (dateInput) dateInput.disabled = true;
    if (folderLabel) {
      folderLabel.textContent =
        '카운터 PC 연동 모드 · 이 휴대폰에서 체크하면 카운터 PC 화면과 로그 파일에 자동 저장됩니다.';
    }

    const match = PAIR_RE.exec(rawPair.trim());
    if (!match) {
      tasks.forEach((t) => {
        t.disabled = true;
      });
      if (retry) retry.hidden = true;
      if (status) {
        status.textContent =
          '유효하지 않은 연동 QR입니다. 카운터 PC에서 새 QR을 발급해 다시 스캔해 주세요.';
      }
      return;
    }

    const [, hostId, secret] = match;
    let peer = null;
    let conn = null;
    let connected = false;
    let connecting = false;
    let lastNotice = '';
    let remote = {
      date: window.IoneLogStore ? window.IoneLogStore.timestamp().slice(0, 10) : '',
      today: window.IoneLogStore ? window.IoneLogStore.timestamp().slice(0, 10) : '',
      editable: false,
      state: {},
      pendingCount: 0,
      error: '',
    };

    function renderMobile() {
      const currentDate = remote.date || remote.today;
      if (dateInput && currentDate) dateInput.value = currentDate;
      const weekday = currentDate ? new Date(currentDate + 'T12:00:00Z').getUTCDay() : 0;
      const due = [2, 5].includes(weekday);
      const canEdit = connected && remote.editable && !remote.error;

      tasks.forEach((t) => {
        t.checked = remote.state[t.dataset.task] === true;
        t.disabled =
          !canEdit ||
          Boolean(
            t.dataset.weekdays && !t.dataset.weekdays.split(',').map(Number).includes(weekday),
          );
      });

      if (retry) {
        retry.hidden = connected;
        retry.disabled = connecting;
        retry.textContent = connecting ? '연결 중…' : '다시 연결';
      }

      if (status) {
        if (connecting) status.textContent = '카운터 PC에 연결하는 중입니다…';
        else if (!connected)
          status.textContent =
            lastNotice ||
            '카운터 PC와 연결되지 않았습니다. PC 창이 열려 있는지 확인한 뒤 다시 연결을 눌러 주세요.';
        else if (remote.error) status.textContent = '카운터 PC 저장 오류 · ' + remote.error;
        else if (remote.date !== remote.today)
          status.textContent = '카운터 PC가 지난 날짜를 조회 중입니다. (읽기 전용)';
        else if (lastNotice) status.textContent = lastNotice;
        else if (remote.pendingCount > 0)
          status.textContent = `카운터 PC에 저장 중… (${remote.pendingCount}건)`;
        else status.textContent = '카운터 PC와 연결됨 · 체크 시 PC 로그에 자동 저장됩니다.';
      }

      const backDetail = get('check-back-balls-detail');
      if (backDetail) {
        backDetail.textContent = due
          ? '화요일 · 금요일 — 오늘 실시'
          : '화요일 · 금요일 — 선택한 날짜는 해당 없음';
      }
      document
        .querySelectorAll('#check-back-balls [data-cycle-weekday]')
        .forEach((el) =>
          el.setAttribute('aria-current', String(Number(el.dataset.cycleWeekday) === weekday)),
        );

      const daily = tasks.filter(
        (t) => !t.dataset.weekdays || t.dataset.weekdays.split(',').map(Number).includes(weekday),
      );
      const done = daily.filter((t) => t.checked).length;
      const prog = get('check-progress');
      if (prog) {
        prog.max = daily.length || 1;
        prog.value = done;
      }
      const countEl = get('check-count');
      if (countEl) {
        countEl.textContent =
          done + ' / ' + daily.length + ' · ' + Math.round((done / (daily.length || 1)) * 100) + '%';
      }
      document.querySelectorAll('[data-group-count]').forEach((el) => {
        const group = daily.filter((t) => t.dataset.group === el.dataset.groupCount);
        el.textContent = group.filter((t) => t.checked).length + ' / ' + group.length;
      });

      if (currentDate) {
        const odd = Number(currentDate.slice(-2)) % 2 === 1;
        const mode = odd ? '청소기만' : '대걸레만';
        document
          .querySelectorAll('#check-floor-days [data-cycle-parity]')
          .forEach((el) =>
            el.setAttribute('aria-current', String(el.dataset.cycleParity === (odd ? 'odd' : 'even'))),
          );
        const dayEl = get('check-day');
        if (dayEl) {
          dayEl.textContent =
            '격일 청소 예시 기준 · ' + (odd ? '홀수 날' : '짝수 날') + ' → ' + mode + ' (전체 룸 홀 바닥)';
        }
        const floorEl = get('check-floor-detail');
        if (floorEl) {
          floorEl.textContent = '격일 청소 예시 기준: ' + mode + ' · 음료 자국은 수시로';
        }
      }
    }

    function teardown() {
      connected = false;
      if (conn) {
        try {
          conn.close();
        } catch (_) {}
        conn = null;
      }
      if (peer) {
        try {
          peer.destroy();
        } catch (_) {}
        peer = null;
      }
    }

    async function connect() {
      if (connecting) return;
      teardown();
      connecting = true;
      lastNotice = '';
      renderMobile();

      let PeerCtor;
      try {
        PeerCtor = await loadPeerCtor();
      } catch (e) {
        connecting = false;
        lastNotice = e.message || '연동 라이브러리를 불러오지 못했습니다.';
        renderMobile();
        return;
      }

      const instance = createPeer(PeerCtor);
      peer = instance;
      const connectTimeout = setTimeout(() => {
        if (!connected && peer === instance) {
          connecting = false;
          lastNotice =
            '카운터 PC에 연결할 수 없습니다. PC 화면이 켜져 있는지 확인하거나 새 QR을 스캔해 주세요.';
          teardown();
          renderMobile();
        }
      }, 15000);

      instance.on('open', () => {
        if (peer !== instance) return;
        const c = instance.connect(hostId, { reliable: true, serialization: 'json' });
        conn = c;
        c.on('open', () => {
          if (conn !== c) return;
          clearTimeout(connectTimeout);
          connecting = false;
          connected = true;
          lastNotice = '';
          c.send({ type: 'hello', secret });
          renderMobile();
        });
        c.on('data', (msg) => {
          if (conn !== c || !msg || typeof msg !== 'object') return;
          if (msg.type === 'state') {
            remote = {
              date: msg.date || remote.date,
              today: msg.today || remote.today,
              editable: Boolean(msg.editable),
              state: msg.state && typeof msg.state === 'object' ? { ...msg.state } : {},
              pendingCount: Number(msg.pendingCount) || 0,
              error: msg.error || '',
            };
            lastNotice = '';
            renderMobile();
          } else if (msg.type === 'notice' && typeof msg.message === 'string') {
            lastNotice = msg.message;
            renderMobile();
          }
        });
        const onDrop = () => {
          if (conn !== c) return;
          clearTimeout(connectTimeout);
          connecting = false;
          connected = false;
          lastNotice =
            '카운터 PC와 연결이 끊어졌습니다. 다시 연결을 누르거나 새 QR을 스캔해 주세요.';
          renderMobile();
        };
        c.on('close', onDrop);
        c.on('error', onDrop);
      });

      instance.on('error', (err) => {
        if (peer !== instance) return;
        clearTimeout(connectTimeout);
        connecting = false;
        connected = false;
        lastNotice =
          err && err.type === 'peer-unavailable'
            ? '카운터 PC 연동 세션이 종료되었거나 새 QR이 발급되었습니다. PC에서 QR을 다시 스캔해 주세요.'
            : '카운터 PC에 연결하지 못했습니다. 다시 연결을 눌러 주세요.';
        renderMobile();
      });
    }

    tasks.forEach((t) => {
      t.addEventListener('change', () => {
        if (!connected || !conn || !conn.open) {
          renderMobile();
          return;
        }
        const checked = t.checked;
        remote.state[t.dataset.task] = checked;
        renderMobile();
        try {
          conn.send({ type: 'toggle', secret, task: t.dataset.task, checked });
        } catch (_) {
          connected = false;
          lastNotice = '전송에 실패했습니다. 다시 연결을 눌러 주세요.';
          renderMobile();
        }
      });
    });

    if (retry) retry.addEventListener('click', connect);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !connected && !connecting) connect();
    });
    window.addEventListener('online', () => {
      if (!connected && !connecting) connect();
    });
    window.addEventListener('pagehide', teardown);

    renderMobile();
    connect();
    window.IoneRemoteChecklist = { mode: 'client', connect, teardown };
  }
})();

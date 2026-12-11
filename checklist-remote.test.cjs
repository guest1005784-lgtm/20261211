// Unit tests for QR generation and PC host <-> mobile client WebRTC sync protocol.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { randomFillSync } = require('node:crypto');
const qr = require('./qr-code.js');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function createMockPeerNetwork() {
  const peers = new Map();
  class MockConn {
    constructor(peerId) {
      this.peer = peerId;
      this.open = false;
      this.handlers = {};
      this.other = null;
    }
    on(event, fn) {
      (this.handlers[event] ||= []).push(fn);
    }
    emit(event, arg) {
      (this.handlers[event] || []).forEach((fn) => fn(arg));
    }
    send(data) {
      if (!this.open || !this.other || !this.other.open) throw new Error('closed');
      const copy = JSON.parse(JSON.stringify(data));
      setImmediate(() => this.other.emit('data', copy));
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.emit('close');
      if (this.other && this.other.open) {
        this.other.open = false;
        setImmediate(() => this.other.emit('close'));
      }
    }
  }
  class MockPeer {
    constructor(id) {
      this.id = id || 'client-' + Math.random().toString(16).slice(2, 10);
      this.handlers = {};
      peers.set(this.id, this);
      setImmediate(() => this.emit('open', this.id));
    }
    on(event, fn) {
      (this.handlers[event] ||= []).push(fn);
    }
    emit(event, arg) {
      (this.handlers[event] || []).forEach((fn) => fn(arg));
    }
    connect(targetId) {
      const clientConn = new MockConn(targetId);
      const target = peers.get(targetId);
      if (!target) {
        setImmediate(() => this.emit('error', { type: 'peer-unavailable' }));
        return clientConn;
      }
      const hostConn = new MockConn(this.id);
      clientConn.other = hostConn;
      hostConn.other = clientConn;
      setImmediate(() => {
        clientConn.open = true;
        hostConn.open = true;
        target.emit('connection', hostConn);
        setImmediate(() => clientConn.emit('open'));
      });
      return clientConn;
    }
    destroy() {
      peers.delete(this.id);
    }
  }
  return MockPeer;
}

function createDom(taskIds) {
  class El {
    constructor(id) {
      this.id = id;
      this.listeners = {};
      this.dataset = {};
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
      this.open = false;
      this.value = '';
      this.textContent = '';
      this.innerHTML = '';
      this.classList = {
        set: new Set(),
        toggle(k, v) {
          if (v) this.set.add(k);
          else this.set.delete(k);
        },
      };
    }
    addEventListener(name, fn) {
      (this.listeners[name] ||= []).push(fn);
    }
    trigger(name, ev) {
      (this.listeners[name] || []).forEach((fn) => fn(ev || { target: this }));
    }
    setAttribute() {}
    showModal() {
      this.open = true;
    }
    close() {
      this.open = false;
    }
  }
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, new El(id));
    return nodes.get(id);
  };
  const tasks = taskIds.map((id) => {
    const el = new El(id);
    el.dataset = { task: id, group: 'room' };
    return el;
  });
  return { get, tasks };
}

test('qr-code generates valid SVG with quiet zone for pairing URLs', () => {
  const url =
    'https://guest1005784-lgtm.github.io/20261211/?pair=ione-0123456789abcdef.fedcba9876543210#check-overview';
  const svg = qr.toSvg(url);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /fill="#111827"/);
});

test('PC host and mobile client sync toggles bidirectionally and reject wrong secret', async () => {
  const MockPeer = createMockPeerNetwork();
  const taskIds = ['room-loan', 'room-trash', 'chair'];

  // Setup PC host bridge
  const pcDom = createDom(taskIds);
  const pcState = {
    date: '2026-12-11',
    today: '2026-12-11',
    editable: true,
    state: { 'room-loan': true },
    pendingCount: 0,
    error: '',
    connected: true,
    writer: true,
    supported: true,
    directoryName: 'logs',
  };
  const subs = new Set();
  const applied = [];
  const bridge = {
    getState: () => ({ ...pcState, state: { ...pcState.state } }),
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    async applyRemoteToggle(task, checked) {
      applied.push([task, checked]);
      pcState.state[task] = checked;
      subs.forEach((fn) => fn(bridge.getState()));
      return { ok: true };
    },
  };

  let capturedUrl = '';
  const pcWindow = {
    IoneChecklistBridge: bridge,
    IoneQrCode: {
      toSvg(u) {
        capturedUrl = u;
        return '<svg></svg>';
      },
    },
    __IONE_PEER_FACTORY__: MockPeer,
    addEventListener() {},
  };
  const pcCtx = vm.createContext({
    window: pcWindow,
    document: { hidden: false, getElementById: pcDom.get, addEventListener() {}, querySelectorAll: () => [] },
    navigator: {},
    location: { origin: 'https://example.test', pathname: '/20261211/', search: '' },
    URL,
    URLSearchParams,
    crypto: { getRandomValues: randomFillSync },
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(fs.readFileSync(__dirname + '/checklist-remote.js', 'utf8'), pcCtx);

  // Start PC host via button click
  pcDom.get('check-qr-toggle').trigger('click');
  await tick();
  await tick();
  assert.match(capturedUrl, /\?pair=ione-[a-f0-9]{16}\.[a-f0-9]{16}#check-overview$/);
  const pairParam = new URL(capturedUrl).searchParams.get('pair');

  // Setup unauthorized mobile client with wrong secret
  const [hostId] = pairParam.split('.');
  const badDom = createDom(taskIds);
  const badCtx = vm.createContext({
    window: { __IONE_PEER_FACTORY__: MockPeer, addEventListener() {} },
    document: {
      hidden: false,
      getElementById: badDom.get,
      addEventListener() {},
      querySelectorAll: (s) => (s.includes('input[data-task]') ? badDom.tasks : []),
    },
    location: { origin: 'https://example.test', pathname: '/20261211/', search: '?pair=' + hostId + '.0000000000000000' },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(fs.readFileSync(__dirname + '/checklist-remote.js', 'utf8'), badCtx);
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(badDom.tasks[0].disabled, true, 'unauthorized client must stay disabled');

  // Setup authorized mobile client
  const mobDom = createDom(taskIds);
  const mobCtx = vm.createContext({
    window: { __IONE_PEER_FACTORY__: MockPeer, addEventListener() {} },
    document: {
      hidden: false,
      getElementById: mobDom.get,
      addEventListener() {},
      querySelectorAll: (s) => (s.includes('input[data-task]') ? mobDom.tasks : []),
    },
    location: { origin: 'https://example.test', pathname: '/20261211/', search: '?pair=' + pairParam },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(fs.readFileSync(__dirname + '/checklist-remote.js', 'utf8'), mobCtx);
  for (let i = 0; i < 8; i++) await tick();

  assert.equal(mobDom.tasks[0].checked, true, 'mobile receives initial PC state');
  assert.equal(mobDom.tasks[1].disabled, false, 'mobile checkboxes enabled when connected');

  // Mobile toggles room-trash -> PC applies it
  mobDom.tasks[1].checked = true;
  mobDom.tasks[1].trigger('change');
  for (let i = 0; i < 6; i++) await tick();
  assert.deepEqual(applied, [['room-trash', true]]);
  assert.equal(pcState.state['room-trash'], true);

  // PC toggles chair -> Mobile receives it
  pcState.state.chair = true;
  subs.forEach((fn) => fn(bridge.getState()));
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(mobDom.tasks[2].checked, true);
  assert.equal(mobDom.get('check-count').textContent, '3 / 3 · 100%');

  // PC stops hosting -> Mobile disconnects & disables checkboxes
  pcDom.get('qr-stop').trigger('click');
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(mobDom.tasks[0].disabled, true);
});

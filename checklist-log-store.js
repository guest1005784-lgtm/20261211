/* Local text-log format and non-destructive file operations. No network access. */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IoneLogStore = api;
})(globalThis, () => {
  'use strict';
  const HEADER = '# IONE 체크리스트 로그 v1 · Asia/Seoul\n# 일시 | 상태 | 항목 | 항목ID | 기록ID\n';
  const MAX_BYTES = 10 * 1024 * 1024;
  function validDate(date) {
    return (
      typeof date === 'string' &&
      /^20\d{2}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(Date.parse(date + 'T12:00:00Z')) &&
      new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) === date
    );
  }
  function timestamp(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const p = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
  }
  function validate(event, date) {
    if (
      !event ||
      !validDate(date) ||
      typeof event.at !== 'string' ||
      !/^20\d{2}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(event.at) ||
      event.at.slice(0, 10) !== date ||
      typeof event.checked !== 'boolean' ||
      typeof event.label !== 'string' ||
      !event.label.trim() ||
      /[|\r\n]/.test(event.label) ||
      typeof event.task !== 'string' ||
      !/^[a-z0-9-]{1,80}$/.test(event.task) ||
      typeof event.id !== 'string' ||
      !/^[a-zA-Z0-9-]{16,80}$/.test(event.id)
    )
      throw new Error('로그 기록의 날짜 또는 항목 형식이 올바르지 않습니다.');
  }
  function encode(event, date) {
    validate(event, date);
    return `${event.at} | ${event.checked ? '완료' : '해제'} | ${event.label} | ${event.task} | ${event.id}\n`;
  }
  function parse(text, date) {
    if (!validDate(date)) throw new Error('올바른 날짜를 선택해 주세요.');
    const events = [],
      ids = new Map(),
      state = {};
    const normalized = text.replace(/^\uFEFF/, '');
    if (normalized.trim() && !normalized.startsWith('# IONE 체크리스트 로그 v1'))
      throw new Error(date + '.log는 아이원 로그 형식이 아닙니다. 파일을 변경하지 않았습니다.');
    normalized.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim() || line.startsWith('#')) return;
      try {
        const fields = line.split(' | ');
        if (fields.length !== 5 || !['완료', '해제'].includes(fields[1])) throw new Error();
        const event = {
          at: fields[0],
          checked: fields[1] === '완료',
          label: fields[2],
          task: fields[3],
          id: fields[4],
        };
        validate(event, date);
        if (ids.has(event.id)) {
          if (JSON.stringify(ids.get(event.id)) !== JSON.stringify(event)) throw new Error();
          return;
        }
        ids.set(event.id, event);
        events.push(event);
        state[event.task] = event.checked;
      } catch (_) {
        throw new Error(
          date + '.log ' + (i + 1) + '행을 읽을 수 없습니다. 원본 파일은 변경하지 않았습니다.',
        );
      }
    });
    return { events, ids, state };
  }
  async function read(directory, date) {
    if (!validDate(date)) throw new Error('올바른 날짜를 선택해 주세요.');
    let handle;
    try {
      handle = await directory.getFileHandle(date + '.log');
    } catch (e) {
      if (e.name === 'NotFoundError') return { text: '', size: 0, ...parse('', date) };
      throw e;
    }
    const file = await handle.getFile();
    if (file.size > MAX_BYTES)
      throw new Error('로그 파일이 10MB를 초과했습니다. 관리자에게 파일 확인을 요청하세요.');
    const text = await file.text();
    return { text, size: file.size, ...parse(text, date) };
  }
  async function append(directory, date, events) {
    if (!Array.isArray(events) || !events.length) throw new Error('저장할 기록이 없습니다.');
    events.forEach((e) => validate(e, date));
    const current = await read(directory, date),
      missing = [],
      seen = new Map(current.ids);
    for (const event of events) {
      if (seen.has(event.id)) {
        const old = seen.get(event.id);
        if (encode(old, date) !== encode(event, date))
          throw new Error('동일 기록 번호의 내용이 다릅니다. 파일을 변경하지 않았습니다.');
      } else {
        missing.push(event);
        seen.set(event.id, event);
      }
    }
    if (!missing.length) return current;
    const prefix = !current.text ? HEADER : current.text.endsWith('\n') ? '' : '\n';
    const addition = prefix + missing.map((e) => encode(e, date)).join('');
    if (current.size + new TextEncoder().encode(addition).length > MAX_BYTES)
      throw new Error('로그 파일이 10MB를 초과하게 되어 저장하지 않았습니다.');
    const handle = await directory.getFileHandle(date + '.log', { create: true });
    const writable = await handle.createWritable({ keepExistingData: true });
    try {
      await writable.seek(current.size);
      await writable.write(addition);
      await writable.close();
    } catch (e) {
      try {
        await writable.abort();
      } catch (_) {}
      throw e;
    }
    // Mark saved only after close succeeds. IDs make retries safe after a lost acknowledgement.
    return {
      text: current.text + addition,
      events: current.events.concat(missing),
      ids: seen,
      state: missing.reduce((state, e) => ({ ...state, [e.task]: e.checked }), {
        ...current.state,
      }),
    };
  }
  return { HEADER, validDate, timestamp, parse, encode, read, append };
});

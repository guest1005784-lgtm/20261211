// Dedicated project: touches only the 체크 tab. Existing point-system script is unchanged.
const CHECK_CONFIG = {
  spreadsheetId: '18gcL24MoZKXojWD4Q5mnyBXBGAGE2j43rExpkVpwdpw',
  sheetId: 1027886127,
  timeZone: 'Asia/Seoul'
};
const CHECK_TASKS = {"room-loan": "매장 대여품 확인", "room-trash": "쓰레기봉투 교체", "room-balls": "각 방 골프공 보충", "room-wipes": "물티슈 확인 및 교체 1/3 이하 교체", "room-tissue": "휴지 확인 및 교체 손가락 반 마디 이하 교체", "ash8": "8번방 흡연실 재떨이 교체", "ash9": "9번방 흡연실 재떨이 교체", "ashcommon": "9번방 옆 공용 흡연실 재떨이 교체", "silver": "은쟁반 전체 세척 및 정돈 물통·물컵·쌀과자·쿠키·사탕 정돈", "chair": "의자 전체 및 의자 선반 닦기 물티슈", "rail": "공레일·스윙플레이트 주변 마루 청소 대걸레 · 남자화장실에 위치", "floor": "전체 룸 홀 바닥 청소 격일 청소", "hall": "매장 홀 전체 청소 청소기 및 대걸레", "smoke-floor": "매장 홀 흡연실 바닥 청소 가장 마지막 · 대걸레만", "room-back-balls": "8·9번방 뒤쪽 창고 골프공 회수 화요일 · 금요일", "fan": "선풍기 제자리 의자 옆 세로 정돈", "bench": "타석 벤치 정돈 및 선반 청소 오와 열 맞추기 · 음료 얼룩 제거 · 쓰레기 및 컵 회수", "pro": "프로 좌석 쓰레기봉투 교체 음악 트는 PC 좌석", "gdr-water": "정수기 물받이 세척 주방세제", "gdr-cups": "정수기 종이컵 채우기", "gdr-ash": "흡연실 재떨이 교체", "gdr-trash": "흡연실 쓰레기봉투 교체", "gdr-floor": "흡연실 바닥 청소 대걸레", "club": "골프채 세척 통 세척 및 물 교체 5번 타석 우측", "cups": "컵 선반 정리 물기 마른 컵 전체", "supplies": "조리대 비품 채우기 녹차·둥글레차·맥심스틱·나무젓가락·빨대·맥심분말·원두", "water-tray": "정수기 물받이 세척 및 주변부 닦기 주방세제 / 물티슈", "serving": "서빙쟁반 전체 닦기 및 정돈 물티슈 · 포개지지 않게 가로·세로 교차", "ramen": "라면포트기 청소 및 물기 제거 가열 부분·물 토출구 물티슈 → 일반 휴지로 즉시 물기 제거", "counter-trash": "카운터 휴지통 쓰레기봉투 교체", "water-trash": "정수기 옆 휴지통 쓰레기봉투 교체", "cart": "카트 비품 채우기 쿠키·쌀과자·물통 물 가득·사탕 가득", "mop": "마대걸레 세척 및 거치 남자화장실 세면대 아래 워터건으로 충분히 세척", "bucket": "물기 짜는 물통 확인 및 비우기 일정량 차 있을 경우 바로 비우기", "men-1": "남자화장실 대변기 칸 전체 쓰레기봉투 교체", "men-2": "남자화장실 세면대 청소 물티슈 · 손때 및 얼룩 예방", "men-3": "남자화장실 대변기 커버 뒷부분 청소 물티슈", "women-1": "여자화장실 대변기 칸 전체 쓰레기봉투 교체", "women-2": "여자화장실 세면대 청소 물티슈 · 손때 및 얼룩 예방", "women-3": "여자화장실 대변기 커버 뒷부분 청소 물티슈", "dry": "물기 마른 물건 전부 원위치 재떨이 포함", "sink": "싱크대 주변 물기 제거", "ice-clean": "얼음 푸는 도구 및 얼음통 청소 매일 닦기"};
const CHECK_BRIDGE = "<!doctype html><meta charset=\"utf-8\">\n<script>\n(() => {\n  'use strict';\n  const origin = 'https://guest1005784-lgtm.github.io';\n  const channel = CHANNEL_VALUE;\n  const send = data => window.top.postMessage({service:'ione-check-v1',channel,...data},origin);\n  window.addEventListener('message', event => {\n    const m = event.data;\n    if (event.origin !== origin || event.source !== window.top || !m || m.service !== 'ione-check-v1' || m.channel !== channel) return;\n    const run = google.script.run\n      .withSuccessHandler(result => send({id:m.id,result}))\n      .withFailureHandler(error => send({id:m.id,error:error.message || '저장 서버 오류'}));\n    if (m.action === 'load') run.loadChecklist(m.date);\n    else if (m.action === 'save') run.saveChecklist(m.payload);\n  });\n  send({ready:true});\n})();\n</script>\n";
function doGet(e) {
  const channel = String((e && e.parameter.channel) || '');
  if (!/^[a-f0-9]{32}$/.test(channel)) return HtmlService.createHtmlOutput('아이원 체크리스트 연결 전용');
  return HtmlService.createHtmlOutput(CHECK_BRIDGE.replace('CHANNEL_VALUE', JSON.stringify(channel)))
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function checkDate_(value) {
  if (typeof value !== 'string' || !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(value) ||
      isNaN(Date.parse(value + 'T12:00:00Z')) || new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value)
    throw new Error('올바른 업무일을 선택해 주세요.');
  return value;
}
function today_() { return Utilities.formatDate(new Date(), CHECK_CONFIG.timeZone, 'yyyy-MM-dd'); }
function sheet_() {
  const sheet = SpreadsheetApp.openById(CHECK_CONFIG.spreadsheetId).getSheetById(CHECK_CONFIG.sheetId);
  if (!sheet || sheet.getName() !== '체크') throw new Error('체크 탭을 찾지 못했습니다.');
  return sheet;
}
function column_(sheet, date, create) {
  const width = sheet.getLastColumn();
  const headers = width ? sheet.getRange(1,1,1,width).getDisplayValues()[0] : [];
  const existing = headers.indexOf(date);
  if (existing >= 0) return existing + 1;
  if (!create) return 0;
  // Never replace existing headers, rows, or another tab.
  if (headers.some(h => h && !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(h)))
    throw new Error('체크 탭 첫 행의 기존 내용을 확인해 주세요. 덮어쓰지 않았습니다.');
  const col = width + 1;
  if (col > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), 1);
  sheet.getRange(1,col).setNumberFormat('@').setValue(date).setFontWeight('bold').setBackground('#e8f0fe');
  sheet.setColumnWidth(col, 420);
  sheet.setFrozenRows(1);
  return col;
}
function records_(sheet, col) {
  if (!col || sheet.getLastRow() < 2) return [];
  const range = sheet.getRange(2,col,sheet.getLastRow()-1,1);
  const values = range.getDisplayValues(), notes = range.getNotes();
  return values.map((v,i) => {
    let meta = {};
    try { meta = JSON.parse(notes[i][0] || '{}'); } catch (_) {}
    return {value:v[0],meta,row:i+2};
  }).filter(r => r.value);
}
function state_(date, records) {
  const state = {};
  records.forEach(r => {
    if (Object.prototype.hasOwnProperty.call(CHECK_TASKS,r.meta.task)) {
      if (r.value.includes('☑ 완료')) state[r.meta.task] = true;
      else if (r.value.includes('☐ 해제')) state[r.meta.task] = false;
    }
  });
  return {date,today:today_(),state,records:records.length};
}
function loadChecklist(date) {
  checkDate_(date);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { const s=sheet_(); return state_(date,records_(s,column_(s,date,false))); }
  finally { lock.releaseLock(); }
}
function saveChecklist(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('잘못된 저장 요청입니다.');
  const date=checkDate_(payload.date);
  if (date !== today_()) throw new Error('지난 날짜의 기록은 조회만 가능합니다. 수정은 관리자에게 요청해 주세요.');
  if (typeof payload.requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(payload.requestId)) throw new Error('잘못된 요청 번호입니다.');
  const changes=payload.changes;
  if (!Array.isArray(changes) || !changes.length || changes.length>Object.keys(CHECK_TASKS).length) throw new Error('저장 항목을 확인해 주세요.');
  const seen={};
  changes.forEach(c => {
    if (!c || !Object.prototype.hasOwnProperty.call(CHECK_TASKS,c.task) || typeof c.checked !== 'boolean' || seen[c.task]) throw new Error('알 수 없는 체크 항목입니다.');
    if (c.task==='room-back-balls' && ![2,5].includes(new Date(date+'T12:00:00Z').getUTCDay())) throw new Error('해당 요일에만 체크할 수 있습니다.');
    seen[c.task]=true;
  });
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const s=sheet_(), col=column_(s,date,true), old=records_(s,col);
    if (old.some(r => r.meta.requestId===payload.requestId)) return state_(date,old);
    const row=old.length ? old[old.length-1].row+1 : 2;
    if (row+changes.length-1 > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(),row+changes.length-1-s.getMaxRows());
    const stamp=Utilities.formatDate(new Date(),CHECK_CONFIG.timeZone,'HH:mm:ss');
    const range=s.getRange(row,col,changes.length,1);
    range.setValues(changes.map(c=>[stamp+' · '+(c.checked?'☑ 완료':'☐ 해제')+' · '+CHECK_TASKS[c.task]]));
    range.setNotes(changes.map(c=>[JSON.stringify({task:c.task,requestId:payload.requestId})]));
    range.setWrap(true);
    SpreadsheetApp.flush();
    return state_(date,old.concat(changes.map(c=>({value:c.checked?'☑ 완료':'☐ 해제',meta:{task:c.task}}))));
  } finally { lock.releaseLock(); }
}

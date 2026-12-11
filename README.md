# 아이원 업무 매뉴얼

사이트: https://guest1005784-lgtm.github.io/20261211/

## 코드 구조

- `index.html`: 매뉴얼 본문과 체크리스트 마크업
- `styles/common.css`: 공통 테마·레이아웃·컴포넌트·모바일·인쇄 스타일
- `manual.js`: 다크 모드, 탭 전환, POS 사진 이동·확대, 인쇄 버튼
- `assets/images/`: HTML에서 분리한 원본 POS 화면 이미지
- `checklist-sync.js`: 체크리스트 화면 상태와 로그 저장 대기열
- `checklist-log-store.js`: 날짜별 로그 형식과 파일 읽기·추가 저장
- `scripts/update-asset-versions.cjs`: 파일 내용에 맞춰 CSS·JS·이미지 캐시 버전 갱신

본문은 HTML에서, 디자인은 공통 CSS에서 수정합니다. 파일을 수정한 뒤 아래 명령으로
HTML의 자산 버전을 갱신하면 GitHub Pages에서 이전 캐시를 계속 사용하는 문제를 줄일 수 있습니다.

```sh
node scripts/update-asset-versions.cjs
```

`.prettierrc.json`에 HTML·CSS·JavaScript의 공통 포맷 기준을 두었습니다.

근무자 매뉴얼과 체크리스트는 화면 폭 1100px 이상에서 본문을 최대 1440px로 넓혀
2열로 표시합니다. 더 작은 화면과 인쇄는 기존 1열 배치를 사용하며,
POS 매뉴얼의 본문 폭은 기존 1000px를 유지합니다.
근무자 매뉴얼의 단계는 1→2, 3→4처럼 가로 순서를 유지합니다.
왼쪽에 홀수 순서 카드, 오른쪽에 짝수 순서 카드를 독립적으로 쌓아
카드 높이가 달라도 행을 맞추기 위한 빈칸이 생기지 않게 합니다.

## PC 로그 저장

1. PC용 Chrome 또는 Edge에서 체크리스트를 엽니다.
2. `로그 저장 폴더 선택`을 누르고, 내 문서 안에 만든 전용 폴더를 선택하여 쓰기를 허용합니다.
3. 체크·해제할 때마다 선택 폴더의 `YYYY-MM-DD.log`에 기록을 추가합니다.
4. 날짜를 바꾸면 해당 날짜 파일의 마지막 체크 상태를 읽습니다. 지난 날짜는 사이트에서 조회만 합니다.

파일은 UTF-8 일반 텍스트입니다. 한국 시간 기준 일시, 완료/해제, 항목명, 항목 ID, 기록 ID를 한 줄에 저장합니다. 마지막 두 필드는 복원과 중복 방지에 필요하므로 유지하세요.

폴더 연결은 브라우저의 IndexedDB에 기억합니다. 브라우저 재실행 후 권한이 필요하면 `다시 연결`을 눌러 허용하세요. 브라우저 데이터를 삭제해도 실제 `.log` 파일은 남으며 같은 폴더를 다시 선택하면 읽을 수 있습니다.

미저장 요청은 파일 쓰기 전에 IndexedDB에 보관하며, 파일 스트림을 닫은 뒤에만 저장 완료로 처리합니다. 정상 저장 중에는 연속 체크할 수 있고, 모든 체크·해제 이벤트를 입력 순서대로 저장합니다. 쓰기 오류가 실제 발생하면 다른 체크를 중지하고 재시도를 안내합니다. 오류 중 브라우저 데이터를 삭제하지 마세요.

같은 브라우저 프로필에서는 편집 탭을 하나로 제한합니다. 다른 브라우저·프로필·프로그램에서 같은 로그를 동시에 수정하지 마세요. 폴더를 읽거나 편집할 수 있는 OS 계정은 로그도 수정할 수 있습니다. 웹사이트만으로 관리자 전용 파일 권한을 보장하지 않습니다.

로그는 서버로 보내지 않으며 다른 PC와 동기화하지 않습니다. 기존 GAS/시트와 기기별 localStorage 기록은 자동 이관하지 않습니다.

## 검사

```sh
node --check manual.js
node --check checklist-log-store.js
node --check checklist-sync.js
node scripts/update-asset-versions.cjs --check
node --test checklist-log-store.test.cjs checklist-sync.test.cjs
```

정적 HTML이므로 별도 빌드 과정은 없습니다. 배포는 `main` 브랜치를 사용하는 GitHub Pages입니다.

# 쿨메신저 관련 GitHub 저장소 참고 검토

후속 반영(2026-11-30): 별도 사용자 지시로 점검 CLI의 압축 본문·슬래시 시각 인식과 생성기 제목 식별자를 보완했다. 아래의 합성 "일치 0건" 재현은 구현 전 `25a86ad` 기준의 발견 기록이다. 현재는 제목으로 한정한 압축 후보를 해제하고 확인 불가/실패를 별도 보고한다. 실제 젠투 저장 형식으로 검증한 것은 아니며 최신 사용 범위와 종료 코드는 [검증 절차](gentoo-message-verification.md#33-점검-cli)를 따른다.

검토일: 2026-11-30. 사용자가 지정한 저장소 5개의 공개 기본 브랜치를 임시 폴더에 얕게 복제해 문서와 관련 소스를 정적으로 읽었다. 저장소의 코드와 EXE는 설치·빌드·실행하지 않았고 릴리스 파일은 내려받지 않았다. 아래의 **확인 사실**은 "그 저장소의 코드나 문서가 그렇게 다룬다"는 뜻이며 우리 학교 쿨메신저의 저장 방식을 확인한 것이 아니다. **적용 제안**은 구현 승인이나 범위 변경이 아니다.

관련 문서: [젠투 수신 검증 계획](gentoo-message-verification.md), [아키텍처의 젠투 연동](../../ARCHITECTURE.md#젠투-연동), [AGENTS.md](../../AGENTS.md).

## 핵심 판단

1. **실제 젠투 검증 전에 점검 CLI를 보완해야 할 가능성이 높다.** Hypercool은 본문이 압축 저장되는 경우를 처리한다. 합성 DB로 재현하니 압축 본문만 있는 행은 `inspect-test-message.mjs`가 "일치 없음"으로 보고했다. 이 상태로 실제 검증하면 메시지를 받았는데도 못 받은 것으로 판정할 수 있다.
2. **수신 시각 형식 단서가 현재 가정과 다르다.** 두 저장소의 문서·테스트가 `YYYY/MM/DD HH:MM:SS (요일)` 문자열을 쓴다. 점검 CLI는 이 형식의 시각 차이를 계산하지 못한다.
3. **답장·전달에 원문이 인용된다.** 인용문 때문에 점검 일치 행이 늘고, 머리말이 붙어 전달된 요청은 현재 분류에서 일반 메시지가 된다.
4. **`MessageKey`만으로 증분 수집하면 DB 교체·계정 전환에 취약하다.** 설계해 둔 DB 식별 + 키, 요청번호 + 확인값 조합을 유지할 근거다.
5. **여러 저장소의 접근 방식은 품의톡 규칙과 맞지 않는다.** 읽기 전용이 아닌 연결, DB·WAL·SHM 복사, 메시지 외부 전송, 메신저 창 자동 조작은 가져오지 않는다.

## 검토 기준점

| 저장소 | 확인 커밋 (main) | 마지막 커밋 | 구성 | 참고 가치 |
| --- | --- | --- | --- | --- |
| [banatic/Hypercool](https://github.com/banatic/Hypercool) | `144f33b15d6fab60ce1c980c33ef61661d696086` | 2026-11-03 | Tauri/Rust + React 일정 앱 | 높음: 본문 압축, WAL 감시, DB 후보 |
| [gssg100/CoolSuite](https://github.com/gssg100/CoolSuite) | `99ef5a2056b20abc346dc09b04a4bfd4297ae4f4` | 2026-10-02 | C# 유틸리티 3종 | 중간: 읽기 전용 열기, 증분 처리 |
| [arabi817/coolmessenger-todo](https://github.com/arabi817/coolmessenger-todo) | `20a3f63fa3408a72a5c28dc1893b9089d7a10d2e` | 2026-11-27 | Python 로컬 서버 + 할 일 창 | 중간: 컬럼·형식 설명, 인용 분리 |
| [dumvivimussperamus/coolmemo-calendar](https://github.com/dumvivimussperamus/coolmemo-calendar) | `6b99e09993c21b5694786046e6f684a00921a2a2` | 2026-10-14 | Python 일정 추출 | 중간: `mode=ro`, 후보 검토, 합성 경계 테스트 |
| [miynuees/cool-todo](https://github.com/miynuees/cool-todo) | `1d1ad4927be8c25b319744e479611d5fe5592c62` | 2026-11-17 | 소개 페이지와 설치 EXE | 낮음: 앱 소스 미공개 |

## DB 접근 방식 비교

| 대상 | 원본 접근 | 본문 | 새 메시지 판단 | 외부 전송 |
| --- | --- | --- | --- | --- |
| Hypercool | 원본을 `Connection::open`(읽기 전용 플래그 없음)으로 연다 | `MessageText`·`MessageBody`, 압축 해제 | `-wal` 변화 + `MessageKey` 증가 | Firebase 동기화, Claude·Codex 연동 |
| CoolSuite CoolNotifier | 원본을 `SQLITE_OPEN_READONLY`로 연다 | `MessageText` 평문 가정 | 1.5초 간격, 저장한 `MessageKey`보다 큰 행 | Telegram·Discord |
| coolmessenger-todo | `.udb`·`-wal`·`-shm`을 임시 폴더에 복사해 연다 | `MessageText` 평문 가정 | 본 파일·WAL 시각/크기, 최근 7일 | 선택한 경우 Claude |
| coolmemo-calendar | 원본을 `mode=ro`로 연다 | `MessageText`, 비면 `MessageBody`, 평문 가정 | 본 파일 수정 시각, 최근 N일 | 사용자가 등록할 때 Google Calendar |
| cool-todo | 소스 미공개 (소개 문구는 "읽기만") | 확인 불가 | 설정 간격 | 쪽지 본문을 Claude API로 전송한다고 안내 |

확인한 코드에서 `PRAGMA query_only`를 설정하는 곳은 찾지 못했다. CoolDownloader·CoolKeeper는 DB 대신 메신저 창의 컨트롤을 읽거나 누른다.

## 저장 형식 단서

실제 검증에서 확인할 **가설 목록**으로만 쓴다.

| 항목 | 저장소에서 확인한 내용 | 품의톡 현재 상태 |
| --- | --- | --- |
| 위치 | `%LOCALAPPDATA%\CoolMessenger\Memo\*.udb`. Hypercool은 `CoolMessenger` 아래를 4단계까지 찾고 다른 폴더·빈 `.udb`도 고려한다 | 기본 후보 경로만 안내하고 사용자가 지정한다. 유지 |
| 수신 테이블 | `tbl_recv`: `MessageKey`, `Title`, `MessageText`, `MessageBody`, `Sender`, `ReceiveDate`, `FilePath` | 기존 확인 컬럼과 일치 |
| 추가 컬럼 | `DeletedDate`(삭제분 제외에 사용), `IsUnRead`, `ReferenceList`. 보낸 쪽지는 `tbl_send` | `DeletedDate` 등은 검증 계획에 없다. `table_info` 결과로 확인 |
| 본문 압축 | 두 본문 컬럼의 BLOB은 Brotli. `MessageBody`가 `{COMP}`로 시작하면 base64 → zlib → UTF-16LE. `MessageBody`가 압축 값이면 그쪽을 우선 | 미반영 |
| 본문 서식 | HTML일 수 있다 | 계획은 한쪽 평문·한쪽 서식으로 가정 |
| 시각 | `2026/11/24 11:35:00 (화)` 형태 문자열 | `YYYY-MM-DD …` 또는 정수 가정 |
| 발신자 | `이름(아이디)` 형태. 계정 ID가 섞인다 | 표시·보관 정책 미확정 |
| 인용 | `…님이 보낸글 >>`, `…님의 보낸 메시지 전달 >>` 뒤에 이전 내용 | 미반영 |
| 저널 | WAL 모드라는 설명. 새 메시지는 `-wal` 변화로 감지 | C10에서 검증 예정 |

압축 근거: [압축 해제 함수](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/utils.rs#L24-L52), [컬럼 선택](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/commands/messages.rs#L125-L168), ["압축된 MessageText에는 LIKE가 매칭되지 않는다"는 주석](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/commands/messages.rs#L70). 다른 세 저장소는 평문으로 읽으므로 버전·메시지에 따라 다를 수 있다. 어느 조건에서 압축되는지는 확인하지 못했다.

시각·발신자·인용 근거: [컬럼 설명](https://github.com/arabi817/coolmessenger-todo/blob/20a3f63fa3408a72a5c28dc1893b9089d7a10d2e/%EC%A0%95%EB%A6%AC%EC%A7%80%EC%B9%A8_%ED%85%9C%ED%94%8C%EB%A6%BF.md#L23-L25), [합성 테스트의 인용 예](https://github.com/dumvivimussperamus/coolmemo-calendar/blob/6b99e09993c21b5694786046e6f684a00921a2a2/tests/test_extractor.py#L23-L25), [전달 표식 처리](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src/utils/dateUtils.ts#L86).

## 품의톡에 미치는 영향 (합성 재현)

2026-11-30에 현재 `main`(`25a86ad`)의 모듈을 합성 SQLite DB·합성 문자열로 실행했다. 압축 형식과 인용 표식은 위 저장소의 해석을 가정으로 사용했다. 실제 젠투 DB는 열지 않았다.

### 압축 본문과 점검 CLI

| 사례 | `MessageText` | `MessageBody` | `matchCount` |
| --- | --- | --- | --- |
| A | 평문 | 평문 | 1 |
| B | 평문 | `{COMP}` | 1 (`MessageBody`는 품의 아님으로 보고) |
| C | Brotli BLOB | `{COMP}` | **0** |
| D | Brotli BLOB | HTML(`<br>` 줄바꿈) | **0** |
| E | 빈 문자열 | `{COMP}` | **0** |
| F | NULL | Brotli BLOB | **0** |

원인: [`inspect-test-message.mjs`](../../scripts/gentoo/inspect-test-message.mjs)는 SQL `instr`로 요청번호 줄을 찾고 문자열 값만 다시 대조한다. 압축 값과 `<br>`로만 줄을 나눈 HTML은 걸리지 않는다.

재현 값의 생성 방법은 Node 내장 `node:zlib`이면 충분하다.

```js
const brotli = text => brotliCompressSync(Buffer.from(text, 'utf8'));            // BLOB
const comp = text => '{COMP}' + deflateSync(Buffer.from(text, 'utf16le')).toString('base64');
```

### 수신 시각

`ReceiveDate = '2026/11/30 09:00:00 (월)'`과 `--sent-at`을 주면 `differenceSeconds`가 `{"unrecognized": true}`다.

### 답장·전달 인용

합성 V1 메시지를 [`classifyReceivedMessages`](../../src/domain/approval/index.ts)에 `titleFallback: 'body-first-line'`로 넣었다.

| 입력 | 결과 |
| --- | --- |
| 원본 | `new` |
| 답장 머리글 + 인용된 원문, 제목 없음 | `not-purchase` |
| 같은 본문, 제목이 `(품의) …` | `review` (`body-not-purchase`) |
| 전달 머리말 + 원문, 제목 없음 | `not-purchase` |
| 원문 뒤에 인사말 추가 | `review` (`unrecognized-line`) |

원본 1건과 인용 답장 1건이 든 합성 DB에서 점검 CLI는 `matchCount: 2`를 보고했다. 인용 답장이 접수되지 않는 점은 안전하지만, **전달받은 실제 요청이 조용히 빠질 수 있다.** 실제 답장·전달이 제목과 본문을 어떻게 저장하는지는 모른다.

## 저장소별 검토

### 1. Hypercool

**확인 사실:** 쿨메신저 메시지와 K-에듀파인 공문을 일정으로 정리하는 Tauri 앱이다. [`-wal` 변화 감시](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/setup/udb_watcher.rs#L25-L90) 뒤 `MAX(MessageKey)`가 늘었는지 보고, 자체 검색 DB에 [저장한 키보다 큰 행](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/search_db.rs#L250-L395)을 옮긴다. 검색 DB는 원본의 파생 캐시로 보고 스키마 버전이 낮으면 버리고 다시 만든다. [DB 후보 목록](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/commands/system.rs#L155-L212)을 보여 주고 사용자가 고른다.

**참고:** 압축 해제 규칙, 본 파일이 아니라 WAL 변화를 보는 점, 원본과 파생 저장소의 분리, 여러 `.udb` 후보를 사람이 고르는 흐름.

**주의·제외:**

- 원본 `.udb`를 [읽기 전용 지정 없이](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/src/commands/messages.rs#L8-L35) 연다. 확인한 조회문은 SELECT지만 품의톡은 `mode=ro` + `query_only=ON`을 유지한다.
- DB 경로를 바꿀 때 증분 기준 키를 초기화하는 코드를 찾지 못했다.
- 데스크톱 화면은 메시지 HTML을 [정화 없이 삽입](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src/components/MessageContent.tsx#L22-L25)하고 [CSP가 `null`](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-tauri/tauri.conf.json#L25)이다. 함께 있는 웹 앱은 [본문을 신뢰할 수 없는 HTML로 보고 정화](https://github.com/banatic/Hypercool/blob/144f33b15d6fab60ce1c980c33ef61661d696086/src-firebase-app/src/utils/sanitize.ts)한다. 품의톡은 HTML을 실행·렌더링하지 않는 원칙을 유지한다.
- 메시지 Firebase 동기화, 외부 AI 연동, 공문 감시, 일정·학교 위젯, 첨부 자동 처리는 범위 밖이다.

### 2. CoolSuite

**확인 사실:** CoolNotifier는 Windows 내장 SQLite로 원본을 [읽기 전용으로 열고](https://github.com/gssg100/CoolSuite/blob/99ef5a2056b20abc346dc09b04a4bfd4297ae4f4/CoolNotifier/CoolNotifier.cs#L1111-L1190) 3초 대기 시간을 둔다. 처음에는 현재 최대 키를 기준으로 삼아 과거 메시지를 보내지 않는다. 전송에 성공해야 기준 키를 전진시키고 실패하면 멈췄다가 다시 시도한다. CoolDownloader는 파일명·발신자·일시의 해시로 같은 첨부 알림을 구분한다.

**참고:** "처리 성공 뒤에만 이력 확정"은 품의톡의 접수 규칙(IN-05)과 같은 방향이다. 첫 실행 때 과거분 처리 범위를 정해야 한다는 점도 접수 설계 질문이다.

**주의·제외:**

- 기준 키에 DB 식별이 없어 계정 전환·DB 교체 때 누락이나 대량 재처리가 생길 수 있다(코드 구조에서의 추론). 방해금지·필터로 건너뛴 메시지도 처리한 것으로 전진한다.
- 외부 전송의 기본 형식이 본문 전체이며, 로그에 [발신자·제목](https://github.com/gssg100/CoolSuite/blob/99ef5a2056b20abc346dc09b04a4bfd4297ae4f4/CoolNotifier/CoolNotifier.cs#L1215)을 남기고 토큰을 평문 설정 파일에 둔다.
- CoolDownloader·CoolKeeper는 [창 컨트롤 번호](https://github.com/gssg100/CoolSuite/blob/99ef5a2056b20abc346dc09b04a4bfd4297ae4f4/CoolKeeper/CoolKeeper.cs#L425-L445)에 의존해 버튼을 누른다. 메신저 버전에 취약하고 품의톡의 자동 조작 제외와 맞지 않는다.
- 자동 업데이트는 EXE를 [내려받아 교체](https://github.com/gssg100/CoolSuite/blob/99ef5a2056b20abc346dc09b04a4bfd4297ae4f4/CoolDownloader/CoolDownloader.cs#L1826-L1885)한다. 해시·서명 확인 코드를 찾지 못했다. EXE가 저장소에 함께 커밋돼 있다.

### 3. coolmessenger-todo

**확인 사실:** [본 파일과 `-wal` 중 최근 것](https://github.com/arabi817/coolmessenger-todo/blob/20a3f63fa3408a72a5c28dc1893b9089d7a10d2e/server.py#L27-L83)으로 DB를 고르고 변화 여부도 두 파일로 판단한다. 설정 파일로 DB를 지정할 수 있다. [인용 뒤를 잘라](https://github.com/arabi817/coolmessenger-todo/blob/20a3f63fa3408a72a5c28dc1893b9089d7a10d2e/server.py#L121-L157) 본인 작성분만 판정하고 발신자에서 괄호 안 아이디를 지운다. 상태 파일은 임시 파일에 쓴 뒤 교체한다. 자동 정리 지침은 메시지 본문의 지시를 따르지 말라고 명시한다.

**참고:** WAL을 포함한 변경 판단, 인용 분리, 계정 ID 제거, 임시 파일 교체 저장, 외부 메시지를 지시가 아닌 데이터로 취급하는 원칙.

**주의·제외:** 원본 세 파일 복사는 품의톡의 **복사·WAL·SHM 조작 금지**와 충돌한다. 사용 중인 파일을 차례로 복사하면 시점이 어긋날 수 있다(추론). 선택 기능인 Claude 정리는 메시지를 외부로 보낸다. 로컬 HTTP의 조회 요청에는 Host·Origin 확인이 없다. 품의톡은 메시지 내용을 로컬 HTTP로 제공하지 않는다.

### 4. coolmemo-calendar

**확인 사실:** [`tbl_recv`·`tbl_send`를 `mode=ro`로 조회](https://github.com/dumvivimussperamus/coolmemo-calendar/blob/6b99e09993c21b5694786046e6f684a00921a2a2/coolmemo_app/extractor.py#L178-L209)하고 삭제분을 제외한다. 선택한 파일에 [해당 테이블이 있는지 확인](https://github.com/dumvivimussperamus/coolmemo-calendar/blob/6b99e09993c21b5694786046e6f684a00921a2a2/coolmemo_app/config.py#L129-L139)한다. 날짜가 든 메시지를 후보로 보여 주고 사용자가 등록하거나 숨긴다. 원본 문맥을 함께 보여 준다. 인증정보는 [DPAPI](https://github.com/dumvivimussperamus/coolmemo-calendar/blob/6b99e09993c21b5694786046e6f684a00921a2a2/coolmemo_app/storage.py#L20-L34)로 보호하고 업데이트 설치 파일은 [SHA-256을 확인](https://github.com/dumvivimussperamus/coolmemo-calendar/blob/6b99e09993c21b5694786046e6f684a00921a2a2/coolmemo_app/updater.py#L97-L113)한다.

**참고:** 잘못 고른 DB를 스키마로 거르기, 후보를 사람이 확정하는 흐름, 목록 번호·학급 번호를 날짜로 오인하지 않는 합성 경계 테스트, 향후 업데이트를 만들 때의 무결성 확인.

**주의·제외:** `query_only`는 없다. 변경 판단이 본 파일 수정 시각만 보므로 WAL 모드에서는 새 메시지 반영이 늦을 수 있다(추론, 미실행). 자동 탐색 범위가 문서·다운로드·고정 디스크까지 넓다. 메시지 후보를 돌려주는 [로컬 조회 API](https://github.com/dumvivimussperamus/coolmemo-calendar/blob/6b99e09993c21b5694786046e6f684a00921a2a2/coolmemo_app/server.py#L151-L181)에는 토큰 확인이 없다. Google 전송은 범위 밖이다.

### 5. cool-todo

**확인 사실:** 저장소에는 [소개 페이지](https://github.com/miynuees/cool-todo/blob/1d1ad4927be8c25b319744e479611d5fe5592c62/index.html), 이미지, 버전 파일, 설치 EXE만 있다. 소개 문구는 쪽지함을 읽기만 하고, 쪽지 본문을 사용자의 API 키로 Claude에 보내며, 쪽지함을 찾지 못하면 붙여넣기를 안내한다고 설명한다.

**참고:** DB를 읽지 못하는 PC를 위한 수동 붙여넣기 대안. PRD의 "수동 붙여넣기 접수를 먼저 제공할지" 결정에 참고할 수 있다.

**제약:** 앱 소스가 없어 접근 방식·보안 설명을 확인할 수 없다. EXE는 실행·분석하지 않았다. 외부 AI 전송은 도입하지 않는다.

## 적용 순서 제안

| 순서 | 작업 후보 | 착수 조건·완료 판단 |
| --- | --- | --- |
| 1 | 점검 CLI의 압축 본문 대응 | 실제 젠투 검증 전. 위 A~F 합성 DB의 기대값을 먼저 작성. 아래 "조회 범위 결정" 필요 |
| 2 | 점검 CLI의 `YYYY/MM/DD HH:MM:SS (요일)` 시각 인식 | 합성 문자열로 확인. 시간대는 실제 발신 시각과 대조 |
| 3 | 검증 계획에 답장·전달 케이스 추가 | 사람이 테스트 요청에 답장·전달해 제목·본문·키를 확인. 전달 요청의 접수 여부를 결정 |
| 4 | 검증 계획에 `DeletedDate`, 본문 컬럼의 저장 타입, `-wal` 반영 항목 추가 | 형식·타입만 기록. 원문·계정 원값은 남기지 않음 |
| 5 | 접수 설계: DB 식별이 바뀌면 증분 기준 재검토, 첫 접수의 과거분 범위 | 기존 K1~K3 비교 뒤 `DECISIONS.md`에 확정 |
| 6 | 접수 화면: 발신자의 계정 ID 제거·보관 정책, 본문은 텍스트로만 표시, 압축 해제 크기 상한 | 개인정보 정책 확정 후 합성 테스트 |

### 조회 범위 결정이 필요한 이유

현재 절차는 "테스트 요청번호가 든 행만 조회"한다. 본문이 압축돼 있으면 SQL로 요청번호를 찾을 수 없어, 압축을 풀려면 먼저 어떤 행을 읽을지 정해야 한다.

- **제목으로 한정(우선 검토):** 테스트 메시지의 구매 목적(첫 줄)이나 별도 제목에 `TEST-PT4-…` 식별자를 넣고 `Title`이 일치하는 행만 읽어 메모리에서 압축을 푼 뒤 요청번호 줄을 대조한다. 일반 대화를 읽지 않는다. `Title`이 평문이고 자동 저장된다는 것은 미검증이며, 현재 합성 메시지의 첫 줄에는 식별자가 없다.
- 일반 행의 본문을 넓게 읽어 풀어 보는 방식은 일반 메시지 제외 원칙에 어긋나므로 제안하지 않는다.

운영 수집도 같은 문제를 가진다. 제목 필터로 대상 행을 좁힌 뒤 해석하는 현재 아키텍처가 유효한지 실제 검증에서 `Title` 저장 방식을 먼저 확인해야 한다.

## 후속 구현 전에 사용할 합성 입력과 기대 결과

이번 작업에서는 저장소의 테스트를 추가하지 않았다.

| ID | 합성 입력·조작 | 기대 결과 |
| --- | --- | --- |
| CM-01 | 위 A~F 형식에 같은 V1 테스트 메시지 | 제목으로 한정한 행에서 형식과 무관하게 일치 1건. 보고에 압축 종류만 표시하고 원문 없음 |
| CM-02 | 손상된 Brotli, 잘못된 base64, 홀수 길이 UTF-16, 상한을 넘는 압축 해제 결과 | 오류 종류를 보고하고 중단·검토. 다른 컬럼 값을 근거 없이 정상 본문으로 대체하지 않음 |
| CM-03 | `2026/11/30 09:00:00 (월)`, 형식이 다른 문자열 | 앞은 차이(초) 계산, 뒤는 `unrecognized`. 원값 출력 없음 |
| CM-04 | 원본 1건 + 인용 답장·전달 | 원본과 인용을 구분해 보고. 인용만으로 새 요청을 확정하지 않음. 전달 요청 처리 결과는 결정한 규칙과 일치 |
| CM-05 | 삭제 표시 행, 같은 키를 가진 다른 DB 식별 | 삭제분 처리 규칙 준수. 다른 DB의 같은 키를 중복으로 버리지 않음 |
| CM-06 | `<script>`·이벤트 속성·외부 이미지가 든 HTML 본문 | 실행·네트워크 요청 없음. 텍스트로만 표시 |

## 적용하지 않는 것

원본 DB의 읽기·쓰기 연결, DB·WAL·SHM 복사나 조작, 일반 메시지 전체 색인, 외부 AI·메신저·클라우드 전송, 메시지를 돌려주는 로컬 HTTP 서버, 메신저 창 자동 클릭·상태 변경·첨부 자동 저장, 본문 HTML 렌더링, 무결성 확인 없는 자동 업데이트, 광범위한 DB 자동 탐색.

## 코드 재사용 조건

확인한 커밋의 다섯 저장소에서 LICENSE 계열 파일을 찾지 못했고 GitHub 라이선스 메타데이터도 없었다. 명시적 허가가 확인되지 않아 **코드·이미지·실행 파일을 복사하거나 배포하지 않는다.** 설계 참고와 독립 구현만 한다. 이번에는 소스를 품의톡에 옮기지 않았고 패키지를 설치하지 않았다.

## 검증과 미확정

- 방법: 커밋 해시 확인, 문서·관련 소스 정적 읽기, 품의톡의 점검 CLI·수신 분류에 대한 합성 재현. 전체 코드 감사나 보안 인증이 아니다. 위 저장소의 기능이 실제로 동작하는지는 확인하지 않았다.
- 기존 `tests/scripts/gentoo/inspect-test-message.test.mjs` 8개는 이번에 통과했다. 이 테스트에는 압축 본문 사례가 없다. 전체 테스트·빌드는 실행하지 않았다.
- 복제본에 포함된 EXE는 실행하지 않았고 조사 후 임시 복제본을 삭제했다. 재현 스크립트는 세션 임시 폴더에만 있으며 보존이 필요하면 위 표를 바탕으로 정식 테스트로 작성한다.
- 하지 않은 것: 실제 젠투 DB 접근, 메시지 송수신, 학교 자료·계정 사용, 외부 서비스 호출.
- 미확정: 학교에서 쓰는 쿨메신저 버전의 압축 여부와 조건, `Title`의 저장 방식, 시각의 시간대, 답장·전달의 저장 형태, DB 교체 시 키, `mode=ro`에서의 WAL 반영.
- 이 검토로 `ROADMAP.md`·`project_context.md`·검증 계획·코드는 수정하지 않았다. 반영 여부와 담당은 PT_main이 정한다.

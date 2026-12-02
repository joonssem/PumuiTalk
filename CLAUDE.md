# Claude Code 작업 인수인계

공통 프로젝트 규칙은 [AGENTS.md](AGENTS.md)를 따릅니다. 현재 상태는 [project_context.md](project_context.md), 구현 계약은 [파서 인터페이스](docs/parser-specifications/interface.md)에 있습니다.

## 현재 담당 (2026-12-02 사용자 안내)

2026-12-02 종료: 사용자 지시로 오늘 작업을 마쳤다. PT_main(w5:p3)이 결함 수정·GitHub Pages Actions 배포 전환·문서 웹 배포 기준 갱신·구조 정리 일부·실사용 점검 체크리스트(`docs/field-checklist.md`)를 main에 커밋·푸시했고, PT_design(w5:p7)은 실제 배포 주소 합성 검증 4차례(결함 0건, 경미 1건은 수정)를 마치고 대기한다. 테스트 465개 통과·빌드·배포 성공. 실제 쿨메신저 메시지·학교 PC·실제 배율/IME·장바구니 링크 대응은 미검증이며 다음은 체크리스트에 따른 사용자 실사용 점검이다. 새 지시 전에는 다음 단계에 착수하지 않는다. 아래는 이전 기록이다.

## 이전 담당 (2026-11-30 사용자 안내)

최신 종료 지시: 이번 UI 수정·쿨메신저 참고 조사·점검 CLI 보완을 마무리한 뒤 PT_main이 커밋·푸시하고 더 진행하지 않는다. PT_design(w5:p7)은 검증·조사·점검 CLI 작업을 마쳐 idle이며, PT_main(w5:p3)은 검토·최종 기록·커밋을 담당한다. 최종 테스트 440개 통과·빌드 성공, UI 결함 5건 세 폭 재검증 통과. 실제 젠투 DB·송수신·실제 HTML은 미검증이다. 이후 새 지시 전에는 다음 단계에 착수하지 않는다. 아래는 분담 시작 당시와 이전 작업 기록이다.

2026-11-30 갱신: 사용자 지시로 남은 단계의 진행·분담을 재개했다. PT_main(w5:p3)이 main 통합·구현·문서를 맡고, PT_design(Claude Sonnet, w5:p7)은 구매 요청의 합성 브라우저 검증을 읽기 전용으로 진행한다. 첫 배정에서는 파일 수정·커밋·push를 하지 않고 발견 결함과 재현/기대 결과를 보고한다. PT_main은 `src/clipboard/link-proposals.ts`와 대응 테스트로 실제 HTML 확인 전의 링크 제안 계약을 준비한다. 학교 자료·계정·원본 DB는 검증에 사용하지 않는다. 아래 문단은 이전 작업 기록이다.

herdr의 `pt_main`(w5:p3)이 주 작업·통합을 진행한다. `pt_design`(Claude Sonnet, w5:p7)은 사용자 지시로 브라우저 검증과 화면 오류 4건 수정을 마쳤고 PT_main이 검토·수용했다. 최신 검증은 415개 통과·빌드 성공, 헤드리스 1280/390/320px 재검증이다. PT_design은 대기한다. 실제 창·스크린리더·터치·배율·OS 클립보드는 미검증이다. PT_main의 링크 정규화 함수는 합성 검증 준비이며 실제 입력에 미연결이다. 품의 관리 변경·상품 자동 연결 확장·커밋은 배정하지 않았다. 아래 담당·분담은 과거 기록이다.

## 이전 담당 (2026-11-24부터)

PT_claude가 담당자로서 파서·도메인·통합·저장소·문서를 맡고, PT_design이 화면을 맡습니다. 2026-11-25 작업 계획은 [백로그](BACKLOG.md)에 있습니다. 아래 Phase 1 분담표와 보고 절차의 PT_codex·PT_terra 항목은 당시 기록입니다.

## Phase 1 병행 개발

| 담당 | 작업 | 주 수정 경로 |
| --- | --- | --- |
| PT_codex | 작업 배정·검토, 공통 타입·전처리, 금액·배송 검증 및 통합 | `src/parsers/types.ts`, `src/parsers/normalize.ts`, `src/parsers/index.ts`, `src/domain`, 공유 문서와 관련 테스트 |
| PT_terra | 아이스크림몰·YES24 파서 및 합성 테스트 | `src/parsers/iscreammall.ts`, `src/parsers/yes24.ts`, 같은 이름의 파서 테스트 |
| PT_claude | 쇼핑몰 자동 판별과 G마켓·11번가 파서 | `src/parsers/detectShop.ts`, `src/parsers/gmarket.ts`, `src/parsers/elevenst.ts`, 같은 이름의 파서 테스트 |

Claude Code에서 `detectShop(input: NormalizedInput): Detection`부터 구현합니다. 도메인과 고유 문구를 점수로 비교하고 미지원·낮은 신뢰도·혼합 입력을 테스트합니다. 다음으로 `ShopParser` 계약에 맞춰 G마켓, 11번가를 구현합니다. 업체 소계 불일치나 주문합계 0원은 경고로 남기고 품목을 유지합니다. 상품 광고, 반복 상품명, 복수 수량 금액, 묶음배송은 합성 테스트로 다룹니다.

- 공유 작업 폴더에서는 위 담당 경로를 편집하고 시작 전 `git status --short`로 최근 변경을 확인합니다. 공통 계약이나 패키지 설정 변경은 먼저 작업 기록으로 공유하고 Codex가 통합합니다.
- 파서 진입점은 공통 모듈에서 통합할 예정입니다. 쇼핑몰 모듈은 `ShopParser`를 구현한 named export `gmarketParser`, `iscreammallParser`, `elevenstParser`, `yes24Parser`를 제공합니다.
- `npm test`로 검증합니다. 테스트 입력은 합성이라고 명시합니다. 실제 원본 4종의 행·금액 검증은 제공 이후 수행합니다.
- 완료 시 수정 경로, 실행한 테스트와 결과, 해석이 남은 입력 패턴을 공유합니다.

각 에이전트는 담당 작업이 끝나면 해당 세션에서 수정 파일, 검증 결과, 미확정 사항을 보고하고 PT_codex의 다음 지시를 기다립니다. PT_codex가 보고와 변경 파일을 확인한 뒤 통합 여부와 다음 작업을 결정합니다.

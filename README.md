# 품의톡 (PumuiTalk)

학교 물품 구매·품의 업무 도우미  
장바구니에서 품의까지, 간편하게.

교직원이 복사한 장바구니를 정리해 쿨메신저로 전달하고, 담당자가 수신 요청을 검토해 Excel 품의 자료를 준비하는 웹앱입니다.

## 사용하기

주소: <https://joonssem.github.io/PumuiTalk/>

설치 없이 브라우저에서 엽니다. 서버가 없는 정적 페이지라 입력한 자료는 외부로 전송되지 않습니다. 이 브라우저에는 구매 요청 초안과 품의 관리의 처리 완료 상태만 저장됩니다. 품의 관리에 붙여넣은 메시지 목록과 내보내기 선택은 새로고침하면 사라지므로 '작업 파일 저장'으로 보관합니다.

**구매를 요청하는 교직원**

1. 쇼핑몰 장바구니에서 살 것만 체크하고 Ctrl+A, Ctrl+C로 복사해 '구매 요청'에 Ctrl+V로 붙여넣습니다. 다른 쇼핑몰도 이어서 붙여넣고 '다 담았어요'를 누릅니다.
2. 품목을 확인하고 담은 뒤 예산·금액·배송비를 확인합니다. 확인하기 어려운 값은 담당자에게 맡길 수 있습니다.
3. '품의 메시지 복사'를 눌러 복사한 내용을 쿨메신저로 담당자에게 보냅니다. 보내는 것은 사람이 직접 합니다.

**품의를 준비하는 담당자**

1. 자기 PC의 '품의 관리'에서 쿨메신저로 받은 '(품의)'로 시작하는 메시지를 붙여넣고 '목록에 추가'를 눌러 접수한 뒤 품목을 검토합니다.
2. '작업 파일 저장'으로 JSON 작업 파일을 내려받아 휴대용 저장장치로 옮깁니다.
3. 행정실 PC에서 같은 주소를 열고 '작업 파일 열기'로 이어서 진행합니다. 각 품목의 '상품 링크 열기'로 구매하고, 품목을 선택한 뒤 '에듀파인 품목내역 Excel 저장'과 '기안문 본문 복사'로 에듀파인 입력 자료를 만듭니다. 표 복사와 일반 Excel 저장은 '기타 내보내기'를 펼치면 있습니다.
4. 공용 PC에서는 끝난 뒤 '이 브라우저 기록 비우기'를 누르고, 다운로드 폴더의 작업 파일(.json)과 내보낸 Excel(.xlsx) 사본도 지웁니다. 구매 요청 초안은 이 버튼으로 지워지지 않으므로, 공용 PC에서 작성했다면 구매 요청의 '새 요청'으로 목록을 비웁니다. 예산 목록은 '새 요청'을 눌러도 남습니다.

작업 파일에는 받은 메시지 원문이 들어 있으므로 학교 저장장치에만 보관합니다.

학교 PC에서 처음 점검할 때는 [실사용 점검 체크리스트](docs/field-checklist.md)를 따릅니다.

## 개발

`main`에 푸시하면 GitHub Actions가 `npm test`와 `npm run build`를 통과한 결과물(`dist`)만 위 주소에 게시합니다([워크플로](.github/workflows/deploy-pages.yml)).

로컬 구매 요청 화면을 실행하려면 프로젝트 폴더에서 `npm install` 후 `npm run dev`를 실행하고 브라우저에서 `http://127.0.0.1:5173`을 엽니다. `npm test`로 테스트를 실행하고 `npm run build`로 타입과 빌드를 확인합니다.

- [요구사항](PRD.md) · [아키텍처](ARCHITECTURE.md) · [기술 환경](TECH_STACK.md)
- [확정 사항](DECISIONS.md) · [개발 로드맵](ROADMAP.md) · [백로그](BACKLOG.md)
- [파서 인터페이스](docs/parser-specifications/interface.md) · [이어받기](project_context.md)
- [GitHub 5개 저장소 참고 검토](docs/research/github-reference-review.md)
- [남은 작업 순서와 담당](docs/research/remaining-work-sequence.md)
- [구매 요청 화면 검증·수정](docs/research/purchase-ui-verification-2026-11-30.md) · [쿨메신저 저장소 참고 검토](docs/research/coolmessenger-reference-review.md)

- [Codex·Claude Code 업무 분담](CLAUDE.md)

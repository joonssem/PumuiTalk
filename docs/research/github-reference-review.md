# GitHub 5개 저장소의 품의톡 참고 검토

검토일: 2026-11-30. 공개 기본 브랜치의 문서·관련 코드·테스트를 정적으로 읽고 품의톡의 현재 구현과 비교했다. 아래의 **확인 사실**과 **품의톡 적용 제안**을 구분한다. 제안은 구현 승인이나 기능 도입 결정이 아니다.

## 핵심 판단

| 저장소 | 참고 가치 | 추려낸 내용 | 현재 판단 |
| --- | --- | --- | --- |
| [smartku](https://github.com/johunsang/smartku) | 높음 | 자체 저장소 복구, 요구사항-테스트 대응, 정확한 상품 식별, 변경 미리보기 | 기존 링크 검증·향후 파일 저장 설계에 참고 |
| [coupang-mcp](https://github.com/uju777/coupang-mcp) | 제한적 | 참고 가격 안내, 가격 출처 구분, 외부 서비스 장애의 영향 | 가격 표시 원칙만 참고. 원격 MCP·검색·가격 대체 도입은 보류 |
| [coupang-product-extractor](https://github.com/ksm1569/coupang-product-extractor) | 중간 | 사용자 동작으로 추출→구조화→복사하는 흐름, DOM 의존 파싱의 한계 | 기존 붙여넣기·검토 흐름의 설계 자료. 확장 프로그램 도입은 보류 |
| [han-auto](https://github.com/maenjh/han-auto) | 높음 | 데이터와 양식 분리, 필드 사전 검사, 결과 파일 내부 검증과 실제 표시 검증 구분 | 현재 XLSX·TSV 출력 설계에 참고. HWP/HWPX는 후속 후보 |
| [react-shopping-cart](https://github.com/woowacourse/react-shopping-cart) | 중간 | 원본/파생 상태 구분, 단일 책임, 사용자 관점 UI 테스트 | 코드보다 PR 리뷰 기준을 참고. 완성된 장바구니 구현은 아님 |

가장 먼저 참고할 것은 **상품 링크의 정확한 대응**, **출력 데이터와 양식 분리**, **파생 상태의 중복 방지**다. 외부 검색·가격 수집·자동 문서 작성보다 현재의 붙여넣기→검토→메시지→담당자 출력 흐름을 완성하는 데 사용한다.

## 검토 기준점

`git ls-remote ... HEAD`로 다음 커밋을 확인했다. 저장소별 파일 링크는 이 커밋으로 고정했다. 기본 브랜치 이외의 과거 브랜치·학생 제출물·포크 전체를 검토한 것은 아니다.

| 저장소 | 기본 브랜치 | 확인 커밋 |
| --- | --- | --- |
| johunsang/smartku | main | `b65104d6864346d1ba7865c5d5a3ba685e478ee7` |
| uju777/coupang-mcp | main | `0886deaca18dbf1b424017e1bb16cb78e437dcb9` |
| ksm1569/coupang-product-extractor | main | `9fe933cc3d5f35de34a5b61c65b01c0b8a479ec5` |
| maenjh/han-auto | master | `f7a55501902f4e1b560490c875a25d7708b405c9` |
| woowacourse/react-shopping-cart | main | `d638ca538cc7556e7abc9263f1ad9c8e49f22ea2` |

## 1. smartku — 저장·복구와 식별자 검증

**확인 사실:** Tauri 2/Rust/SQLite 기반 판매자 관리 앱이다. 자기 DB의 스키마 버전과 변경 전 백업을 관리한다. 테스트 인벤토리는 요구사항·검증 종류·테스트를 연결한다. 저자의 실계정 검증 기록에는 검색 첫 결과를 채택해 다른 상품을 조작한 결함과 식별자 대조 방식의 수정이 있다. 관련 코드는 [db.rs](https://github.com/johunsang/smartku/blob/b65104d6864346d1ba7865c5d5a3ba685e478ee7/src-tauri/src/db.rs), 사례는 [테스트 인벤토리](https://github.com/johunsang/smartku/blob/b65104d6864346d1ba7865c5d5a3ba685e478ee7/docs/unit-test-inventory.md)에 있다.

**품의톡 적용 제안:**

- HTML 링크 대응은 첫 후보·행 순서·이름 유사성만으로 결정하지 않는다. 상품 ID 등 일치 근거가 부족하면 미확인으로 남긴다.
- 자체 JSON 저장소의 버전 변환 전 보존·실패 시 복구를 검증한다. 기존 초안의 버전·손상·미래 버전 판별을 다시 만들지 않는다.
- PRD 요구사항에 테스트 파일과 실제 환경 확인 상태를 연결한다. 합성 테스트 성공을 젠투·Excel·Windows 배포 검증 완료로 확대하지 않는다.

**현재 코드와 접점:** `src/clipboard/product-links.ts`, `src/storage/purchase-draft.ts`, `PRD.md`. 링크 정규화는 이미 합성 기반으로 준비됐고 실제 품목 대응은 남아 있다.

**적용 제외:** 판매자 API·클라우드·AI·판매 변경 자동화. 자기 DB를 쓰고 복구하는 코드는 젠투 원본 접근에 사용할 수 없다. 젠투에는 사용자 지정 읽기 전용 URI와 `query_only=ON`, 원본·WAL·SHM 무조작 규칙을 유지한다. 상세 근거와 파일 권한 설정 검토는 [기존 스마트쿠 검토](smartku-reference-review.md)에 있다.

## 2. coupang-mcp — 가격 출처·확인 상태와 서비스 의존성

**확인 사실:** 공개 README에 서비스 점검 및 HTTP 503 안내가 있고, Netlify 함수도 503 점검 응답을 반환하도록 작성돼 있다. 배포 서버를 직접 호출해 가동 여부를 확인하지는 않았다. [README](https://github.com/uju777/coupang-mcp/blob/0886deaca18dbf1b424017e1bb16cb78e437dcb9/README.md) · [점검 응답 코드](https://github.com/uju777/coupang-mcp/blob/0886deaca18dbf1b424017e1bb16cb78e437dcb9/netlify/functions/coupang.js)

`http_server.py`에는 가격 참고 안내와 다나와 프록시 가격의 출처를 반환하는 코드가 있다. `client/server.py`는 기본적으로 원격 Netlify API에 검색어 등을 보내고, 루트 `server.py`는 쿠팡 API 키를 요구한다. 따라서 “사용자가 API 키를 입력하지 않는다”와 “외부 서버·인증 없이 로컬에서 처리한다”는 다른 의미다. [HTTP 서버](https://github.com/uju777/coupang-mcp/blob/0886deaca18dbf1b424017e1bb16cb78e437dcb9/http_server.py) · [원격 클라이언트](https://github.com/uju777/coupang-mcp/blob/0886deaca18dbf1b424017e1bb16cb78e437dcb9/client/server.py) · [직접 API 서버](https://github.com/uju777/coupang-mcp/blob/0886deaca18dbf1b424017e1bb16cb78e437dcb9/server.py)

**품의톡 적용 제안:**

- 표시 금액·출처·사람의 확인 상태를 분리하는 원칙을 참고한다. 검색 가격이 장바구니의 선택 옵션·쿠폰·수량·배송 조건과 같다고 가정하지 않는다.
- 원본에서 읽은 금액과 사람이 고친 금액을 조용히 대체하지 않는다. 확인 전 상태가 메시지·내보내기까지 유지되는지 검증한다.
- 외부 서비스가 점검 중이어도 로컬 붙여넣기·검토·출력은 계속 가능해야 한다는 설계 근거로 삼는다.

**현재 코드와 접점:** `src/parsers/types.ts`의 가격 출처·확인 필드, `src/domain/purchase/price-basis.ts`, `src/messenger/format.ts`, `src/export/approval-data.ts`. 기존 구분을 유지하는 참고이며 이번에 새 가격 수집 필드를 추가하지 않는다.

**적용 제외:** 원격 MCP 연결, 최저가 추천, 다나와 프록시 호출, 검색 결과 가격으로 장바구니 금액 대체, 제휴 단축 링크. 학교 업무 검색어·자료의 외부 전송을 만들지 않는다. 쿠팡 지원 재개 여부도 이 검토로 변경하지 않는다.

## 3. coupang-product-extractor — 구조화된 복사와 파싱 실패 처리

**확인 사실:** 상품 상세 페이지에서 이름·가격·이미지·설명·별점을 읽어 JSON으로 복사하는 버튼과 제휴 링크 생성 버튼이 있다. 상세 페이지의 긴 CSS 경로에 의존하며 장바구니의 복수 품목·주문 수량·배송 그룹을 읽는 구현은 아니다. [content.js](https://github.com/ksm1569/coupang-product-extractor/blob/9fe933cc3d5f35de34a5b61c65b01c0b8a479ec5/content.js)

확장 설정은 쿠팡 상품 상세 URL에 content script를 넣고 클립보드 쓰기와 API 호스트 접근을 선언한다. `.env.local`을 웹 접근 가능 리소스로 선언하고 background에서 API 키를 읽는 구성도 있다. 이 패턴은 품의톡의 인증정보 보관 방식으로 채택하지 않는다. 실제 키 존재·유출 여부를 조사한 것은 아니다. [manifest.json](https://github.com/ksm1569/coupang-product-extractor/blob/9fe933cc3d5f35de34a5b61c65b01c0b8a479ec5/manifest.json) · [background.js](https://github.com/ksm1569/coupang-product-extractor/blob/9fe933cc3d5f35de34a5b61c65b01c0b8a479ec5/background.js)

**품의톡 적용 제안:**

- 사용자 동작→추출→구조화→검토→복사의 단계 구분을 참고한다. 현재 품의톡에서는 사용자가 직접 붙여넣은 입력만 처리한다.
- 필수 값이 없으면 복사 동작 자체의 성공과 데이터 분석의 성공을 구분한다. 누락을 0원·수량 1로 보충하지 않는다.
- DOM 구조·클립보드 형식이 바뀌었을 때 실패를 드러내는 합성 사례를 확보한다. 화면 전체 경로에 의존하는 파서 도입보다 지원 쇼핑몰별 제한된 근거와 경고를 유지한다.
- 향후 구조화 입력이 필요해져도 기존 메시지 V1·초안 스키마와의 역할을 먼저 정한다. 별도의 JSON 형식을 즉시 추가하지 않는다.

**현재 코드와 접점:** `src/parsers/`, `src/clipboard/inspect.ts`, `src/clipboard/product-links.ts`, `src/pages/purchase-request/send/CopyResult.tsx`. 현재 HTML 링크 진단·메시지 복사 상태와 비교할 수 있다.

**적용 제외:** 브라우저 확장 설치·주입, 상시 감시, 제휴 API·이미지 수집·별점 수집. 상품 상세 가격을 선택 장바구니 금액으로 취급하지 않는다. 이 저장소의 버튼 복사 흐름은 구상 참고이며 현재 셀렉터가 실제 쿠팡에서 동작하는지는 미검증이다.

## 4. han-auto — 양식 매핑과 결과물 검증

**확인 사실:** 양식 설정의 필드 매핑을 로드·검증하고, HWPX 필드를 조회한 뒤 값을 채우는 구현이 있다. 요청한 필드가 양식에 없으면 저장 전에 오류를 내는 경로가 있다. [양식 설정 예시](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/configs/templates/default.yaml) · [설정 검증](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/src/han_auto/config.py) · [필드 처리](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/src/han_auto/hwpx_fields.py)

HWPX 패키지의 ZIP 메타데이터 보존과 수정 문단의 오래된 줄 배치 정보 제거 코드가 있다. 테스트는 필드 교체, 내부 표·문자 스타일, 예상과 다른 양식·필수 파트 누락 등을 검사한다. 파일 내부 구조 검사만으로 한컴에서의 실제 페이지 표시까지 입증하는 것은 아니다. [패키지 처리](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/src/han_auto/hwpx_package.py) · [필드 테스트](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/tests/test_hwpx_fields.py) · [출력 테스트](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/tests/test_hwpx_report.py)

**품의톡 적용 제안:**

- 공통 품목·검토 데이터를 유지하고 양식별 열 순서·표현·직렬화를 바깥에서 담당한다. 학교 양식에 맞추려고 내부의 URL·출처·확인 상태를 버리지 않는다.
- 출력 전에 필수 열·매핑·금액·배송비 합계를 검사하고, 지원하지 않는 양식을 임의 위치에 끼워 넣지 않는다.
- 생성 파일을 다시 읽어 숫자·문자열·링크·합계를 검사하는 검증과, 실제 Excel·한컴·학교 업무에서 열어 확인하는 검증을 분리한다.
- 이미 있는 `approval-data.ts`→XLSX/TSV 분리를 유지한다. 사용자가 제시한 8열 양식의 배송료·최종 총액·기존 표 관계를 먼저 확정한다.

**현재 코드와 접점:** `src/export/approval-data.ts`, `approval-xlsx.ts`, `approval-tsv.ts`, `item-table.ts`, `tests/export/`, `PRD.md`의 평소 업무 출력 양식.

**후속 후보와 제약:** HWPX 출력은 수요·양식이 확정된 뒤 별도 검토할 수 있다. 문서상 native HWPX 경로와 Windows/한컴 COM 경로가 나뉘고, HWP 변환에는 JDK·최초 다운로드 등이 필요하다. 외부 AI도 선택 기능이다. 현재 품의톡에 Python·Java·한컴 자동화·외부 AI·DLL 자동 탐색/등록·보안 설정 변경을 도입하지 않는다. `han-auto` 전체 실행이 항상 오프라인이라고 가정해서도 안 된다. [환경·기능 안내](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/README.md)

## 5. react-shopping-cart — 구현보다 리뷰 기준

**확인 사실:** 기본 브랜치의 `App.tsx`는 제목만 출력한다. 테스트는 제목 렌더링과 단순 참 검증 수준이다. 따라서 상품 선택·수량 변경·쿠폰·합계 계산이 구현된 완성 앱으로 참고할 수 없다. [App.tsx](https://github.com/woowacourse/react-shopping-cart/blob/d638ca538cc7556e7abc9263f1ad9c8e49f22ea2/src/App.tsx) · [렌더 테스트](https://github.com/woowacourse/react-shopping-cart/blob/d638ca538cc7556e7abc9263f1ad9c8e49f22ea2/test/r.test.tsx) · [단순 테스트](https://github.com/woowacourse/react-shopping-cart/blob/d638ca538cc7556e7abc9263f1ad9c8e49f22ea2/test/j.test.ts)

유용한 내용은 PR 템플릿에 있다. 원본과 파생 상태 구분, 계산값 중복 저장 방지, 컴포넌트·훅·유틸의 책임과 인터페이스, 테스트 가능한 순수 함수 설계를 리뷰 기준으로 제시한다. Jest/React Testing Library 설정도 있다. 이는 학습 목표·개발 환경이며 완성 기능의 근거는 아니다. [PR 템플릿](https://github.com/woowacourse/react-shopping-cart/blob/d638ca538cc7556e7abc9263f1ad9c8e49f22ea2/.github/pull_request_template.md) · [테스트 설정](https://github.com/woowacourse/react-shopping-cart/blob/d638ca538cc7556e7abc9263f1ad9c8e49f22ea2/jest.config.ts)

**품의톡 적용 제안:**

- 선택 품목·수량·예산·확인 근거를 원본 상태로 두고, 합계·건수·미확인 개수는 가능한 한 기존 계산 함수로 도출한다. 단, 원문 표시 금액·확인 당시 값·출력 이력처럼 별도 근거인 값은 단순 중복으로 지우지 않는다.
- 수량 변경·예산 분할·일부 선택·배송비 재확인에서 화면과 메시지·표가 같은 도메인 규칙을 쓰는지 리뷰한다.
- 기존 순수 함수·정적 마크업 검증이 놓치는 사용자 상호작용에 한해 DOM 테스트를 검토한다. 제목 출력 검사만으로 핵심 기능이 검증됐다고 보지 않는다.

**현재 코드와 접점:** `src/pages/purchase-request/model.ts`, `list-state.ts`, `status/`, `src/domain/budget/`, `src/domain/shipping/`, `src/messenger/`, 기존 화면 테스트.

**적용 제외:** 현재 React 19/Vite 7 프로젝트를 해당 템플릿의 React 18/Vite 5로 교체하거나 Jest·styled-components를 일괄 도입하지 않는다. 특정 상태관리 라이브러리 사용을 이 저장소가 입증한다고 해석하지 않는다. [패키지 구성](https://github.com/woowacourse/react-shopping-cart/blob/d638ca538cc7556e7abc9263f1ad9c8e49f22ea2/package.json)

## 적용 순서 제안

아래는 검토 결과의 우선순위이며 이번에 백로그의 구현 상태나 MVP 범위를 바꾸지는 않았다.

| 순서 | 작업 후보 | 참고 저장소 | 착수 조건·완료 판단 |
| --- | --- | --- | --- |
| 1 | 실제 HTML 링크 근거 확인과 잘못된 대응 차단 | smartku, extractor | 기존 다음 단계 유지. 사용자가 직접 복사한 자료로 상품 ID·링크 대응을 로컬 대조하고 불명확한 경우 미확인 유지 |
| 2 | 현재 8열 양식 요구 확정 후 출력 검증 보강 | han-auto | 배송료·최종 총액·기존 7열/20열 표 관계를 정한 뒤 미리보기·파일·실제 프로그램 결과 대조 |
| 3 | 요구사항-테스트-실환경 검증 대응표 | smartku | 새 테스트 개수 확대보다 기존 근거와 빈틈을 기록. 일반 메시지 제외·중복 접수·금액·배송비·출력 안전성 우선 |
| 4 | 상태·계산 책임 리뷰 | react-shopping-cart | 변경하는 흐름에서만 합계·선택·확인 상태의 갱신 누락을 점검. 대규모 리팩터링은 별도 근거 필요 |
| 5 | 자체 파일 저장의 버전·복구 | smartku | Tauri 파일 저장 단계에서 합성 파일과 일반 권한 Windows 환경으로 확인. 젠투에는 적용 금지 |
| 후속 | 학교 양식의 HWPX 출력 | han-auto | 실제 필요·양식·사용권·배포 의존성·한컴 표시 검증을 확인한 뒤 별도 범위 결정 |

## 후속 구현 전에 사용할 합성 재현 입력과 기대 결과

이번 작업에서는 아래 테스트를 추가하거나 실행하지 않았다. 해당 기능을 구현할 때 기대 결과를 먼저 고정한다. 실제 원본 대조는 Git 제외 로컬 자료로 별도 수행한다.

| ID | 합성 입력·조작 | 기대 결과 |
| --- | --- | --- |
| REF-01 | 상품 ID A인 행과 B 링크, 광고·중복·여러 후보가 섞인 HTML | A에 B를 배정하지 않음. 유효 후보만 남기고 대응 불가 표시. 원문 실행·네트워크 요청 없음 |
| REF-02 | 원본 가격 12,000원과 참고 검색 가격 9,900원, 서로 다른 옵션 | 원본 가격·옵션 보존. 참고값으로 확인 합계나 배송비를 자동 변경하지 않음 |
| REF-03 | 이름만 있고 가격·수량이 없는 복사 입력 | 누락 경고·미확인 상태. 0원·수량 1을 임의 생성하지 않음. 복사 성공을 데이터 확인 완료로 표시하지 않음 |
| REF-04 | 단가 3,000원·수량 2인 품목과 1,000원·수량 1인 품목, 같은 확인 배송비 2,500원 그룹 전체 선택 | 상품 7,000원·배송 2,500원·합계 9,500원. 표·메시지·내보내기가 일치하고 배송비는 한 번 반영 |
| REF-05 | REF-04에서 그룹 품목 일부 선택 또는 예산 분할 후 확인 근거가 달라짐 | 기존 배송 그룹·확인 무효화 규칙으로 재평가. 다른 품목 금액·분할 원본을 중복 합산하지 않음 |
| REF-06 | 필요한 출력 매핑 누락, 예상과 다른 양식, 긴 품명·여러 줄 옵션·수식 시작 문자 | 매핑 오류는 생성 전 안내. 문자열은 수식 실행 금지. 숫자·URL·행 수 보존을 파일 재읽기로 확인하고 줄바꿈·인쇄는 실제 프로그램에서 별도 확인 |
| REF-07 | 미래 버전 JSON·손상 JSON·파일 교체 실패·미리보기 취소 | 기존 자체 저장 자료 보존. 실패·취소를 성공 이력으로 남기지 않음. 젠투 원본에는 접근하지 않음 |
| REF-08 | 선택 변경→수량 변경→예산 분할→메시지 미리보기·출력 | 도메인 기준 합계·선택 건수·경고가 화면마다 일치. 오래된 파생 상태가 남지 않음 |

## 코드 재사용 조건

라이선스 파일·메타데이터의 확인 결과다. 공개 저장소라는 사실만으로 복사·배포 허용을 가정하지 않는다. 이번에는 소스·양식·이미지 복사나 패키지 설치를 하지 않았다.

| 저장소 | 확인 내용 | 재사용 판단 |
| --- | --- | --- |
| smartku | PolyForm Noncommercial 1.0.0. 교육기관 허용 조항 및 배포 시 라이선스·Required Notice 조건 | 사용·배포 형태에 맞는 조건 확인 후 판단. 일반적인 무제한 재사용으로 취급하지 않음 |
| coupang-mcp | MIT, 저작권·허가 고지 포함 조건 | 코드 재사용 시 고지 보존. API·외부 서비스의 이용 조건과 가동 상태는 별도 |
| coupang-product-extractor | 확인한 트리에 LICENSE 계열 파일 없음. API license 메타데이터도 없음 | 명시적 재사용 허가 미확인. 설계 참고와 독립 구현을 기본으로 함 |
| han-auto | 확인한 트리에 LICENSE 계열 파일 없고 `pyproject.toml`에 license 선언 없음 | 코드·내장 양식의 사용권을 별도로 확인해야 함. 원본 양식의 출처 표시는 재배포 허가 입증과 다름 |
| react-shopping-cart | 확인한 트리에 LICENSE 계열 파일 없음. API license 메타데이터도 없음 | 학습·리뷰 기준 참고. 코드 복사·배포 허가를 추정하지 않음 |

[smartku 라이선스](https://github.com/johunsang/smartku/blob/b65104d6864346d1ba7865c5d5a3ba685e478ee7/LICENSE.md) · [coupang-mcp 라이선스](https://github.com/uju777/coupang-mcp/blob/0886deaca18dbf1b424017e1bb16cb78e437dcb9/LICENSE) · [han-auto 패키지 선언](https://github.com/maenjh/han-auto/blob/f7a55501902f4e1b560490c875a25d7708b405c9/pyproject.toml)

## 검증과 미확정 사항

- 작업 시작 Git 변경은 앞선 스마트쿠 검토의 `ROADMAP.md`, `project_context.md`, 미추적 `docs/research/smartku-reference-review.md`였다. 이 내용을 보존하고 통합 문서를 추가했다.
- 공개 저장소 목록·관련 문서·소스·테스트를 읽고 품의톡 PRD·공통 품목 타입·링크 함수·내보내기 모델·복사 안내 테스트와 대조했다. 전체 소스 감사나 성능·보안 인증은 아니다.
- 다섯 프로젝트를 설치·빌드·실행하지 않았다. README의 기능·실계정 결과는 저자의 설명이며 독립 실행 검증과 구분했다. 원격 MCP·쿠팡·다나와·외부 AI 호출, 학교 자료 업로드, 젠투 원본 접근은 하지 않았다.
- 이번 변경은 문서뿐이다. 문서 5개의 연결 표기, 두 연구 문서의 상대 링크 2개·커밋 고정 링크 형식 34개·공백 검사를 통과했다. 주요 고정 커밋 소스 4개도 다시 열어 확인했다. `git diff --check`는 통과했고 기존 Windows 줄바꿈 경고만 있었다. 전체 앱 테스트·빌드는 반복하지 않았으며 이전 415개 통과 기록을 이번 실행 결과로 기재하지 않는다.
- 실제 HTML/OS 클립보드, 젠투 수신·WAL, 8열 양식 규칙·실제 Excel/한컴 표시, 일반 권한 학교 PC 배포는 여전히 별도 검증 대상이다.
- 다음 단계는 기존 실제 HTML 링크 검증을 유지한다. 품의 관리 수정 대기·수동 메시지 전송·사람의 배송비/예산 확정·최종 품의 원칙을 유지한다.

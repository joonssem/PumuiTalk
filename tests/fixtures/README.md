# 장바구니 테스트 원본

원본을 받으면 개인정보와 인증정보를 제거한 후 이 폴더에 저장합니다.

- gmarket-001.txt
- iscreammall-001.txt
- elevenst-001.txt
- yes24-001.txt

원본 파일은 Git에서 제외합니다. 합성 입력은 테스트 코드에 기록합니다.

파일은 UTF-8로 저장합니다. `node --test tests/parsers/realFixtures.test.mjs`는 제공된 원본의 상품 후보 행 수를 확인하고 원본이 없는 검사는 건너뜁니다. 검사는 원문을 출력하지 않습니다. 자동 판별, 업체별 금액, 배송비 및 경고는 별도로 대조합니다.

`private/expected.json`이 있으면 행별 수량, 상품금액, 표시 배송비, 무료 기준도 비교합니다. 이 파일도 Git에서 제외합니다.

2026-11-27 추가 원본은 `private/emart-001.txt`, `private/kyobo-001.txt`이며 대화에서 옮긴 내용이다. 빈 줄은 제외했으므로 실제 클립보드의 탭·공백과 동일하다고 보지 않는다. `private/additional-expected.json`의 행별 수량·단가·표시금액·상품금액·배송료·무료 기준·선택 상태와 비교한다. 원본과 기대값 모두 Git 제외이며 `tests/parsers/additional-real-fixtures.test.mjs`에서 없는 자료는 건너뛴다. 실패 시에도 실제 값은 출력하지 않는다.

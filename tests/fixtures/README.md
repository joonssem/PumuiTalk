# 장바구니 테스트 원본

원본을 받으면 개인정보와 인증정보를 제거한 후 이 폴더에 저장합니다.

- gmarket-001.txt
- iscreammall-001.txt
- elevenst-001.txt
- yes24-001.txt

원본 파일은 Git에서 제외합니다. 합성 입력은 테스트 코드에 기록합니다.

파일은 UTF-8로 저장합니다. `node --test tests/parsers/realFixtures.test.mjs`는 제공된 원본의 상품 후보 행 수를 확인하고 원본이 없는 검사는 건너뜁니다. 검사는 원문을 출력하지 않습니다. 자동 판별, 업체별 금액, 배송비 및 경고는 별도로 대조합니다.

`private/expected.json`이 있으면 행별 수량, 상품금액, 표시 배송비, 무료 기준도 비교합니다. 이 파일도 Git에서 제외합니다.

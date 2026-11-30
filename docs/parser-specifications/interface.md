# 장바구니 파서 인터페이스

아래 TypeScript는 Phase 1 구현 계약이다. 각 쇼핑몰은 동일한 입력과 반환 구조를 사용한다.

```ts
type Shop = 'gmarket' | 'iscreammall' | 'elevenst' | 'yes24' | 'emart' | 'kyobo' | 'coupang';
type Won = number;
type Evidence = { start: number; end: number; kind: string };
type Warning = {
  code: 'price' | 'quantity' | 'shipping' | 'subtotal' | 'selection' | 'duplicate' | 'boundary';
  message: string;
  evidence?: Evidence;
};
type NormalizedInput = {
  text: string;
  // 정규화 UTF-16 구간에 대응하는 원문 UTF-16 구간
  sourceSpan(start: number, end: number): { start: number; end: number };
};
type Detection = {
  status: 'detected' | 'uncertain' | 'mixed' | 'unsupported' | 'preparing';
  shop: Shop | null;
  candidates: { shop: Shop; score: number; evidence: Evidence[] }[];
};
type ShippingType = 'free' | 'paid' | 'conditional' | 'bundle' | 'unknown';

interface PurchaseItem {
  id: string;
  importBatchId: string;
  shop: Shop;
  seller: string | null;
  productId: string | null;
  productName: string;
  option: string | null;
  productUrl: string | null;
  quantity: number | null;
  unit: string | null;
  selected: boolean;
  originalUnitPrice: Won | null;
  discountedUnitPrice: Won | null;
  displayedOriginalAmount: Won | null;
  displayedPayableAmount: Won | null;
  discountAmount: Won | null;
  calculatedAmount: Won | null;
  priceSource: 'unit' | 'line-total' | 'user' | 'unknown';
  priceVerified: boolean;
  shippingGroupId: string | null;
  displayedShippingFee: Won | null;
  shippingType: ShippingType;
  freeShippingThreshold: Won | null;
  shippingFeeConfirmed: boolean;
  budgetId: string | null;
  budgetName: string | null;
  purpose: string | null;
  parentItemId: string | null;
  importedAt: string;
  parserVersion: string;
  warnings: Warning[];
  sourceEvidence: Evidence[];
  userVerified: boolean;
}
interface ShippingGroup {
  id: string;
  shop: Shop;
  seller: string | null;
  itemIds: string[];
  displayedFee: Won | null;
  freeShippingThreshold: Won | null;
  expectedFee: Won | null;
  confirmedFee: Won | null;
  confirmedAt: string | null;
  budgetId: string | null;
}
interface SellerSubtotal {
  seller: string | null;
  itemIds: string[];
  merchandise: Won | null;
  discount: Won | null;
  shipping: Won | null;
  payable: Won | null;
  selectionScope: 'all' | 'subset' | 'unknown';
  evidence: Evidence[];
}
interface ParseResult {
  items: PurchaseItem[];
  shippingGroups: ShippingGroup[];
  sellerSubtotals: SellerSubtotal[];
  warnings: Warning[];
}
interface ShopParser {
  readonly shop: Shop;
  parse(input: NormalizedInput, context: {
    importBatchId: string;
    importedAt: string;
  }): ParseResult;
}
```

## 입력과 검증 규칙

- `normalizeInput(raw)`는 원문을 변경하지 않고 정규화 사본과 위치 대응 정보를 만든다. CRLF, 탭, 공백, 전각 문자, HTML 엔티티를 처리하되 상품 경계, 가격 구분 및 Markdown 링크를 보존한다. 분석 근거에는 원문 구간을 사용한다.
- `detectShop(input)`은 도메인, 고유 문구, 버튼, 업체·배송비·소계 패턴에 점수를 준다. 다수 쇼핑몰의 독립 근거가 강하면 혼합으로 반환한다. 낮은 신뢰도에는 수동 선택을 받고 혼합 입력은 분리하도록 안내한다.
- 파서는 가능한 상품을 보존하고 불명확한 값은 null과 경고로 반환한다. 판매업체 소계가 0원이거나 불일치해도 품목을 유지한다. 앱 선택 상태는 쇼핑몰의 선택 상태와 독립적이되, 업체의 상품금액과 주문합계가 모두 0원이면 선택을 해제해 가져온다.
- 금액은 원 단위 비음수 안전 정수, 수량은 양의 안전 정수다. 나눗셈이 정수가 아니면 표시 총액을 보존하고 단가를 확인한다. 표시 할인액은 근거와 범위가 맞을 때만 검증에 사용한다.
- 묶음 근거가 있는 행만 그룹에 연결한다. 선택 또는 수량이 바뀌면 배송비 확인 상태를 재검토한다. 그룹 배송비는 한 번 집계하고, 예산이 갈리면 담당자가 부담 예산을 지정한다.
- 원문을 보관하지 않고 입력 지문으로 반복 붙여넣기를 경고한다. 품목 비교는 쇼핑몰·판매업체·상품 식별·옵션·예산을 함께 고려한다. 예산 분할 행은 원본 ID를 가리키며 수량 합과 금액 합을 보존하고, 원본과 분할 행은 함께 집계하지 않는다.

## 쇼핑몰별 경계와 추출

| 쇼핑몰 | 파싱 기준 | 검증 기준 |
| --- | --- | --- |
| G마켓 | 상품명 표식과 업체 소계 경계. 이동 링크에서 업체, 옵션선택 정보와 상품수량에서 옵션·수량을 추출. 추천 영역 진입 시 해당 구간을 제외. | 금액이 한 번이면 현재 표시 금액, 두 번이면 할인 전후 표시 금액 후보. 개별 배송비, 조건부 기준, 묶음 표시와 업체 소계를 별도로 추적. 실제 목표 7개 업체·12행. |
| 아이스크림몰 | 쇼핑몰 도메인의 상세 URL과 상품 정보 구간을 연결. 마지막 `/ 숫자개`에서 수량을 읽고 같은 블록의 반복 상품명을 제거. | 상세 URL이 같아도 옵션이 다르면 각각 유지. 링크 유형을 구분하고 업체의 상품금액 + 배송비 = 결제예상금액 검증. 실제 목표 5개 업체·7행. |
| 11번가 | 상품 삭제·쿠폰변경·업체 주문합계 경계를 이용. 쿠폰변경 앞 수량과 할인모음가·판매가를 각각 읽음. | 복수 수량에서 단가·총액 관계가 모호하면 경고. 명시된 묶음 배송비를 별도로 검증. 소계가 0원인 업체의 상품도 유지. 실제 목표 6개 업체·7행. |
| YES24 | 수량감소수량증가와 변경 금액을 앵커로 사용. 도서 표식 없는 세트도 수집. | 정가와 할인 단가를 구분하고 포인트는 제외. 세트 수량을 권수로 변환하지 않으며 배송비 표기가 없으면 미확인. 실제 목표 10행. |

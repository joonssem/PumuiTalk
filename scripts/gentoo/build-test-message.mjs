import { buildPurchaseMessage, REQUEST_ID_PATTERN } from '../../src/messenger/index.ts';

const basic = () => [{ name: '합성 연필' }, { name: '합성 공책' }];
const profiles = new Map([
  ['C1', basic],
  ['C2', basic],
  ['C3', basic],
  ['C4', () => [{ name: '합성 특수문자 품목', option: '첫 줄\n둘째 줄 \\ "인용" 😀　전각 공백' }]],
  ['C5', () => Array.from({ length: 30 }, (_, index) => ({
    name: '합성 길이 검증용 품목 ' + (index + 1),
    option: '합성 규격 및 포장 단위 검증용 설명 '.repeat(4).trim(),
  }))],
  ['C6', () => Array.from({ length: 3 }, (_, index) => ({
    name: '합성 링크 품목 ' + (index + 1),
    url: 'https://example.test/products/' + 'synthetic-path-'.repeat(9)
      + (index + 1) + '?source=synthetic&layout=sample#details',
  }))],
]);

/** @returns {import('../../src/parsers/types.ts').PurchaseItem} */
function syntheticItem({ name, option = null, url = null }, index, requestId) {
  const price = 1000 + index * 100;
  return {
    id: 'synthetic-' + (index + 1), importBatchId: requestId, shop: 'gmarket',
    seller: '합성 판매처', productId: null, productName: name, option, productUrl: url,
    quantity: 1, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: price,
    displayedOriginalAmount: null, displayedPayableAmount: price, discountAmount: null,
    calculatedAmount: price, priceSource: 'user', priceVerified: false, shippingGroupId: null,
    displayedShippingFee: 0, shippingType: 'free', freeShippingThreshold: null, shippingFeeConfirmed: true,
    budgetId: 'synthetic-budget', budgetName: '합성 예산', purpose: null, parentItemId: null,
    importedAt: '2026-01-01T00:00:00Z', parserVersion: 'synthetic', warnings: [],
    sourceEvidence: [], userVerified: true,
  };
}

const [profile, requestId, ...extra] = process.argv.slice(2);
const makeRows = profiles.get(profile);
if (!makeRows || !requestId || extra.length || !/^TEST-PT4-[A-Za-z0-9]/.test(requestId)
  || !REQUEST_ID_PATTERN.test(requestId) || requestId !== requestId.trim()) {
  process.stderr.write('사용법 node scripts/gentoo/build-test-message.mjs <C1|C2|C3|C4|C5|C6> <TEST-PT4-요청번호>\n', 'utf8');
  process.exitCode = 1;
} else {
  const result = buildPurchaseMessage({
    purpose: `합성 메시지 검증 ${requestId}`,
    requestId,
    items: makeRows().map((row, index) => syntheticItem(row, index, requestId)),
    shippingGroups: [],
  });
  if (result.ok) process.stdout.write(result.text, 'utf8');
  else {
    process.stderr.write('합성 V1 메시지를 생성하지 못했습니다.\n', 'utf8');
    process.exitCode = 1;
  }
}

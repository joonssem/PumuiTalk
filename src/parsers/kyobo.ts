import { assemble, lineEvidence, splitLines, toWon } from './cartCommon.ts';
import type { Draft, Section } from './cartCommon.ts';
import type { ShopParser } from './types.ts';

const TITLE = /^(\[품절\])?\[(국내도서|서양도서|일본도서|외국도서)\]\s*(.+)$/;
const PRICE = /^\d+(?:\.\d+)?%\s*([\d,]+)\s*원\s*([\d,]+)\s*원\s*\([\d,]+P\)$/;
const TOTAL = /^([\d,]+)\s*원$/;

export const kyoboParser: ShopParser = {
  shop: 'kyobo',
  parse(input, context) {
    const lines = splitLines(input.text);
    const sections: Section[] = [];
    const displayedUnits: { unit: number | null; original: number | null }[] = [];
    let soldOutCount = 0;
    for (let index = 0; index < lines.length; index++) {
      const title = TITLE.exec(lines[index].text);
      if (!title) continue;
      const nameLine = lines[index];
      // 인접한 동일 제목 표시는 사진·상세 링크의 중복 표기다. 가격 구간 뒤 동일 제목은 별도 행이다.
      let start = index + 1;
      if (lines[start]?.text === nameLine.text) start++;
      let end = start;
      while (end < lines.length && !TITLE.test(lines[end].text)) end++;
      const block = lines.slice(start, end);
      index = end - 1;
      if (title[1]) { soldOutCount++; continue; }
      const priceLine = block.find(line => PRICE.test(line.text)) ?? null;
      const prices = priceLine ? PRICE.exec(priceLine.text) : null;
      const totalIndex = block.findIndex(line => TOTAL.test(line.text));
      const totalLine = totalIndex >= 0 ? block[totalIndex] : null;
      const quantityLine = totalIndex >= 0 ? block[totalIndex + 1] : null;
      const quantityValue = quantityLine && /^\d+$/.test(quantityLine.text) ? toWon(quantityLine.text) : null;
      const quantity = quantityValue !== null && quantityValue > 0 ? quantityValue : null;
      const amount = totalLine ? toWon(TOTAL.exec(totalLine.text)![1]) : null;
      const unit = prices ? toWon(prices[1]) : null;
      const original = prices ? toWon(prices[2]) : null;
      const draft: Draft = {
        seller: null, productName: title[3], productId: null, productUrl: null, option: null, quantity, unit: '권',
        original: null, payable: amount, priceBasis: 'total', shipping: null,
        evidence: [lineEvidence(input, nameLine, 'product-name'),
          ...(priceLine ? [lineEvidence(input, priceLine, 'unit-price')] : []),
          ...(totalLine ? [lineEvidence(input, totalLine, 'price')] : []),
          ...(quantityLine && quantity !== null ? [lineEvidence(input, quantityLine, 'quantity')] : [])],
        warnings: [],
      };
      if (unit !== null && quantity !== null && amount !== null && unit * quantity !== amount) {
        draft.warnings.push({ code: 'price', message: '표시 단가×수량이 상품 합계와 다릅니다. 두 값을 보존했으니 직접 확인해 주세요.' });
      }
      displayedUnits.push({ unit, original });
      sections.push({ seller: null, drafts: [draft], subtotal: null });
    }
    const result = assemble('kyobo', 'kyobo-0.1.1', sections, context);
    if (soldOutCount > 0) result.warnings.push({ code: 'selection', message: `품절 상품 ${soldOutCount}개를 분석 목록에서 제외했습니다.` });
    result.items = result.items.map((item, index) => ({ ...item,
      discountedUnitPrice: displayedUnits[index].unit, originalUnitPrice: displayedUnits[index].original,
      // 전체 선택·결제 소계는 없는 복사본이다. 내부 곱셈 일치만으로 확인 처리하지 않는다.
      priceVerified: false,
    }));
    if (result.items.length > 0) result.warnings.push(
      { code: 'selection', message: '교보문고 복사본에는 체크 상태가 없어 품절 외 품목을 선택 상태로 가져왔습니다. 요청할 품목을 확인해 주세요.' },
      { code: 'shipping', message: '교보문고 복사본에 배송비와 배송 묶음 정보가 없습니다. 무료배송으로 보지 않고 직접 확인해 주세요.' },
    );
    return result;
  },
};

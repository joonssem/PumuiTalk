import { detectShop } from './detectShop.ts';
import { elevenstParser } from './elevenst.ts';
import { gmarketParser } from './gmarket.ts';
import { iscreammallParser } from './iscreammall.ts';
import { normalizeInput } from './normalize.ts';
import { yes24Parser } from './yes24.ts';
import { emartParser } from './emart.ts';
import { kyoboParser } from './kyobo.ts';
import type { Detection, ParseResult, Shop, ShopParser } from './types.ts';
import { isPreparingShop } from './shop-support.ts';

const parsers: Record<Exclude<Shop, 'coupang'>, ShopParser> = {
  gmarket: gmarketParser,
  iscreammall: iscreammallParser,
  elevenst: elevenstParser,
  yes24: yes24Parser,
  emart: emartParser,
  kyobo: kyoboParser,
};

export function analyzeCart(
  raw: string,
  context: Parameters<ShopParser['parse']>[1],
  manualShop?: Shop,
): { detection: Detection; shop: Shop | null; parsed: ParseResult | null } {
  const input = normalizeInput(raw);
  const detection = detectShop(input);
  if (detection.status === 'mixed' || detection.status === 'unsupported') {
    return { detection, shop: null, parsed: null };
  }
  const shop = manualShop ?? detection.shop;
  // 수동 선택으로도 준비 상태를 우회하거나 다른 쇼핑몰 파서에 넘기지 않는다.
  if (detection.status === 'preparing' || isPreparingShop(shop)) {
    return { detection: { ...detection, status: 'preparing' as const, shop: 'coupang' as const }, shop: null, parsed: null };
  }
  return { detection, shop, parsed: shop ? parsers[shop].parse(input, context) : null };
}

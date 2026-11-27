import { detectShop } from './detectShop.ts';
import { elevenstParser } from './elevenst.ts';
import { gmarketParser } from './gmarket.ts';
import { iscreammallParser } from './iscreammall.ts';
import { normalizeInput } from './normalize.ts';
import { yes24Parser } from './yes24.ts';
import { emartParser } from './emart.ts';
import { kyoboParser } from './kyobo.ts';
import type { Detection, ParseResult, Shop, ShopParser } from './types.ts';

const parsers: Record<Shop, ShopParser> = {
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
  const shop = detection.status === 'mixed' || detection.status === 'unsupported'
    ? null
    : manualShop ?? detection.shop;
  return { detection, shop, parsed: shop ? parsers[shop].parse(input, context) : null };
}

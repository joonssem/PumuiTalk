import { analyzeCart } from '../../../parsers/index.ts';
import type { ParseResult, Shop } from '../../../parsers/types.ts';

export type ComparisonInput =
  | { status: 'ready'; shop: Shop; cart: ParseResult }
  | { status: 'blank' | 'mixed' | 'unsupported' | 'uncertain' | 'empty' | 'mismatch' };

export function analyzeComparisonInput(
  raw: string,
  manualShop: Shop | undefined,
  context: Parameters<typeof analyzeCart>[1],
): ComparisonInput {
  if (!raw.trim()) return { status: 'blank' };
  const { detection, shop, parsed } = analyzeCart(raw, context, manualShop);
  if (detection.status === 'mixed' || detection.status === 'unsupported') return { status: detection.status };
  if (manualShop && detection.shop && manualShop !== detection.shop) return { status: 'mismatch' };
  if (!shop || !parsed) return { status: 'uncertain' };
  if (!parsed.items.length) return { status: 'empty' };
  return { status: 'ready', shop, cart: parsed };
}

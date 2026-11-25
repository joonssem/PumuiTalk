import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { compareCart, EMPTY_LINK_STATE, linkCartItem, unlinkCartItem } from '../../../domain/approval/cart-comparison.ts';
import type { CartItemComparison, CartItemStatus } from '../../../domain/approval/cart-comparison.ts';
import type { MessageAmount, MessageItem, MessageShippingGroup } from '../../../messenger/index.ts';
import type { PurchaseItem, Shop } from '../../../parsers/types.ts';
import { shopNames, shops } from '../../purchase-request/model.ts';
import { analyzeComparisonInput } from './cart-input.ts';
import type { ComparisonInput } from './cart-input.ts';

export type CartComparisonProps = {
  versionId: string;
  messageItems: readonly MessageItem[];
  messageShippingGroups?: readonly MessageShippingGroup[];
};

const labels: Record<CartItemStatus, string> = {
  match: '일치', different: '차이', unverified: '값 확인 필요',
  'needs-link': '후보 연결 필요', 'not-found': '복사 범위에서 찾지 못함',
};
const classes: Record<CartItemStatus, string> = {
  match: 'ok', different: 'review', unverified: 'notime', 'needs-link': 'dup', 'not-found': 'notime',
};
const errors = {
  blank: '현재 장바구니 내용을 붙여넣어 주세요.',
  mixed: '여러 쇼핑몰이 섞여 있습니다. 쇼핑몰별로 나누어 붙여넣어 주세요.',
  unsupported: '지원하지 않는 쇼핑몰입니다.',
  uncertain: '쇼핑몰을 판별하지 못했습니다. 쇼핑몰을 직접 선택해 다시 분석해 주세요.',
  empty: '복사 범위에서 품목을 읽지 못했습니다.',
  mismatch: '선택한 쇼핑몰과 붙여넣은 장바구니의 쇼핑몰이 다릅니다.',
};
const quantity = (value: number | null) => value === null ? '미확인' : value.toLocaleString('ko-KR');
const amount = (value: MessageAmount) => value.value === null ? '미확인'
  : value.value.toLocaleString('ko-KR') + '원' + (value.status === 'unconfirmed' ? ' (확인 전)' : '');

function ComparisonRow({ row, item, cartItems, onLink, onUnlink }: {
  row: CartItemComparison;
  item: MessageItem;
  cartItems: ReadonlyMap<string, PurchaseItem>;
  onLink: (id: string) => boolean;
  onUnlink: () => void;
}) {
  const [candidate, setCandidate] = useState('');
  const [error, setError] = useState('');
  const title = useRef<HTMLTableCellElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const available = row.candidates.filter(option => option.takenBy === null || option.takenBy === row.itemNumber);
  const chosen = available.some(option => option.cartItemId === candidate) ? candidate : '';
  const current = row.cartItemId === null ? undefined : cartItems.get(row.cartItemId);

  function link() {
    if (!chosen) {
      setError('연결할 장바구니 품목을 선택해 주세요.');
      select.current?.focus();
      return;
    }
    if (onLink(chosen)) {
      setError('');
      setCandidate('');
      title.current?.focus();
    }
  }

  return <tr className={row.status === 'match' ? undefined : 'am-flag'}>
    <td data-l="요청 품목" ref={title} tabIndex={-1}>
      <strong className="am-name">{item.number}. {item.productName}</strong>
      {item.option !== null && <span className="am-sub">{item.option}</span>}
    </td>
    <td data-l="받은 요청">수량 {quantity(row.quantity.original)} · 단가 {amount(row.unitPrice.original)}</td>
    <td data-l="현재 장바구니">
      {current && <strong className="am-name">{current.productName}</strong>}
      수량 {quantity(row.quantity.current)} · 단가 {amount(row.unitPrice.current)}
    </td>
    <td data-l="대조 결과">
      <span className={'am-chip am-chip--' + classes[row.status]}>{labels[row.status]}</span>
      {row.quantity.status === 'changed' && <p>수량 {quantity(row.quantity.original)} → {quantity(row.quantity.current)}</p>}
      {row.unitPrice.status === 'changed' && <p>단가 {amount(row.unitPrice.original)} → {amount(row.unitPrice.current)}</p>}
      {row.amount.status === 'changed' && <p>상품금액 {amount(row.amount.original)} → {amount(row.amount.current)}</p>}
      {row.linkedBy === 'manual' && <p>직접 연결</p>}
      {row.status === 'needs-link' && row.candidates.length > 0 && row.candidates.every(candidate => candidate.reason === 'name') &&
        <p>상품명으로 찾은 후보입니다. 같은 상품인지 확인하고 연결해 주세요.</p>}
    </td>
    <td data-l="조치">
      {row.candidates.length > 0 && <>
        <select ref={select} aria-label={item.number + '번 ' + item.productName + ' 연결 후보'} value={chosen}
          onChange={event => { setCandidate(event.target.value); setError(''); }}>
          <option value="">후보 선택</option>
          {row.candidates.map(option => {
            const taken = option.takenBy !== null && option.takenBy !== row.itemNumber;
            const cartItem = cartItems.get(option.cartItemId);
            const notes = [
              cartItem?.option,
              ...option.conflicts.map(field => field === 'seller' ? '업체 다름' : '옵션 다름'),
              taken ? option.takenBy + '번 품목에 연결됨' : null,
            ].filter(Boolean);
            return <option key={option.cartItemId} value={option.cartItemId} disabled={taken}>
              {cartItem?.productName ?? '품목 미확인'}{notes.length > 0 ? ' · ' + notes.join(' · ') : ''}
            </option>;
          })}
        </select>
        <button className="am-btn" type="button" onClick={link}>연결</button>
      </>}
      {row.cartItemId !== null && <button className="am-btn am-btn--link" type="button" onClick={() => {
        onUnlink();
        setError('');
        setCandidate('');
        title.current?.focus();
      }}>연결 해제</button>}
      {error && <p role="alert">{error}</p>}
    </td>
  </tr>;
}

function ComparisonSession({ messageItems, messageShippingGroups }: Omit<CartComparisonProps, 'versionId'>) {
  const [raw, setRaw] = useState('');
  const [manual, setManual] = useState<Shop | ''>('');
  const [analysis, setAnalysis] = useState<ComparisonInput | null>(null);
  const [links, setLinks] = useState(EMPTY_LINK_STATE);
  const [filter, setFilter] = useState<'all' | 'different' | 'review'>('all');
  const [notice, setNotice] = useState('');
  const id = useId();
  const batch = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const result = useMemo(() => analysis?.status === 'ready' ? compareCart({
    shop: analysis.shop, messageItems, messageShippingGroups, cart: analysis.cart, linkState: links,
  }) : null, [analysis, messageItems, messageShippingGroups, links]);
  const requestByNumber = new Map(messageItems.map(item => [item.number, item]));
  const cartItems = new Map(analysis?.status === 'ready' ? analysis.cart.items.map(item => [item.id, item]) : []);
  const reviewCount = result ? result.counts.unverified + result.counts['needs-link'] + result.counts['not-found'] : 0;
  const rows = result?.items.filter(row => filter === 'all' || (filter === 'different'
    ? row.status === 'different' : row.status !== 'different' && row.status !== 'match')) ?? [];

  useEffect(() => {
    if (analysis?.status === 'ready') heading.current?.focus();
  }, [analysis]);

  function analyze() {
    const next = analyzeComparisonInput(raw, manual || undefined, {
      importBatchId: 'comparison-' + ++batch.current, importedAt: new Date().toISOString(),
    });
    setAnalysis(next);
    setLinks(EMPTY_LINK_STATE);
    setFilter('all');
    setNotice('');
    if (next.status === 'blank') textarea.current?.focus();
  }

  function resetAnalysis() {
    setAnalysis(null);
    setLinks(EMPTY_LINK_STATE);
    setNotice('');
  }

  return <details className="am-match">
    <summary>현재 장바구니와 대조{' '}
      <span>{result ? '일치 ' + result.counts.match + ' · 차이 ' + result.counts.different + ' · 확인 필요 ' + reviewCount : '아직 대조하지 않음'}</span>
    </summary>
    <div className="am-match__body">
      <p>한 번에 한 쇼핑몰의 장바구니를 붙여넣어 주세요. 대조 결과는 현재 화면에서만 확인할 수 있습니다.</p>
      <label htmlFor={id + '-paste'}>현재 장바구니 내용</label>
      <textarea id={id + '-paste'} ref={textarea} value={raw}
        onChange={event => { setRaw(event.target.value); resetAnalysis(); }} />
      <label>쇼핑몰{' '}
        <select value={manual} onChange={event => { setManual(event.target.value as Shop | ''); resetAnalysis(); }}>
          <option value="">자동 판별</option>
          {shops.map(shop => <option key={shop} value={shop}>{shopNames[shop]}</option>)}
        </select>
      </label>
      <button className="am-btn am-btn--primary" type="button" onClick={analyze}>장바구니 분석</button>
      {analysis && analysis.status !== 'ready' && <p role="alert">{errors[analysis.status]}</p>}
      {analysis?.status === 'ready' && result && <>
        <h3 ref={heading} tabIndex={-1}>{shopNames[analysis.shop]} 대조 결과</h3>
        <p role="status">{notice || '장바구니 ' + cartItems.size + '개 품목을 읽었습니다. 받은 품목 ' + result.items.length + '개와 비교했습니다.'}</p>
        <ul className="am-chips" aria-label="대조 상태 요약">
          <li className="am-chip am-chip--ok">일치 {result.counts.match}개</li>
          <li className="am-chip am-chip--review">차이 {result.counts.different}개</li>
          <li className="am-chip am-chip--notime">확인 필요 {reviewCount}개</li>
        </ul>
        {result.otherShopItemNumbers.length > 0 && <p>현재 대조 쇼핑몰에 속하지 않는 요청 품목 {result.otherShopItemNumbers.length}개는 제외했습니다.</p>}
        {result.unmatchedCartItemIds.length > 0 && <p>요청과 연결되지 않은 장바구니 품목 {result.unmatchedCartItemIds.length}개</p>}
        {result.issues.length > 0 && <p role="alert">일부 연결을 적용할 수 없습니다. 연결 후보를 확인해 주세요.</p>}
        <label>대조 결과 필터{' '}
          <select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
            <option value="all">전체</option><option value="different">차이</option><option value="review">확인 필요</option>
          </select>
        </label>
        {rows.length === 0 ? <p>표시할 대조 품목이 없습니다.</p> : <table className="am-items">
          <caption className="am-sr-only">요청과 현재 장바구니 비교</caption>
          <thead><tr><th scope="col">요청 품목</th><th scope="col">받은 요청</th><th scope="col">현재 장바구니</th><th scope="col">대조 결과</th><th scope="col">조치</th></tr></thead>
          <tbody>{rows.map(row => {
            const item = requestByNumber.get(row.itemNumber);
            if (!item) return null;
            return <ComparisonRow key={row.itemNumber} row={row} item={item} cartItems={cartItems}
              onLink={cartItemId => {
                try {
                  setLinks(linkCartItem(links, item.number, cartItemId));
                  setFilter('all');
                  setNotice('장바구니 품목과 연결했습니다. ' + item.productName);
                  return true;
                } catch (error) {
                  if (!(error instanceof RangeError)) throw error;
                  setNotice('이미 다른 요청 품목에 연결된 후보입니다. 기존 연결을 먼저 해제해 주세요.');
                  return false;
                }
              }}
              onUnlink={() => {
                setLinks(unlinkCartItem(links, item.number));
                setFilter('all');
                setNotice('장바구니 품목 연결을 해제했습니다. ' + item.productName);
              }} />;
          })}</tbody>
        </table>}
        {!!result.shippingGroups.length && <section aria-label="배송 그룹 참고 정보">
          <h4>배송 그룹 참고 정보</h4>
          <ul className="am-ship-list">{result.shippingGroups.map(group => <li className="am-fact" key={group.label}>
            {group.label} · 요청 {amount(group.original)} · 현재 {group.current === null ? '비교할 수 없음' : amount(group.current)}
          </li>)}</ul>
        </section>}
      </>}
    </div>
  </details>;
}

export function CartComparison({ versionId, ...props }: CartComparisonProps) {
  return <ComparisonSession key={versionId} {...props} />;
}

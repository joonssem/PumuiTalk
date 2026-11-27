import React, { useEffect, useId, useRef, useState } from 'react';
import { buildItemTables, ITEM_TABLE_HEADER, itemTableToTsv } from '../../../export/item-table.ts';
import type { ItemTable, ItemTableIssue, ItemTableRow } from '../../../export/item-table.ts';
import type { PurchaseMessageV1 } from '../../../messenger/index.ts';
import { issueLabels, remainingNotes, shownTableCopy } from './item-table-state.ts';
import type { TableCopy } from './item-table-state.ts';
import './item-table.css';

type Props = {
  /** buildPurchaseMessage() 결과. 화면의 메시지와 같은 품목·배송비를 쓴다. */
  message: PurchaseMessageV1;
  messageText: string;
  /** 메시지 품목 번호의 카드로 이동한다. */
  onEditItem: (itemNumber: number) => void;
  onShipping: () => void;
};

const number = (value: number) => value.toLocaleString('ko-KR');

/** 값이 없으면 '미확인'. 그 칸에 문제가 있으면 색과 ▲ 기호를 함께 쓴다. */
function Cell({ row, issues, value, empty = '미확인' }: { row: ItemTableRow; issues: ItemTableIssue[]; value: string | null; empty?: string }) {
  const attention = issues.some(issue => row.issues.includes(issue));
  return <td className="item-table-number" data-attention={attention || undefined}>{`${attention ? '▲ ' : ''}${value ?? empty}`}</td>;
}

function Row({ row, onEditItem, onShipping }: { row: ItemTableRow } & Pick<Props, 'onEditItem' | 'onShipping'>) {
  const shipping = row.kind === 'shipping';
  const action = shipping ? '배송비 보기' : '고치기';
  return <tr>
    <td>{row.no}</td>
    <td className="item-table-content">{row.content}
      <span className="item-table-row-tools">
        {row.issues.map(issue => <span key={issue} className="flag" data-flag="todo">▲ {issueLabels[issue]}</span>)}
        <button type="button" aria-label={shipping ? `${row.no} ${action}` : `${row.no} ${row.content} ${action}`}
          onClick={() => shipping ? onShipping() : onEditItem(row.itemNumber as number)}>{action}</button>
      </span>
    </td>
    <td className="item-table-spec">{row.spec}</td>
    <Cell row={row} issues={['quantity-unknown']} value={row.quantity === null ? null : number(row.quantity)} />
    <td>{row.unit}</td>
    <Cell row={row} issues={['unit-price-unknown']} value={row.unitPrice === null ? null : number(row.unitPrice)} />
    <Cell row={row} issues={['amount-unconfirmed', 'amount-unknown']} value={row.amount === null ? null : number(row.amount)} />
  </tr>;
}

/** 복사 버튼 아래의 결과. 복사하지 못하면 표 글을 골라 둔 상태로 보인다. */
export function TableCopyResult({ copy, name }: { copy: TableCopy; name: string }) {
  const fallback = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copy || copy.ok) return;
    fallback.current?.focus();
    fallback.current?.select();
  }, [copy]);
  return <div className="item-table-copy" data-state={copy ? copy.ok ? 'copied' : 'failed' : undefined}>
    <p role="status">{copy && (copy.ok ? '✓ 표를 복사했어요. 표 프로그램의 첫 칸에 붙여넣어 주세요.' : '▲ 복사하지 못했어요. 아래 글을 직접 복사해 주세요.')}</p>
    {copy && !copy.ok && <textarea ref={fallback} readOnly aria-label={`${name} 표 직접 복사`} value={copy.text} />}
  </div>;
}

function Table({ table, copy, onCopy, text, onEditItem, onShipping }: {
  table: ItemTable; copy: TableCopy; onCopy: () => void; text: string;
} & Pick<Props, 'onEditItem' | 'onShipping'>) {
  const headingId = useId();
  const name = table.budgetName ?? '예산 미지정';
  const remaining = remainingNotes(table);
  return <section className="item-table" aria-labelledby={headingId}>
    <h3 id={headingId}>{name}</h3>
    <p className="item-table-swipe">표를 좌우로 밀면 예상금액까지 볼 수 있어요.</p>
    <div className="item-table-scroll" role="region" aria-label={`${name} 품목내역 표`} tabIndex={0}>
      <table aria-labelledby={headingId}>
        <thead><tr>{ITEM_TABLE_HEADER.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{table.rows.map(row => <Row key={row.no} row={row} onEditItem={onEditItem} onShipping={onShipping} />)}</tbody>
      </table>
    </div>
    <p className="item-table-total">합계 <strong>{number(table.total)}원</strong>
      {table.unconfirmedCount > 0 && ` · 확인 전 금액 ${table.unconfirmedCount}개 포함`}
      {table.unknownCount > 0 && ` · 금액 미확인 ${table.unknownCount}개 제외`}</p>
    {table.unconfirmedShippingCount > 0 && <div className="item-table-shipping">
      <span>▲ 확인하지 않은 배송비 {table.unconfirmedShippingCount}건은 합계에서 뺐어요.</span>
      <button type="button" onClick={onShipping}>배송비 확인하러 가기</button>
    </div>}
    <p className="item-table-remaining" data-state={table.ready ? 'done' : 'todo'}>
      {table.ready ? '✓ 모든 행의 금액과 배송비를 확인했어요.'
        : `▲ 남은 항목: ${remaining.join(' · ')}. 그대로 복사할 수 있지만 빈 칸이나 확인 전 값이 있어요.`}
    </p>
    <button type="button" className="secondary" aria-label={`${name} 표 복사`} onClick={onCopy}>표 복사</button>
    <TableCopyResult copy={copy && copy.text === text ? copy : null} name={name} />
  </section>;
}

/** 지출 품의서의 품목내역 표. 보기와 복사만 하며 고치기는 품목 카드와 배송비 확인에서 한다. */
export function ItemTablePreview({ message, messageText, onEditItem, onShipping }: Props) {
  const [header, setHeader] = useState(true);
  const [copy, setCopy] = useState<TableCopy>(null);
  // 메시지가 바뀌면 이전 복사 표시를 지워 옛 표를 붙여넣지 않게 한다.
  useEffect(() => setCopy(previous => previous && previous.message !== messageText ? null : previous), [messageText]);
  const tables = buildItemTables(message);
  async function copyTable(key: number, text: string) {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    setCopy({ key, ok, text, message: messageText });
  }
  return <section className="panel item-table-panel" id="item-table" aria-labelledby="item-table-title">
    <div className="section-kicker">품의서</div>
    <h2 id="item-table-title" tabIndex={-1}>품목내역 표</h2>
    <p>선택한 품목을 지출 품의서의 품목내역 모양으로 보여 드려요. 확인한 배송비는 예산마다 한 행으로 합쳐요.</p>
    <label className="item-table-header-option"><input type="checkbox" checked={header} onChange={event => setHeader(event.target.checked)} />제목 줄도 복사</label>
    {tables.map((table, index) => {
      const text = itemTableToTsv(table, { header });
      return <Table key={table.budgetId ?? table.budgetName ?? ''} table={table} text={text}
        copy={shownTableCopy(copy, index, text, messageText)} onCopy={() => { void copyTable(index, text); }}
        onEditItem={onEditItem} onShipping={onShipping} />;
    })}
  </section>;
}

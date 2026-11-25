import React from 'react';
import type { Warning, Shop } from '../../../parsers/types.ts';
import { shopNames } from '../model.ts';
import { reviewLabels } from '../review/AnalysisReview.tsx';
import './list.css';

export type ImportNote = { key: string; shop: Shop; warnings: readonly Warning[] };

/** 담을 때의 분석 전체 알림. 분석 결과가 닫힌 뒤에도 읽을 수 있게 둔다. */
export function ImportNotes({ notes }: { notes: readonly ImportNote[] }) {
  const count = notes.reduce((sum, note) => sum + note.warnings.length, 0);
  if (count === 0) return null;
  const missing = notes.some(note => note.warnings.some(warning => warning.code === 'boundary'));
  return <details className="import-notes">
    <summary>▲ 가져올 때 알림 {count}건{missing && ' · 빠진 상품 확인 포함'}</summary>
    <ul>{notes.flatMap(note => note.warnings.map((warning, index) => <li key={`${note.key}-${index}`}>
      <span className="flag" data-flag="note">{shopNames[note.shop]} · {reviewLabels([warning])[0]}</span> {warning.message}
    </li>))}</ul>
  </details>;
}

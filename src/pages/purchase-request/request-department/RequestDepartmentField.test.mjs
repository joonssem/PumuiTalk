import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { requestDepartments } from '../../../domain/purchase/request-department.ts';

test('공통 선택지만 표시하고 기본값은 표시 안 함이다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { RequestDepartmentField } = await server.ssrLoadModule('/src/pages/purchase-request/request-department/RequestDepartmentField.tsx');
    const render = (value) => renderToStaticMarkup(React.createElement(RequestDepartmentField, { value, onChange() {} }));
    const html = render(null);
    assert.match(html, /<label[^>]*>요청 부서/);
    assert.match(html, /<option value="" selected="">표시 안 함<\/option>/);
    assert.equal((html.match(/<option/g) ?? []).length, Object.keys(requestDepartments).length + 1);
    assert.doesNotMatch(html, /<input|<textarea/);
    assert.match(render('library'), /<option value="library" selected="">도서관<\/option>/);
  } finally {
    await server.close();
  }
});

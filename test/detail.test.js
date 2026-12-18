const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('MARC 只列 10 冊時逐頁取得全部即時館藏並依索書號排序', async () => {
  const marcRows = Array.from({ length: 10 }, (_, index) => {
    const number = 10 - index;
    return `<tr><td>805</td><td></td><td>|bCB|cB${number}|d413.${number}|t一般圖書</td></tr>`;
  }).join('');
  const detailHtml = `<div id="detailViewMARC"><table>${marcRows}</table></div>`;
  const pageRequests = [];
  const liveRow = number => {
    return `<tr><td>${number}</td><td>B${number}</td><td>中文書櫃</td><td>413.${number}</td><td>一般圖書</td><td>書在館</td><td></td><td></td><td></td></tr>`;
  };

  const originalLoad = Module._load;
  Module._load = function (name, ...args) {
    if (name === 'node-fetch') return async (url, options = {}) => {
      const isHoldings = url.includes('HoldListForBookDetailAjax.do');
      const page = isHoldings ? Number(new URLSearchParams(options.body).get('selectHoldPage')) : 0;
      if (isHoldings) pageRequests.push(page);
      const start = (page - 1) * 10 + 1;
      const rows = Array.from({ length: Math.max(0, Math.min(10, 26 - start)) }, (_, i) => liveRow(start + i)).join('');
      return {
        ok: true,
        status: 200,
        headers: { get: () => '' },
        text: async () => isHoldings ? `<table>${rows}</table>`
          : url.includes('bookDetail.do') ? detailHtml : '<html></html>',
      };
    };
    return originalLoad.call(this, name, ...args);
  };
  let handler;
  try { handler = require('../api/detail'); } finally { Module._load = originalLoad; }

  let body;
  const res = {
    setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(data) { body = data; return this; },
  };
  await handler({ query: { marcid: '12345' } }, res);

  assert.equal(res.statusCode, undefined);
  assert.deepEqual(pageRequests, [1, 2, 3]);
  assert.equal(body.detail.holdings.length, 25);
  assert.deepEqual(body.detail.holdings.map(h => h.barcode),
    Array.from({ length: 25 }, (_, index) => `B${index + 1}`));
  assert.equal(body.detail.holdings[0].status, '書在館');
  assert.equal(body.detail.holdings[24].status, '書在館');
});

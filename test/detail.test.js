const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('即時表格只有 10 冊時仍保留全部 MARC 館藏並依索書號排序', async () => {
  const marcRows = Array.from({ length: 12 }, (_, index) => {
    const number = 12 - index;
    return `<tr><td>805</td><td></td><td>|bCB|cB${number}|d413.${number}|t一般圖書</td></tr>`;
  }).join('');
  const detailHtml = `<div id="detailViewMARC"><table>${marcRows}</table></div>`;
  const liveRows = Array.from({ length: 10 }, (_, index) => {
    const number = index + 1;
    return `<tr><td>${number}</td><td>B${number}</td><td>中文書櫃</td><td>413.${number}</td><td>一般圖書</td><td>書在館</td><td></td><td></td><td></td></tr>`;
  }).join('');

  const originalLoad = Module._load;
  Module._load = function (name, ...args) {
    if (name === 'node-fetch') return async url => ({
      ok: true,
      status: 200,
      headers: { get: () => '' },
      text: async () => url.includes('HoldListForBookDetailAjax.do')
        ? `<table>${liveRows}</table>`
        : url.includes('bookDetail.do') ? detailHtml : '<html></html>',
    });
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
  assert.equal(body.detail.holdings.length, 12);
  assert.deepEqual(body.detail.holdings.map(h => h.barcode),
    Array.from({ length: 12 }, (_, index) => `B${index + 1}`));
  assert.equal(body.detail.holdings[0].status, '書在館');
  assert.equal(body.detail.holdings[10].status, '請至館內確認');
});

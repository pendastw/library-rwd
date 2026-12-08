const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('進階查詢以原系統的重複欄位與布林運算傳遞完整條件', async () => {
  const urls = [];
  const originalLoad = Module._load;
  Module._load = function (name, ...args) {
    if (name === 'node-fetch') return async url => {
      urls.push(new URL(url));
      return { headers: { get: () => '' }, text: async () => '<html>共查得 0 件</html>' };
    };
    return originalLoad.call(this, name, ...args);
  };
  let handler;
  try { handler = require('../api/search'); } finally { Module._load = originalLoad; }
  let body;
  const res = { setHeader() {}, status(code) { this.statusCode = code; return this; }, json(data) { body = data; return this; } };
  await handler({ query: { q: '護理', field: 'TI', q2: '兒童', field2: 'SU', op2: 'and', q3: '成人', field3: 'FullText', op3: 'not', type: 'book', page: '2', sort: 'title' } }, res);
  assert.equal(res.statusCode, undefined);
  assert.equal(body.total, 0);
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.equal(url.searchParams.get('searchtype'), 'adsearch');
    assert.deepEqual(url.searchParams.getAll('search_field'), ['TI', 'SU', 'FullText']);
    assert.deepEqual(url.searchParams.getAll('search_input'), ['護理', '兒童', '成人']);
    assert.deepEqual(url.searchParams.getAll('op'), ['and', 'not']);
    assert.equal(url.searchParams.get('execode'), 'webpac.dataType.book');
    assert.equal(url.searchParams.get('nowpage'), '2');
    assert.equal(url.searchParams.get('sortfield'), 'OTI');
  }
  urls.length = 0;
  await handler({ query: { q: '護理', field: 'TI', q2: '001234', field2: 'ACN', op2: 'and' } }, res);
  assert.equal(res.statusCode, undefined);
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.deepEqual(url.searchParams.getAll('search_field'), ['TI', 'ACN']);
    assert.deepEqual(url.searchParams.getAll('search_input'), ['護理', '001234']);
  }
});

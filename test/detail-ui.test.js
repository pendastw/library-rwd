const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('館藏每頁顯示 10 本並可翻到後續館藏', () => {
  const elements = new Map();
  for (const id of ['detailContent', 'backBtn', 'holdingSummary', 'holdingList', 'holdingPagination']) {
    elements.set(id, { textContent: '', innerHTML: '' });
  }
  const pager = elements.get('holdingPagination');
  pager.querySelectorAll = () => {
    const buttons = [...pager.innerHTML.matchAll(/<button[^>]*data-page="(\d+)"[^>]*>/g)];
    pager.buttons = buttons.filter(match => !match[0].includes('disabled')).map(match => ({
      dataset: { page: match[1] },
      addEventListener(_event, listener) { this.click = listener; },
    }));
    return pager.buttons;
  };
  const document = {
    getElementById: id => elements.get(id),
    querySelectorAll: () => [],
  };
  const source = fs.readFileSync(path.join(__dirname, '../public/js/detail.js'), 'utf8')
    .replace(/loadDetail\(\);\s*$/, '');
  const context = vm.createContext({ document, location: { search: '' }, URLSearchParams });
  vm.runInContext(source, context);
  vm.runInContext(`allHoldings = Array.from({ length: 12 }, (_, i) => ({
    barcode: 'B' + (i + 1), callNo: '413.' + (i + 1), status: '書在館'
  })); renderHoldingPage();`, context);

  assert.match(elements.get('holdingSummary').textContent, /共 12 本館藏，總共 2 頁/);
  assert.equal((elements.get('holdingList').innerHTML.match(/class="holding-entry"/g) || []).length, 10);
  assert.doesNotMatch(elements.get('holdingList').innerHTML, /條碼號：B11/);
  pager.buttons.find(button => button.dataset.page === '2').click();
  assert.equal((elements.get('holdingList').innerHTML.match(/class="holding-entry"/g) || []).length, 2);
  assert.match(elements.get('holdingList').innerHTML, /條碼號：B11/);
  assert.match(elements.get('holdingSummary').textContent, /第 2 \/ 2 頁/);
});

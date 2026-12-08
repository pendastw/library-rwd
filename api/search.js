const cheerio = require('cheerio');
const fetch = require('node-fetch');

const BASE_URL = 'https://collections.dyhu.edu.tw';
const TIMEOUT_MS = 9000;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.7',
};

function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

// ── 簡易記憶體快取：同樣的查詢在 TTL 內直接回舊結果，避免短時間重複爬取被圖書館封鎖 IP ──
const SEARCH_CACHE_TTL = 15 * 60 * 1000; // 15 分鐘
const SEARCH_CACHE_MAX = 300;            // 最多保留筆數，避免記憶體無限成長
const _searchCache = new Map();          // key -> { time, data }

function cacheGet(key) {
  const hit = _searchCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.time > SEARCH_CACHE_TTL) { _searchCache.delete(key); return null; }
  return hit.data;
}
function cacheSet(key, data) {
  _searchCache.set(key, { time: Date.now(), data });
  if (_searchCache.size > SEARCH_CACHE_MAX) _searchCache.delete(_searchCache.keys().next().value);
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const { q, field = 'FullText', page = 1, type = '' } = req.query;

  // 類型對應 execode
  const TYPE_EXECODE = {
    book:    'webpac.dataType.book',
    ebook:   'webpac.dataType.ebook',
    journal: 'webpac.dataType.journal',
    media:   'webpac.dataType.media',
  };

  // 排序對應 HyLib 的 sortfield/sorttype（sorttype 1=降冪 0=升冪）
  // 預設 year_desc＝出版年新到舊
  const SORT_MAP = {
    year_desc: { sortfield: 'YEAR', sorttype: '1' },
    year_asc:  { sortfield: 'YEAR', sorttype: '0' },
    title:     { sortfield: 'OTI',  sorttype: '0' },
  };
  const sortKey = SORT_MAP[req.query.sort] ? req.query.sort : 'year_desc';
  const sortParams = SORT_MAP[sortKey];

  if (typeof q !== 'string' || !q.trim()) {
    return res.status(400).json({ error: '請輸入搜尋關鍵字' });
  }

  const validFields = new Set(['FullText', 'TI', 'PN', 'ISBN', 'ACN', 'SU', 'PU']);
  const conditions = [{ q: q.trim(), field }];
  for (let i = 2; i <= 5; i++) {
    const term = req.query[`q${i}`];
    if (term == null || term === '') continue;
    const nextField = req.query[`field${i}`] || 'FullText';
    const op = req.query[`op${i}`] || 'and';
    if (typeof term !== 'string' || !term.trim() || !validFields.has(nextField) || !['and', 'or', 'not'].includes(op)) {
      return res.status(400).json({ error: '進階查詢條件無效' });
    }
    conditions.push({ q: term.trim(), field: nextField, op });
  }

  // ISBN 的連字號與空白只是排版；保留其他輸入，避免改變非 ISBN 的搜尋語意。
  const compactIsbn = field === 'ISBN' ? q.normalize('NFKC').replace(/[\s\-‐‑‒–—−]/g, '') : '';
  const searchInput = /^(?:\d{13}|\d{9}[\dXx])$/.test(compactIsbn) ? compactIsbn.toUpperCase() : q;

  const useCache = req.query.debug !== '1';
  const cacheKey = JSON.stringify(['s', conditions, type, sortKey, page]);
  if (useCache) {
    const cached = cacheGet(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      return res.json(cached);
    }
  }

  try {
    const commonParams = new URLSearchParams({
      searchtype: conditions.length > 1 ? 'adsearch' : 'simplesearch',
      execodeHidden: 'true',
      execode: TYPE_EXECODE[type] || '',
      authoriz: '1',
      nowpage: String(page),
      sortfield: sortParams.sortfield,
      sorttype: sortParams.sorttype,
    });
    if (conditions.length > 1) {
      commonParams.set('showtuple', '10');
      commonParams.set('querytype', '0');
      commonParams.set('cln', 'all');
      commonParams.set('CLASSTYPE', 'all');
      commonParams.set('CLAN', 'all');
    }
    conditions.forEach((condition, index) => {
      if (index) commonParams.append('op', condition.op);
      commonParams.append('search_field', condition.field);
      const isbn = condition.field === 'ISBN' ? condition.q.normalize('NFKC').replace(/[\s\-‐‑‒–—−]/g, '') : '';
      commonParams.append('search_input', index === 0 ? searchInput : (/^(?:\d{13}|\d{9}[\dXx])$/.test(isbn) ? isbn.toUpperCase() : condition.q));
      commonParams.append('searchsymbol', 'hyLibCore.webpac.search.common_symbol');
    });

    // Step 1: 先呼叫 bookSearchList.do 取得 session cookie 和 resid
    const initResp = await fetchWithTimeout(
      `${BASE_URL}/bookSearchList.do?${commonParams}`,
      { headers: { ...HEADERS, 'Referer': `${BASE_URL}/webpacIndex.jsp` } }
    );

    const setCookie = initResp.headers.get('set-cookie') || '';
    const jsessionMatch = setCookie.match(/JSESSIONID=([^;,\s]+)/);
    const jsessionid = jsessionMatch ? jsessionMatch[1] : '';

    const initHtml = await initResp.text();
    const $init = cheerio.load(initHtml);

    // 從回傳的 HTML 中取出 resid（藏在 frame src 或連結中）
    let resid = '';
    $init('[src*="resid="], [href*="resid="]').each((_, el) => {
      const val = $init(el).attr('src') || $init(el).attr('href') || '';
      const m = val.match(/resid=(\d+)/);
      if (m) { resid = m[1]; return false; }
    });

    // Step 2: 呼叫 booksearch.do 取得真實書單
    const bookParams = new URLSearchParams(commonParams);
    if (resid) bookParams.set('resid', resid);

    const cookieHeader = jsessionid ? `JSESSIONID=${jsessionid}` : '';
    const bookResp = await fetchWithTimeout(
      `${BASE_URL}/booksearch.do?${bookParams}`,
      { headers: { ...HEADERS, 'Referer': `${BASE_URL}/bookSearchList.do`, 'Cookie': cookieHeader } }
    );

    const html = await bookResp.text();

    if (req.query.debug === '1') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }

    const $ = cheerio.load(html);

    // HyLib 在只有一筆結果時會以 JavaScript 直接跳至詳情頁，並不輸出書單。
    // 只接受 script 中唯一的數字書目 ID，避免把一般書單中的連結誤判為跳轉。
    const detailIds = new Set();
    if (!$('a.bookname').length) {
      $('script').each((_, script) => {
        for (const match of ($(script).html() || '').matchAll(/bookDetail\.do\?id=(\d+)/gi)) detailIds.add(match[1]);
      });
    }
    if (detailIds.size === 1) {
      const marcid = [...detailIds][0];
      const detailResp = await fetchWithTimeout(`${BASE_URL}/bookDetail.do?id=${marcid}`, {
        headers: { ...HEADERS, 'Referer': `${BASE_URL}/booksearch.do`, 'Cookie': cookieHeader },
      });
      if (!detailResp.ok) throw new Error(`原系統書目回應錯誤: ${detailResp.status}`);
      const $detail = cheerio.load(await detailResp.text());
      const title = $detail('td.mainconC h3').first().text().trim();
      if (!title) throw new Error('無法解析原系統的單筆書目');
      const meta = {};
      $detail('#detailViewDetailContent tr').each((_, row) => {
        const cells = $detail(row).find('td');
        if (cells.length >= 2) meta[$detail(cells[0]).text().trim().replace(/[:：]$/, '')] = $detail(cells[1]).text().trim();
      });
      const typeText = $detail('img[title]').map((_, el) => $detail(el).attr('title')).get().join(' ');
      const isEbook = /電子書|e-book|E-resource/i.test(typeText);
      const coverSrc = $detail('div.scrollableDiv img[src]').first().attr('src') || '';
      const book = {
        title, author: meta['作者'] || '', publisher: meta['出版社'] || '', year: meta['出版年'] || '',
        cover: /^https?:\/\//i.test(coverSrc) ? coverSrc : '', marcid,
        type: isEbook ? 'ebook' : 'book',
        ebookUrl: isEbook ? `${BASE_URL}/bookDetail.do?id=${marcid}` : '',
      };
      const result = { books: Number(page) === 1 ? [book] : [], total: 1, dataTypes: [], page: parseInt(page), query: q, field };
      if (useCache) cacheSet(cacheKey, result);
      return res.json(result);
    }

    // 解析總筆數
    let total = 0;
    const totalMatch = $.text().match(/共查得\s*([\d,]+)\s*件/);
    if (totalMatch) total = parseInt(totalMatch[1].replace(/,/g, ''));

    // 解析資料類型篩選
    const dataTypes = [];
    $('.sift ul li').each((_, li) => {
      const $li = $(li);
      const titleAttr = $li.find('a[title]').attr('title') || '';
      const countText = $li.find('p').text().trim().replace(/[()（）]/g, '');
      const typeMatch = titleAttr.match(/^(.+?)\((\d+)\)$/);
      if (typeMatch) {
        const typeName = typeMatch[1];
        const count = parseInt(typeMatch[2]);
        const imgSrc = $li.find('img').attr('src') || '';
        const typeKey = imgSrc.includes('e-book') || imgSrc.includes('E-resource') ? 'ebook'
          : imgSrc.includes('journal') ? 'journal'
          : imgSrc.includes('digital') ? 'media'
          : 'book';
        dataTypes.push({ name: typeName, count, typeKey });
      }
    });

    // 解析書籍列表
    const books = [];
    $('a.bookname').each((_, el) => {
      const $el = $(el);
      const title = $el.text().trim();
      if (!title) return;

      const href = $el.attr('href') || '';
      const idMatch = href.match(/[?&]id=(\d+)/);
      const marcid = idMatch ? idMatch[1] : '';

      const $td = $el.closest('td');

      // 判斷資料類型
      const $row = $el.closest('tr');
      const typeImg = $row.find('img[title]').first();
      const typeTitle = typeImg.attr('title') || '';
      const typeSrc = typeImg.attr('src') || '';
      const isEbook = /電子書|e-book|E-resource/i.test(typeTitle + typeSrc);
      const type = isEbook ? 'ebook' : 'book';

      // 電子書外部連結
      let ebookUrl = '';
      if (isEbook) {
        $td.find('a[href]').each((_, a) => {
          const aHref = $(a).attr('href') || '';
          if (aHref.startsWith('http') && !aHref.includes(BASE_URL)) {
            ebookUrl = aHref;
            return false;
          }
        });
        // 若無外部連結，連到原系統詳情頁
        if (!ebookUrl) ebookUrl = `${BASE_URL}/bookDetail.do?id=${marcid}`;
      }

      // 書目欄位
      const meta = {};
      $td.find('div.bookDetail ul li').each((_, li) => {
        const text = $(li).text().trim();
        const sep = text.indexOf('：');
        if (sep !== -1) meta[text.slice(0, sep).trim()] = text.slice(sep + 1).trim();
      });

      // 封面圖片
      let cover = $row.find('img[src1]').first().attr('src1') || '';
      if (cover && !cover.startsWith('http')) cover = `${BASE_URL}/${cover.replace(/^\//, '')}`;
      if (cover && cover.includes('defaultBook')) cover = '';

      books.push({
        title,
        author: meta['作者'] || '',
        publisher: meta['出版社'] || '',
        year: meta['出版年'] || '',
        cover,
        marcid,
        type,
        ebookUrl,
      });
    });

    const result = { books, total, dataTypes, page: parseInt(page), query: q, field };
    if (useCache) cacheSet(cacheKey, result);
    res.json(result);
  } catch (err) {
    console.error('Search proxy error:', err);
    const isTimeout = err.name === 'AbortError';
    res.status(isTimeout ? 504 : 500).json({
      error: isTimeout ? '查詢逾時，原系統回應太慢，請稍後再試' : '查詢失敗，請稍後再試',
      detail: err.message,
    });
  }
};

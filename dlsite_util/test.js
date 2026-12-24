const assert = require('node:assert/strict');
const titleCopy = require('./title_copy.js');
const savedSearch = require('./saved_search.js');

// --- 商品情報コピー ---
const { normalizeText, formatReleaseDate, buildCopyText } = titleCopy;

assert.equal(normalizeText('  エントランス絆 \n  '), 'エントランス絆');
assert.equal(formatReleaseDate('2026年11月20日'), '261120');
assert.equal(formatReleaseDate('2020年1月5日'), '200105');
assert.equal(formatReleaseDate('2026/12/15'), '261215');
assert.equal(formatReleaseDate('未定'), '');

assert.equal(
  buildCopyText({
    dateYYMMDD: '261120',
    creator: '旅人',
    title: 'エントランス絆'
  }),
  '[261120][旅人] エントランス絆'
);

assert.equal(
  buildCopyText({
    dateYYMMDD: '261215',
    creator: 'ぽろん',
    title: 'おとなごっこ まとめ【DLsite限定特典付き】'
  }),
  '[261215][ぽろん] おとなごっこ まとめ【DLsite限定特典付き】'
);

assert.equal(
  buildCopyText({
    dateYYMMDD: '',
    creator: '旅人',
    title: '予告作品'
  }),
  '[旅人] 予告作品'
);

// --- 保存した検索条件プルダウン ---
const {
  normalizeText: normalizeSavedSearchText,
  normalizeCount,
  formatOptionLabel,
  resolveSavedSearchUrl,
  normalizeGroups,
  EDIT_URL,
  EDIT_LABEL,
  FOLLOW_EDIT_URL,
  FOLLOW_EDIT_LABEL
} = savedSearch;

assert.equal(normalizeSavedSearchText('  お気に入り\n 検索  '), 'お気に入り 検索');
assert.equal(normalizeSavedSearchText(null), '');

assert.equal(normalizeCount(1234), 1234);
assert.equal(normalizeCount('1,234'), 1234);
assert.equal(normalizeCount('0'), null);
assert.equal(normalizeCount(-1), null);
assert.equal(normalizeCount(''), null);
assert.equal(normalizeCount(undefined), null);

assert.equal(formatOptionLabel({ name: 'ASMR おすすめ', count: 1234 }), 'ASMR おすすめ (1,234)');
assert.equal(formatOptionLabel({ name: 'ASMR おすすめ', count: 0 }), 'ASMR おすすめ');
assert.equal(formatOptionLabel({ name: '  ASMR\nおすすめ  ', count: null }), 'ASMR おすすめ');

assert.equal(
  resolveSavedSearchUrl('/maniax/fsr/=/keyword/asmr/'),
  'https://www.dlsite.com/maniax/fsr/=/keyword/asmr/'
);
assert.equal(
  resolveSavedSearchUrl('https://www.dlsite.com/maniax/fsr/=/genre/001/'),
  'https://www.dlsite.com/maniax/fsr/=/genre/001/'
);
assert.equal(resolveSavedSearchUrl('javascript:alert(1)'), '');
assert.equal(resolveSavedSearchUrl('https://example.com/maniax/'), '');
assert.equal(resolveSavedSearchUrl(''), '');

const groups = normalizeGroups([
  {
    folder_key: 10,
    folder_name: ' お気に入り条件 ',
    data: [
      { name: ' ASMR  新作 ', url: '/maniax/fsr/=/keyword/asmr/', count: '1,234' },
      { name: 'URL なし', url: '', count: 3 },
      { name: '', url: '/maniax/fsr/=/keyword/empty/', count: 1 },
      { name: '外部サイト', url: 'https://example.com/', count: 1 }
    ]
  },
  {
    folder_key: 11,
    folder_name: '空フォルダー',
    data: []
  },
  null
]);

assert.deepEqual(groups, [
  {
    key: '10',
    label: 'お気に入り条件',
    options: [
      {
        name: 'ASMR 新作',
        url: 'https://www.dlsite.com/maniax/fsr/=/keyword/asmr/',
        count: 1234
      }
    ]
  }
]);

assert.deepEqual(normalizeGroups(null), []);
assert.deepEqual(normalizeGroups({ data: [] }), []);

assert.equal(EDIT_URL, 'https://www.dlsite.com/maniax/mypage/searchword');
assert.equal(EDIT_LABEL, '保存した検索条件を編集…');
assert.equal(FOLLOW_EDIT_URL, 'https://www.dlsite.com/maniax/mypage/followlist');
assert.equal(FOLLOW_EDIT_LABEL, 'フォローリストを編集…');

console.log('All tests passed.');

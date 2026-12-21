const assert = require('node:assert/strict');
const { normalizeText, formatReleaseDate, buildCopyText } = require('./content.js');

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

console.log('All tests passed.');

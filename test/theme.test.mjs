import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/theme.js';

const at = s => Date.parse(s + '+09:00');
const dark = (s, mode) => taxiTheme.isDark(mode, at(s));

test('자동: 해가 진 뒤부터 뜨기 전까지 어둡다', () => {
  // 서울 일몰 12월 25일 17:19, 6월 21일 19:57
  assert.equal(dark('2026-12-25T16:55'), false);
  assert.equal(dark('2026-12-25T17:40'), true);
  assert.equal(dark('2026-06-21T19:30'), false);
  assert.equal(dark('2026-06-21T20:15'), true);
  assert.equal(dark('2026-06-21T00:00'), true);
  assert.equal(dark('2026-06-21T04:50'), true);
  assert.equal(dark('2026-06-21T05:35'), false);
});
test('직접 고른 화면은 시각과 상관없이 유지된다', () => {
  assert.equal(dark('2026-12-25T23:00', 'day'), false);
  assert.equal(dark('2026-12-25T12:00', 'night'), true);
});

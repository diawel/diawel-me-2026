import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBody, normalizeUrl, formatDate, storeOf, ContentError } from './prepare.mjs'

test('使える書き方', () => {
  const b = parseBody('段落\\\n改行\n\n## 見出し\n\n- a\n- [b](https://x.com)\n\n1. c\n\n`x` と\n\n```\ncode\n```\n\n![キャプション](a/b.jpg)\n', 't')
  assert.deepEqual(b.map((x) => x.type), ['p', 'h2', 'list', 'list', 'p', 'code', 'image'])
  assert.match(b[0].html, /<br>/)
  assert.equal(b.at(-1).caption, 'キャプション')
})

test('使えない書き方は止める', () => {
  for (const md of ['**太字**', '*斜体*', '> 引用', '# 見出し1', '### 見出し3', '- a\n  - b', '<b>x</b>', '| a |\n|---|\n| b |', '---', '文と ![a](b.jpg)'])
    assert.throws(() => parseBody(md, 't'), ContentError, md)
})

test('URLと日付', () => {
  assert.equal(normalizeUrl('https://GitHub.com/diawel/x/#r'), 'https://github.com/diawel/x')
  assert.equal(formatDate('2026-12-05'), '2026.12.5')
  assert.equal(formatDate('2026-10'), '2026.10')
  assert.equal(storeOf('https://chromewebstore.google.com/detail/x/abc'), 'Chromeウェブストア')
  assert.equal(storeOf('https://chronotube.diawel.me/'), 'Web')
})

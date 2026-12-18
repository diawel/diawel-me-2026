import test from 'node:test'
import assert from 'node:assert/strict'
import { blocksToMd } from './export-notion.mjs'
import { parseBody, ContentError } from './prepare.mjs'

const t = (content, a = {}, link) => ({ type: 'text', text: { content, link: link ? { url: link } : null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default', ...a }, plain_text: content })
const blk = (type, data, extra = {}) => ({ id: 'b-' + type, type, has_children: false, [type]: data, ...extra })
const p = (...rich) => blk('paragraph', { rich_text: rich })

test('Notionのブロックを、prepare が読める Markdown にする', () => {
  const images = []
  const md = blocksToMd(
    [
      p(t('1行目\n2行目 *星* と snake_case と '), t('リンク', {}, 'https://example.com/a_(b)'), t(' と '), t('code', { code: true })),
      p(),
      p(t('# 見出しではない')),
      p(t('2025. 年号で始まる')),
      blk('heading_2', { rich_text: [t('見出し')], is_toggleable: false }),
      blk('bulleted_list_item', { rich_text: [t('a')] }),
      blk('bulleted_list_item', { rich_text: [t('- b')] }),
      blk('numbered_list_item', { rich_text: [t('c')] }),
      blk('code', { rich_text: [t('x = 1\n```')], language: 'python' }),
      blk('image', { type: 'file', file: { url: 'https://prod-files-secure.s3.us-west-2.amazonaws.com/ws/0123abcd-4567-89ef-cdef-0123456789ab/IMG.png?X=1' }, caption: [t('キャプション')] }),
    ],
    't',
    'proj',
    images
  )
  const b = parseBody(md, 't')
  assert.deepEqual(b.map((x) => x.type), ['p', 'p', 'p', 'h2', 'list', 'list', 'code', 'image'])
  assert.match(b[0].html, /1行目<br>2行目 \*星\* と snake_case と <a href="https:\/\/example.com\/a_\(b\)">リンク<\/a> と <code>code<\/code>/)
  assert.match(b[1].html, /# 見出しではない/)
  assert.match(b[2].html, /2025\. 年号/)
  assert.match(b[4].html, /<li>- b<\/li>/)
  assert.match(b[6].html, /x = 1\n```/)
  assert.equal(b[7].src, 'proj/0123456789ab.webp')
  assert.equal(b[7].caption, 'キャプション')
  assert.equal(images[0].name, '0123456789ab.webp')
})

test('決まりにないブロックと装飾は止める', () => {
  for (const blocks of [
    [p(t('太字', { bold: true }))],
    [p(t('赤', { color: 'red' }))],
    [blk('heading_1', { rich_text: [t('x')] })],
    [blk('heading_3', { rich_text: [t('x')] })],
    [blk('quote', { rich_text: [t('x')] })],
    [blk('bulleted_list_item', { rich_text: [t('x')] }, { has_children: true })],
    [blk('toggle', { rich_text: [t('x')] })],
    [p({ type: 'mention', mention: {}, annotations: t('').annotations, plain_text: '@x' })],
  ])
    assert.throws(() => blocksToMd(blocks, 't', 's'), ContentError, blocks[0].type)
})

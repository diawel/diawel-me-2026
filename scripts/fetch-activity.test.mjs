import test from 'node:test'
import assert from 'node:assert/strict'
import { githubUpdated, ogTitle, viaOf, changeLine, jstDate } from './fetch-activity.mjs'

test('URLで取得の方法を選ぶ', () => {
  assert.equal(viaOf('https://github.com/diawel/lucimo'), 'github')
  assert.equal(viaOf('https://github.com/diawel/lucimo/tree/main'), 'ogp')
  assert.equal(viaOf('https://zenn.dev/diawel/articles/dc66203c49d153'), 'zenn')
  assert.equal(viaOf('https://note.com/diawel/n/nfce54e054e77'), 'note')
  assert.equal(viaOf('https://makerworld.com/en/models/1'), 'ogp')
  assert.equal(viaOf('https://www.youtube.com/watch?v=abc'), 'youtube')
  assert.equal(viaOf('https://youtu.be/abc'), 'youtube')
})

test('GitHubの更新日は、先端のSHAにしたpushの時刻。なければコミットの日付', () => {
  const act = [
    { after: '0000', activity_type: 'branch_deletion', timestamp: '2026-11-19T13:33:08Z' },
    { after: 'aaaa', activity_type: 'push', timestamp: '2026-11-19T15:30:00Z' },
  ]
  assert.equal(githubUpdated(act, 'aaaa', '2026-01-01T00:00:00Z'), '2026-11-20') // 日本時間で日をまたぐ
  assert.equal(githubUpdated(act, 'bbbb', '2026-01-01T00:00:00Z'), '2026-01-01')
  assert.equal(jstDate('2026-07-19T11:05:37.545+09:00'), '2026-07-19')
})

test('OGPの題', () => {
  assert.equal(ogTitle('<meta content="A &amp; B" property="og:title"><title>x</title>'), 'A & B')
  assert.equal(ogTitle('<head><title>\n  題  </title></head>'), '題')
  assert.equal(ogTitle('<p>なし</p>'), undefined)
})

test('変わったところの1行', () => {
  assert.equal(changeLine('k', { title: 'diawel/x', ref: 'aaaaaaa111' }, { title: 'diawel/x', ref: 'bbbbbbb222' }), 'diawel/x aaaaaaa → bbbbbbb')
  assert.equal(changeLine('k', { title: 't', updated: '2026-01-01' }, { title: 't', updated: '2026-02-01' }), 't：updated 2026-01-01 → 2026-02-01')
  assert.equal(changeLine('k', { title: 't' }, { title: 't' }), null)
  assert.equal(changeLine('k', undefined, { title: 't' }), '＋ t（k）')
  assert.equal(changeLine('https://github.com/diawel/x', { title: 'diawel/x', service: 'GitHub' }, undefined), '－ GitHubのリンクを1件外しました')
})

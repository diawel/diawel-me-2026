import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { units, mirror, pack, assemble, commit } from './publish.mjs'

test('units：前の区切りは崩れず、最新7回はまとめない', () => {
  assert.deepEqual(units(3), [[1, 1], [2, 2], [3, 3]])
  assert.deepEqual(units(14).slice(0, 1), [[1, 7]])
  assert.equal(units(14).length, 8)
  assert.deepEqual(units(7 + 343 + 49 + 7 + 2).slice(0, 3), [[1, 343], [344, 392], [393, 399]])
  for (let n = 1; n < 800; n++) {
    const u = units(n)
    assert.equal(u.at(-1)[1], n)
    u.forEach(([s, e], i) => assert.equal(s, i ? u[i - 1][1] + 1 : 1))
    assert.ok(u.slice(-7).every(([s, e]) => s === e))
    // 次の回で消える区切りは、どれも新しい1つの区切りにまとまる（ほかはそのまま）
    const next = new Set(units(n + 1).map(String))
    const gone = u.filter((x) => !next.has(String(x)))
    if (gone.length) assert.ok(units(n + 1).some(([s, e]) => gone.every(([a, b]) => s <= a && b <= e)))
  }
})

test('dumb HTTP で clone でき、取り直すと前回の pack をそのまま使う', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-'))
  const repo = path.join(tmp, 'repo')
  const out = path.join(tmp, 'git')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  let manifest = []
  for (let i = 1; i <= 9; i++) {
    fs.writeFileSync(path.join(repo, `f${i}.txt`), `${i}\n`)
    assert.ok(commit(repo, { subject: `c${i}` }))
  }
  assert.equal(commit(repo, { subject: 'empty' }), false)
  manifest = pack(repo, manifest)
  assemble(repo, manifest, out)
  assert.deepEqual(manifest.map((u) => [u.start, u.end]), units(9))

  const server = http.createServer((req, res) => {
    const f = path.join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (!f.startsWith(out) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return res.writeHead(404).end()
    res.end(fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}`
  const gitAsync = (...a) => promisify(execFile)('git', a) // サーバーと同じプロセスなので同期で呼ぶと詰まる
  try {
    await gitAsync('clone', '-q', url, path.join(tmp, 'clone'))
    assert.equal(fs.readFileSync(path.join(tmp, 'clone/f9.txt'), 'utf8'), '9\n')

    // 取り直して5回積む：前の7つの単発が1つにまとまり、ほかは同じ pack のまま
    const re = path.join(tmp, 're')
    const before = await mirror(url, re)
    for (let i = 10; i <= 14; i++) {
      fs.writeFileSync(path.join(re, `f${i}.txt`), `${i}\n`)
      commit(re, { subject: `c${i}` })
    }
    const after = pack(re, before)
    assert.deepEqual(after.map((u) => [u.start, u.end]), units(14))
    for (const n of [8, 9]) assert.deepEqual(after.find((u) => u.start === n).packs, before.find((u) => u.start === n).packs)
    assert.ok(!before.some((u) => u.packs.some((p) => after[0].packs.includes(p))))
    assemble(re, after, out)
    await gitAsync('-C', path.join(tmp, 'clone'), 'pull', '-q')
    assert.equal(fs.readFileSync(path.join(tmp, 'clone/f14.txt'), 'utf8'), '14\n')

    // pack が1つ欠けていれば止める
    fs.rmSync(path.join(out, 'objects/pack', after[0].packs[0]))
    await assert.rejects(mirror(url, path.join(tmp, 'broken')), /ありません/)
  } finally {
    server.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

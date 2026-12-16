// 公開用リポジトリに1回＝1コミット積み、git の dumb HTTP で配る形（public/git）に書き出す
// 使い方：node scripts/publish.mjs content|activity|rebuild [--from <URLかパス>] [--init] [--allow-remove]
//   content  … Notion から書き出したものと、増えた・消えた参照の activity（NOTION_TOKEN が要る）
//   activity … 外の値を取り直し、変わったときだけ積む
//   rebuild  … 何も積まず、配信中のものを取り込むだけ（サイトのコードだけ変えたとき）
// 作業用の木は .publish/repo（サイトのビルドは CONTENT_ROOT=.publish/repo）
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ContentError } from './prepare.mjs'
import { exportNotion } from './export-notion.mjs'
import { fetchActivity } from './fetch-activity.mjs'

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })

// ---- packのまとめ方：1回→7回→49回→343回と繰り上げ、最新7回分はまとめない ----
// 先頭からそろえて区切るので、回数が増えても前の区切りは崩れない（繰り上がるときだけ7つが1つになる）
export function units(n) {
  const out = []
  const m = Math.max(0, n - 7)
  let i = 0
  for (const s of [343, 49, 7])
    while (m - i >= s) {
      out.push([i + 1, i + s])
      i += s
    }
  for (; i < n; i++) out.push([i + 1, i + 1])
  return out
}

// units ファイル：1行に「始め 終わり 終わりのコミット pack…」
const parseUnits = (t) =>
  (t ?? '').split('\n').filter(Boolean).map((l) => {
    const [start, end, sha, ...packs] = l.split(' ')
    return { start: +start, end: +end, sha, packs }
  })

// 配信中のリポジトリのファイルを読む。URL なら Access のサービストークンを付けられる。ないものは null
async function read(src, rel) {
  if (!/^https?:\/\//.test(src)) {
    const f = path.join(src, rel)
    return fs.existsSync(f) ? fs.readFileSync(f) : null
  }
  const headers = process.env.CF_ACCESS_CLIENT_ID ? { 'CF-Access-Client-Id': process.env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': process.env.CF_ACCESS_CLIENT_SECRET } : {}
  const r = await fetch(`${src.replace(/\/$/, '')}/${rel}`, { headers, redirect: 'manual' })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`${src}/${rel} が ${r.status} でした`)
  return Buffer.from(await r.arrayBuffer())
}

// 配信中のリポジトリを、pack をそのままのバイトで写して作業用の木にする。前回の pack が1つでも欠けていれば止める
export async function mirror(src, repo) {
  const refs = (await read(src, 'info/refs'))?.toString()
  const head = refs?.match(/^([0-9a-f]{40})\trefs\/heads\/main$/m)?.[1]
  if (!head) throw new Error(`${src} からリポジトリを取れません（初めてなら --init）`)
  const packs = ((await read(src, 'objects/info/packs'))?.toString() ?? '').split('\n').filter(Boolean).map((l) => l.replace(/^P /, ''))
  const manifest = parseUnits((await read(src, 'units'))?.toString())
  const listed = manifest.flatMap((u) => u.packs)
  if (listed.sort().join() !== [...packs].sort().join()) throw new Error('units と objects/info/packs の pack が合いません')

  fs.rmSync(repo, { recursive: true, force: true })
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git(repo, 'config', 'gc.auto', '0')
  const dir = path.join(repo, '.git/objects/pack')
  for (const p of packs)
    for (const ext of ['.pack', '.idx']) {
      const rel = `objects/pack/${p.replace(/\.pack$/, ext)}`
      const buf = await read(src, rel)
      if (!buf) throw new Error(`前回の ${rel} がありません`)
      fs.writeFileSync(path.join(dir, path.basename(rel)), buf)
    }
  git(repo, 'update-ref', 'refs/heads/main', head)
  git(repo, 'fsck', '--connectivity-only', '--no-dangling')
  const commits = git(repo, 'rev-list', '--reverse', 'main').trim().split('\n')
  for (const u of manifest) if (commits[u.end - 1] !== u.sha) throw new Error(`units の ${u.start}〜${u.end} が履歴と合いません`)
  git(repo, 'reset', '-q', '--hard')
  return manifest
}

// 区切りごとに、その範囲で増えたオブジェクトだけの pack を作る。前回と同じ区切りは前回の pack をそのまま使う
export function pack(repo, manifest) {
  const commits = git(repo, 'rev-list', '--reverse', 'main').trim().split('\n')
  const old = new Map(manifest.map((u) => [`${u.start} ${u.end} ${u.sha}`, u]))
  return units(commits.length).map(([start, end]) => {
    const sha = commits[end - 1]
    const hit = old.get(`${start} ${end} ${sha}`)
    if (hit) return hit
    const objs = git(repo, 'rev-list', '--objects', sha, ...(start > 1 ? [`^${commits[start - 2]}`] : []))
    const names = execFileSync('git', ['-C', repo, 'pack-objects', '-q', '--max-pack-size=16m', path.resolve(repo, '.git/objects/pack/pack')], { input: objs, encoding: 'utf8' })
    return { start, end, sha, packs: names.trim().split('\n').map((h) => `pack-${h}.pack`) }
  })
}

// dumb HTTP で配るファイルだけを out に並べる
export function assemble(repo, manifest, out) {
  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(path.join(out, 'objects/pack'), { recursive: true })
  fs.mkdirSync(path.join(out, 'objects/info'))
  fs.mkdirSync(path.join(out, 'info'))
  const packs = manifest.flatMap((u) => u.packs)
  for (const p of packs)
    for (const ext of ['.pack', '.idx']) {
      const f = p.replace(/\.pack$/, ext)
      fs.copyFileSync(path.join(repo, '.git/objects/pack', f), path.join(out, 'objects/pack', f))
      // Workers の静的ファイルは1つ25MiBまで
      if (fs.statSync(path.join(out, 'objects/pack', f)).size > 24 * 2 ** 20) throw new ContentError(`${f} が24MiBを超えました。大きすぎるファイルがないか見てください`)
    }
  fs.writeFileSync(path.join(out, 'HEAD'), 'ref: refs/heads/main\n')
  fs.writeFileSync(path.join(out, 'info/refs'), `${git(repo, 'rev-parse', 'main').trim()}\trefs/heads/main\n`)
  fs.writeFileSync(path.join(out, 'objects/info/packs'), `${packs.map((p) => `P ${p}\n`).join('')}\n`)
  fs.writeFileSync(path.join(out, 'units'), manifest.map((u) => `${u.start} ${u.end} ${u.sha} ${u.packs.join(' ')}\n`).join(''))
}

const BOT = ['diawel.me[bot]', 'noreply@diawel.me']

// 変わっていれば1コミット積んで true
export function commit(repo, { subject, body, author = BOT, authorDate }) {
  git(repo, 'add', '-A')
  if (spawnSync('git', ['-C', repo, 'diff', '--cached', '--quiet']).status === 0) return false
  const env = { ...process.env, TZ: 'Asia/Tokyo', GIT_AUTHOR_NAME: author[0], GIT_AUTHOR_EMAIL: author[1], GIT_COMMITTER_NAME: BOT[0], GIT_COMMITTER_EMAIL: BOT[1] }
  if (authorDate) env.GIT_AUTHOR_DATE = authorDate
  else delete env.GIT_AUTHOR_DATE
  delete env.GIT_COMMITTER_DATE
  execFileSync('git', ['-C', repo, 'commit', '-q', '--no-verify', '-F', '-'], { input: body ? `${subject}\n\n${body}\n` : `${subject}\n`, env })
  return true
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const kind = args[0]
  const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : 'https://diawel.me/git'
  if (!['content', 'activity', 'rebuild'].includes(kind) || (kind === 'content' && !process.env.NOTION_TOKEN)) {
    console.error('使い方：[NOTION_TOKEN=…] node scripts/publish.mjs content|activity|rebuild [--from <URLかパス>] [--init] [--allow-remove]')
    process.exit(2)
  }
  const site = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
  const repo = path.join(site, '.publish/repo')
  const out = path.join(site, 'public/git')
  try {
    let manifest = []
    if (args.includes('--init')) {
      // 配信中のものを上書きしないよう、取れてしまうなら止める
      if (/\trefs\/heads\/main$/m.test((await read(from, 'info/refs').catch(() => null))?.toString())) throw new Error(`${from} にもうリポジトリがあります。--init は外してください`)
      fs.rmSync(repo, { recursive: true, force: true })
      execFileSync('git', ['init', '-q', '-b', 'main', repo])
      git(repo, 'config', 'gc.auto', '0')
    } else manifest = await mirror(from, repo)

    let done = false
    if (kind === 'content') {
      const r = await exportNotion(repo, { allowRemove: args.includes('--allow-remove') })
      const { changes, warnings } = await fetchActivity(repo)
      for (const w of warnings) console.error(`取れなかった: ${w}`)
      const lines = [r.removed.length && `消したプロジェクト：${r.removed.join('、')}`, ...changes].filter(Boolean)
      done = commit(repo, { subject: 'content を公開', body: lines.join('\n'), author: ['Diawel', 'contact@diawel.me'], authorDate: process.env.PUBLISHED_AT })
    } else if (kind === 'activity') {
      const { changes, warnings } = await fetchActivity(repo, { refresh: true })
      for (const w of warnings) console.error(`取れなかった（前の値のまま）: ${w}`)
      done = commit(repo, { subject: 'activity を更新', body: changes.join('\n') })
    }
    if (!done && kind !== 'rebuild') console.log('変わったものはありません')
    // GitHub Actions に、積んだかどうかを渡す（積んでいなければデプロイしない）
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${done}\n`)
    if (spawnSync('git', ['-C', repo, 'rev-parse', '-q', '--verify', 'main']).status !== 0) process.exit(0) // まだ1つも積んでいない

    manifest = pack(repo, manifest)
    assemble(repo, manifest, out)
    await mirror(out, path.join(site, '.publish/check')) // 書き出したものだけで取り直せるか
    fs.rmSync(path.join(site, '.publish/check'), { recursive: true })
    console.log(`${done ? '積みました' : 'そのまま'}：${git(repo, 'log', '-1', '--format=%h %s').trim()}（pack ${manifest.flatMap((u) => u.packs).length}個）`)
  } catch (e) {
    console.error(e instanceof ContentError ? `内容の決まりに合いません\n  ${e.message}` : `止めました：${e.message}`)
    process.exit(1)
  }
}

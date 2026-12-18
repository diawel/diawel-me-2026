// Notionのプロジェクトのデータベースから、「公開」にチェックが入った行を content/projects/<slug>.md と画像に書き出す。
// 活動のデータベースの「公開」の行は content/activities.json に書き出す。
// 本文は決めた部分集合のブロックだけを受け付け、ほかのブロックや装飾があれば止める（prepare.mjs と同じ決まり）。
// Notionの画像のURLは時間がたつと切れるので、必ずダウンロードしてリポジトリに置く。
// 使い方：NOTION_TOKEN=… node scripts/export-notion.mjs <公開用リポジトリのパス>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import sharp from 'sharp'
import { ContentError, STATUSES } from './prepare.mjs'
import { github, GITHUB_REPO } from './fetch-activity.mjs'

export const PROJECTS = '4389853c-e01e-81ed-a14a-000bcdb94c90' // Notion：Masaya > diawel.me > プロジェクト
export const ACTIVITIES = '4389853c-e01e-8171-97b6-000be9045a7f' // Notion：Masaya > diawel.me > 活動
const VERSION = '2025-09-03'
const MAX_SIDE = 2560

const fail = (where, msg) => {
  throw new ContentError(`${where}: ${msg}`)
}

async function api(method, url, body) {
  for (let i = 0; ; i++) {
    const res = await fetch(`https://api.notion.com/v1/${url}`, {
      method,
      headers: { Authorization: `Bearer ${process.env.NOTION_TOKEN}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    if (res.status === 429 && i < 5) {
      await new Promise((r) => setTimeout(r, Number(res.headers.get('retry-after') ?? 1) * 1000))
      continue
    }
    if (!res.ok) throw new Error(`Notion ${method} ${url}: ${res.status} ${await res.text()}`)
    return res.json()
  }
}

async function all(method, url, body = {}) {
  const out = []
  let cursor
  do {
    const r = method === 'POST' ? await api('POST', url, { ...body, start_cursor: cursor }) : await api('GET', `${url}?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`)
    out.push(...r.results)
    cursor = r.has_more ? r.next_cursor : undefined
  } while (cursor)
  return out
}

// ---- 文字（rich text）→ Markdown ----
// 装飾は、文中リンクとインラインコードだけ。太字・斜体・取り消し線・下線・色・メンション・数式は止める
const escMd = (s) => s.replace(/[\\`*_[\]<>|~&]/g, '\\$&')
// 行の頭の # - + = や 1. は見出しやリストに読まれるので、逃がす
const escLineStart = (md) => md.replace(/(^|\\\n)([#+=-]|\d+(?=[.)]))/g, (_, a, b) => (/\d/.test(b) ? `${a}${b}\\` : `${a}\\${b}`))
export function richToMd(rich, where) {
  return rich
    .map((t) => {
      if (t.type !== 'text') fail(where, `使えない文字の種類があります（${t.type}）: ${t.plain_text}`)
      const a = t.annotations
      for (const k of ['bold', 'italic', 'strikethrough', 'underline']) if (a[k]) fail(where, `太字などの装飾は使えません（${k}）: ${t.plain_text}`)
      if (a.color !== 'default') fail(where, `文字の色は使えません: ${t.plain_text}`)
      const s = t.text.content
      if (a.code) {
        if (t.text.link) fail(where, `インラインコードにリンクは付けられません: ${s}`)
        if (s.includes('\n')) fail(where, `インラインコードの中では改行できません: ${s}`)
        const tick = s.includes('`') ? '``' : '`'
        return `${tick}${tick === '``' ? ` ${s} ` : s}${tick}`
      }
      const md = escMd(s).replace(/\n/g, '\\\n')
      return t.text.link ? `[${md}](<${t.text.link.url}>)` : md
    })
    .join('')
}

const plain = (rich) => rich.map((t) => t.plain_text).join('')

// ---- 本文のブロック → Markdown ----
// 段落・見出し（Notionの「見出し2」だけ）・箇条書き・番号付き（入れ子なし）・コードブロック・画像（キャプションは任意）
// images には { block, url, name } を積み、呼んだ側でダウンロードする
export function blocksToMd(blocks, where, slug, images = []) {
  const out = []
  let prevList = null
  for (const b of blocks) {
    const w = `${where}（${b.type}）`
    const list = b.type === 'bulleted_list_item' ? '-' : b.type === 'numbered_list_item' ? '1.' : null
    if (list && b.has_children) fail(w, 'リストは入れ子にできません')
    if (!list && b.has_children) fail(w, '中にブロックを入れられるのはページの直下だけです')
    // 種類の違うリストのあいだと、リストのあとには空行を入れる
    if (out.length && !(list && list === prevList)) out.push('')
    prevList = list
    const d = b[b.type]
    if (b.type === 'paragraph') {
      if (!d.rich_text.length) {
        out.pop() // 空の段落は区切りとして読むだけ
        continue
      }
      out.push(escLineStart(richToMd(d.rich_text, w)))
    } else if (b.type === 'heading_2') {
      if (d.is_toggleable) fail(w, '折りたためる見出しは使えません')
      out.push(`## ${richToMd(d.rich_text, w).replace(/\\\n/g, ' ')}`)
    } else if (list) {
      out.push(`${list} ${escLineStart(richToMd(d.rich_text, w))}`)
    } else if (b.type === 'code') {
      const text = plain(d.rich_text)
      const fence = '```' + '`'.repeat(Math.max(0, ...(text.match(/`{3,}/g) ?? []).map((m) => m.length - 2)))
      out.push(fence, text, fence)
    } else if (b.type === 'image') {
      const url = d.type === 'file' ? d.file.url : d.external.url
      // ファイルの名前は、Notionのファイルごとの識別子から作る。画像を差し替えると名前も変わる
      const id = d.type === 'file' ? new URL(url).pathname.split('/').at(-2) : b.id
      const name = `${id.replace(/-/g, '').slice(-12)}.jpg` // IDの頭は時刻なので、ランダムな末尾を使う
      images.push({ block: b.id, url, name })
      out.push(`![${escMd(plain(d.caption)).replace(/\n/g, ' ')}](${slug}/${name})`)
    } else {
      fail(w, `本文に使えないブロックがあります（${b.type}）`)
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// ---- プロパティ ----
const prop = (page, name, type) => {
  const p = page.properties[name]
  if (!p) fail(`Notion「${plain(page.properties['名前']?.title ?? [])}」`, `プロパティ「${name}」がありません`)
  if (p.type !== type) fail(`Notion「${name}」`, `プロパティの型が ${type} ではありません（${p.type}）`)
  return p[type]
}
const text = (page, name) => plain(prop(page, name, 'rich_text')).trim()
const dateOnly = (d, where) => {
  if (!d) return null
  if (d.start.length !== 10 || d.end) fail(where, '日付は日だけ（時刻・終了日なし）で入れてください')
  return d.start
}

const pageCache = new Map()
const linkPage = (id) => pageCache.get(id) ?? pageCache.set(id, api('GET', `pages/${id}`)).get(id)
const linkUrl = (p) => plain(prop(p, 'URL', 'title')).trim()
const trashed = (p) => p.in_trash || p.archived

// GitHubのリポジトリは、GitHubの公開設定に従う。外から見えると確かめられたものだけ出す（404なら非公開として扱う）。
// ほかのエラーで決められなければ止める。GitHub以外のURLはいつも公開
const publicCache = new Map()
async function isPublic(url) {
  const m = url.match(GITHUB_REPO)
  if (!m) return true
  if (!publicCache.has(url))
    publicCache.set(
      url,
      fetch(`https://api.github.com/repos/${m[1]}/${m[2]}`, { headers: process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {} }).then(async (res) => {
        if (res.status === 404) return false
        if (!res.ok) throw new Error(`GitHubのリポジトリが公開かどうか分かりません（${res.status}）`)
        return !(await res.json()).private
      }),
    )
  return publicCache.get(url)
}

const linkCache = new Map()
async function linkItem(id, where) {
  if (!linkCache.has(id)) {
    const p = await linkPage(id)
    // ゴミ箱のリンクはリレーションに残っていても出さない。非公開のリポジトリはURLも存在も書かない（日付だけ exportHidden で使う）
    if (trashed(p)) return linkCache.set(id, null).get(id)
    const url = linkUrl(p)
    if (!/^https?:\/\//.test(url)) fail(where, `リンクのURLが正しくありません: ${url}`)
    if (!(await isPublic(url))) return linkCache.set(id, null).get(id)
    const item = { url }
    const title = text(p, 'タイトル')
    const service = text(p, 'サービス')
    const published = dateOnly(prop(p, '公開日', 'date'), where)
    if (title) item.title = title
    if (service) item.service = service
    if (published) item.published = published
    linkCache.set(id, Object.keys(item).length === 1 ? url : item)
  }
  return linkCache.get(id)
}

const RELATIONS = [
  ['services', 'サービス'],
  ['articles', '記事'],
  ['videos', '動画'],
  ['repositories', 'リポジトリ'],
  ['models', '3Dモデル'],
  ['links', '関連リンク'],
]

export async function projectToFile(page) {
  const title = plain(prop(page, '名前', 'title')).trim()
  const where = `Notion「${title}」`
  const slug = text(page, 'slug')
  if (!/^[a-z0-9-]+$/.test(slug)) fail(where, `slug は a-z・0-9・- だけ使えます: ${slug}`)
  const summary = text(page, '概要')
  if (summary.includes('\n')) fail(where, '概要は改行なしで書いてください')
  const status = prop(page, '状態', 'select')?.name
  if (!STATUSES.includes(status)) fail(where, `状態は ${STATUSES.join('・')} のどれかです: ${status}`)
  const started = dateOnly(prop(page, '開始', 'date'), where)
  for (const [k, v] of [['名前', title], ['概要', summary], ['開始', started]]) if (!v) fail(where, `${k} がありません`)

  const fm = { title, summary }
  if (prop(page, 'ピン', 'checkbox')) fm.pinned = true
  fm.status = status
  const tags = prop(page, 'タグ', 'multi_select').map((t) => t.name)
  if (tags.length) fm.tags = tags
  fm.started = started
  for (const [key, name] of RELATIONS) {
    const rel = prop(page, name, 'relation')
    if (page.properties[name].has_more) fail(where, `「${name}」が25件を超えています`)
    const items = (await Promise.all(rel.map((r) => linkItem(r.id, `${where}の${name}`)))).filter(Boolean)
    if (items.length) fm[key] = items
  }

  const images = []
  const body = blocksToMd(await all('GET', `blocks/${page.id}/children`), where, slug, images)
  const yaml = YAML.stringify(fm, { lineWidth: 0 })
  return { slug, md: `---\n${yaml}---\n${body.trim() ? body : ''}`, images }
}

// 画像はメタデータを消し、長い辺を2560pxまでに縮小した高画質のJPEGにする。名前が同じなら同じ画像なので、取り直さない
async function saveImage(img, dir) {
  const out = path.join(dir, img.name)
  if (fs.existsSync(out)) return
  const res = await fetch(img.url)
  if (!res.ok) throw new Error(`画像を取れませんでした: ${res.status} ${img.block}`)
  fs.mkdirSync(dir, { recursive: true })
  await sharp(Buffer.from(await res.arrayBuffer()))
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(out)
}

// ---- 非公開のリポジトリ ----
// リポジトリの名前も存在も公開用リポジトリに出さず、更新日だけを activity/updated.json（slug → 日付）に書く。
// 読むのは PRIVATE_GITHUB_TOKEN（対象のリポジトリの Contents を読めるだけのトークン）。取れなければ前の値のまま。
// 変わっても、コミットのメッセージには書かない
export async function exportHidden(root) {
  const file = path.join(root, 'activity/updated.json')
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const next = {}
  const warnings = []
  for (const page of await all('POST', `data_sources/${PROJECTS}/query`, { filter: { property: '公開', checkbox: { equals: true } } })) {
    const slug = text(page, 'slug')
    const urls = []
    for (const [, name] of RELATIONS)
      for (const r of prop(page, name, 'relation')) {
        const p = await linkPage(r.id)
        if (!trashed(p) && !(await isPublic(linkUrl(p)))) urls.push(linkUrl(p))
      }
    const dates = []
    for (const url of urls) {
      try {
        dates.push((await github(url.match(GITHUB_REPO), url, process.env.PRIVATE_GITHUB_TOKEN)).updated)
      } catch (e) {
        warnings.push(`${slug}: 非公開のリンクの日付を取れませんでした（${e.message.split(' ')[0]}）`)
        if (old[slug]) dates.push(old[slug])
      }
    }
    const d = dates.sort().at(-1)
    if (d) next[slug] = d
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const keys = Object.keys(next).sort()
  fs.writeFileSync(file, keys.length ? `{\n${keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(next[k])}`).join(',\n')}\n}\n` : '{}\n')
  console.log(`非公開のリンクの日付：${keys.length}件のプロジェクト（${keys.join("、")}）`)
  return { warnings }
}

export async function exportNotion(root) {
  const projDir = path.join(root, 'content/projects')
  const pages = await all('POST', `data_sources/${PROJECTS}/query`, { filter: { property: '公開', checkbox: { equals: true } } })
  const files = []
  for (const page of pages) files.push(await projectToFile(page))
  const slugs = new Set()
  for (const f of files) {
    if (slugs.has(f.slug)) fail(`slug「${f.slug}」`, '同じ slug のプロジェクトが2つあります')
    slugs.add(f.slug)
  }

  // 公開を外したか slug を変えたページは消す（コミットのメッセージに残る）
  fs.mkdirSync(projDir, { recursive: true })
  const gone = fs.readdirSync(projDir).filter((f) => f.endsWith('.md') && !slugs.has(f.slice(0, -3)))

  for (const f of files) {
    const dir = path.join(projDir, f.slug)
    for (const img of f.images) await saveImage(img, dir)
    // 本文から外れた画像は消す
    const used = new Set(f.images.map((i) => i.name))
    if (fs.existsSync(dir)) for (const x of fs.readdirSync(dir)) if (!used.has(x)) fs.rmSync(path.join(dir, x))
    if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir)
    fs.writeFileSync(path.join(projDir, `${f.slug}.md`), f.md)
  }
  for (const g of gone) {
    fs.rmSync(path.join(projDir, g))
    fs.rmSync(path.join(projDir, g.slice(0, -3)), { recursive: true, force: true })
  }

  // 活動は content/activities.json に新しい順で。日付は年月だけ使う（Notionでは日を1日にしておく）
  const acts = []
  for (const page of await all('POST', `data_sources/${ACTIVITIES}/query`, { filter: { property: '公開', checkbox: { equals: true } } })) {
    const title = plain(prop(page, '名前', 'title')).trim()
    const where = `Notion 活動「${title}」`
    const url = prop(page, 'URL', 'url')
    const date = prop(page, '年月', 'date')?.start
    if (!title || !date) fail(where, '名前か年月がありません')
    // URLはなくてもよい（リンクなしで出す）
    acts.push({ date: date.slice(0, 7), title, ...(url && { url }) })
  }
  acts.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'ja'))
  fs.writeFileSync(path.join(root, 'content/activities.json'), `[\n${acts.map((a) => `  ${JSON.stringify(a)}`).join(',\n')}\n]\n`)

  return { written: files.map((f) => f.slug), removed: gone.map((g) => g.slice(0, -3)), activities: acts.length }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2]
  if (!root || !process.env.NOTION_TOKEN) {
    console.error('使い方：NOTION_TOKEN=… node scripts/export-notion.mjs <公開用リポジトリのパス>')
    process.exit(2)
  }
  try {
    const r = await exportNotion(path.resolve(root))
    console.log(`export: ${r.written.length} projects・${r.activities} activities${r.removed.length ? `、消したもの ${r.removed.join(', ')}` : ''}`)
  } catch (e) {
    if (e instanceof ContentError) {
      console.error(`内容の決まりに合いません\n  ${e.message}`)
      process.exit(1)
    }
    throw e
  }
}

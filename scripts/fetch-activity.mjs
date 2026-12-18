// プロジェクトが参照するURL（記事・リポジトリ・3Dモデル）の外の情報を取り、activity/links.json に書く。
// URLで照合して、決めたサイトは専用の取得、ほかはOGP。結果は title / service / published / updated / ref と、取った方法 via。
//   ふだん（contentのpublish）：増えたURLだけ取り、消えたURLは落とす。前からあるURLは前の値のまま。
//     新しいURLで何も取れず、手書きの title もなければ止める
//   --refresh（activityのpublish）：全部取り直す。取れなかったURLは前の値のまま
// 変わったところを1行ずつ出す（コミットメッセージに使う）。確認した日時は書かない
// 使い方：node scripts/fetch-activity.mjs <公開用リポジトリのパス> [--refresh]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import { ContentError, normalizeUrl, serviceOf } from './prepare.mjs'

const KEYS = ['services', 'articles', 'videos', 'repositories', 'models', 'links']
const UA = { 'User-Agent': 'diawel.me-activity' }

// 日付は日本時間の日だけ
export const jstDate = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' })

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { ...UA, ...headers } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json()
}

// ---- GitHub：デフォルトブランチの先端のSHAと、そのSHAにしたpushかPRのマージをGitHubが受け取った時刻 ----
// activity に記録がない（2023年3月ごろより前）ときだけコミットの日付。pushed_at・updated_at は使わない
export function githubUpdated(activity, sha, commitDate) {
  const hit = activity.find((a) => a.after === sha && ['push', 'pr_merge', 'force_push'].includes(a.activity_type))
  return jstDate(hit ? hit.timestamp : commitDate)
}

// token は、非公開のリポジトリを読むとき（export-notion.mjs の exportHidden）だけ別のものを渡す
export async function github([, owner, repo], _url, token = process.env.GITHUB_TOKEN) {
  const h = token ? { Authorization: `Bearer ${token}` } : {}
  const r = await getJson(`https://api.github.com/repos/${owner}/${repo}`, h)
  const head = await getJson(`https://api.github.com/repos/${r.full_name}/commits/${encodeURIComponent(r.default_branch)}`, h)
  const activity = await getJson(`https://api.github.com/repos/${r.full_name}/activity?ref=${encodeURIComponent(`refs/heads/${r.default_branch}`)}&per_page=100`, h).catch(() => [])
  return { title: r.full_name, service: 'GitHub', updated: githubUpdated(activity, head.sha, head.commit.committer.date), ref: head.sha }
}

// ---- Zenn：published_at と body_updated_at ----
async function zenn([, slug]) {
  const { article: a } = await getJson(`https://zenn.dev/api/articles/${slug}`)
  return { title: a.title, service: 'Zenn', published: jstDate(a.published_at), updated: a.body_updated_at ? jstDate(a.body_updated_at) : undefined }
}

// ---- note：publish_at だけ（あとから直しても更新日は変わらない） ----
async function note([, key]) {
  const { data: d } = await getJson(`https://note.com/api/v3/notes/${key}`)
  return { title: d.name, service: 'note', published: jstDate(d.publish_at) }
}

// ---- YouTube：oEmbed の題（ページはCookieの同意画面などで題が取れないことがある） ----
async function youtube(_, url) {
  const o = await getJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`)
  return { title: o.title, service: 'YouTube' }
}

// ---- ほか：OGPの og:title、なければ <title> ----
const unescape = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|#39);/gi, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e.toLowerCase()] ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)))
export function ogTitle(html) {
  for (const m of html.matchAll(/<meta\s[^>]*>/gi)) {
    if (/(?:property|name)=["']og:title["']/i.test(m[0])) {
      const c = m[0].match(/content=["']([^"']*)["']/i)
      if (c && c[1].trim()) return unescape(c[1].trim())
    }
  }
  const t = html.match(/<title[^>]*>([^<]*)<\/title>/i)
  return t && t[1].trim() ? unescape(t[1].trim().replace(/\s+/g, ' ')) : undefined
}

async function ogp(_, url) {
  const res = await fetch(url, { headers: UA, redirect: 'follow' })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return { title: ogTitle(await res.text()), service: serviceOf(url) }
}

export const GITHUB_REPO = /^https:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i
const FETCHERS = [
  ['github', GITHUB_REPO, github],
  ['zenn', /^https:\/\/zenn\.dev\/[^/]+\/articles\/([^/#?]+)/i, zenn],
  ['note', /^https:\/\/note\.com\/[^/]+\/n\/(n[0-9a-z]+)/i, note],
  ['youtube', /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch|shorts\/|live\/)|youtu\.be\/)/i, youtube],
]
export const viaOf = (url) => FETCHERS.find(([, re]) => re.test(url))?.[0] ?? 'ogp'

export async function fetchOne(url) {
  const [via, re, run] = FETCHERS.find(([, r]) => r.test(url)) ?? ['ogp', null, ogp]
  const got = await run(re ? url.match(re) : null, url)
  const out = Object.fromEntries(Object.entries(got).filter(([, v]) => v))
  // 題が取れなければ、何も取れなかったのと同じに扱う
  return out.title ? { ...out, via } : null
}

// 変わったところの1行。GitHubは「owner/repo 旧SHA → 新SHA」
export function changeLine(key, old, now) {
  if (!old) return `＋ ${now.title}（${key}）`
  // 外したリンクは名前を書かない（非公開にしたリポジトリの名前を残さないため）
  if (!now) return `－ ${old.service ?? 'リンク'}のリンクを1件外しました`
  if (old.ref && now.ref && old.ref !== now.ref) return `${now.title} ${old.ref.slice(0, 7)} → ${now.ref.slice(0, 7)}`
  const diff = ['title', 'service', 'published', 'updated', 'ref', 'via'].filter((k) => old[k] !== now[k]).map((k) => `${k} ${old[k] ?? '（なし）'} → ${now[k] ?? '（なし）'}`)
  return diff.length ? `${now.title}：${diff.join('、')}` : null
}

// content/projects/*.md の frontmatter から、参照しているURLと手書きの title を集める
function collectRefs(root) {
  const dir = path.join(root, 'content/projects')
  const refs = new Map()
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const fm = YAML.parse(fs.readFileSync(path.join(dir, f), 'utf8').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '', { schema: 'core' }) ?? {}
    for (const k of KEYS)
      for (const it of fm[k] ?? []) {
        const own = typeof it === 'string' ? { url: it } : it
        const key = normalizeUrl(own.url)
        // サービスは題が取れなくても置き場所の名前で出せるので止めない
        refs.set(key, { url: own.url, manualTitle: refs.get(key)?.manualTitle || !!own.title || k === 'services', file: f })
      }
  }
  return refs
}

export async function fetchActivity(root, { refresh = false } = {}) {
  const file = path.join(root, 'activity/links.json')
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const refs = collectRefs(root)
  const next = {}
  const changes = []
  const warnings = []
  for (const [key, ref] of [...refs].sort(([a], [b]) => a.localeCompare(b))) {
    if (old[key] && !refresh) {
      next[key] = old[key]
      continue
    }
    let got = null
    try {
      got = await fetchOne(ref.url)
    } catch (e) {
      warnings.push(`${key}: ${e.message}`)
    }
    if (!got) {
      if (old[key]) next[key] = old[key] // 取れなければ前の値のまま
      else if (!ref.manualTitle) throw new ContentError(`${ref.file}: ${ref.url} から何も取れませんでした。frontmatter に title を手で書けば進めます`)
      continue
    }
    next[key] = got
    const line = changeLine(key, old[key], got)
    if (line) changes.push(line)
  }
  for (const key of Object.keys(old)) if (!refs.has(key)) changes.push(changeLine(key, old[key], null))

  fs.mkdirSync(path.dirname(file), { recursive: true })
  const keys = Object.keys(next).sort()
  fs.writeFileSync(file, keys.length ? `{\n${keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(next[k])}`).join(',\n')}\n}\n` : '{}\n')
  return { changes, warnings }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2]
  if (!root) {
    console.error('使い方：node scripts/fetch-activity.mjs <公開用リポジトリのパス> [--refresh]')
    process.exit(2)
  }
  try {
    const { changes, warnings } = await fetchActivity(path.resolve(root), { refresh: process.argv.includes('--refresh') })
    for (const w of warnings) console.error(`取れなかった（前の値のまま）: ${w}`)
    console.log(changes.join('\n'))
  } catch (e) {
    if (e instanceof ContentError) {
      console.error(`activity を作れません\n  ${e.message}`)
      process.exit(1)
    }
    throw e
  }
}

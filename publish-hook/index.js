// Notion から押す「公開する」ページ。Access で守り、押されたら GitHub の publish（content）を起動する
// Notion は無料プランで Webhook を送れないので、Notion のページにはここへのリンクを置く
const REPO = 'diawel/diawel-me-dither'

const page = (body) =>
  new Response(
    `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>diawel.me を公開</title><style>body{font-family:system-ui,sans-serif;margin:48px 24px;line-height:1.7;max-width:560px}button{font:inherit;padding:12px 28px;margin-top:8px}label{display:block;margin-top:16px;color:#5d5d5d}</style>${body}</html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  )

// 日本時間の ISO 形式。コミットの作成者の日時になり、サイトの更新日はその日付になる
const jstNow = () => new Date(Date.now() + 9 * 3600e3).toISOString().replace(/\.\d+Z$/, '+09:00')

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (url.pathname !== '/') return new Response('Not found', { status: 404 })
    if (req.method === 'GET')
      return page(`<h1>diawel.me を公開</h1><p>Notion で「公開」にチェックした内容を、公開用リポジトリに積んでサイトに出します。</p><form method="post"><button>公開する</button><label><input type="checkbox" name="allow_remove"> 公開済みのプロジェクトが消えてもよい</label></form>`)
    if (req.method !== 'POST') return new Response(null, { status: 405 })
    // 別のサイトから送らせない
    if (req.headers.get('origin') !== url.origin) return new Response('Forbidden', { status: 403 })
    const form = await req.formData()
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/publish.yml/dispatches`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'diawel-me-publish', 'x-github-api-version': '2022-11-28' },
      body: JSON.stringify({ ref: 'main', inputs: { kind: 'content', allow_remove: String(form.has('allow_remove')), published_at: jstNow() } }),
    })
    if (!r.ok) return page(`<h1>起動できませんでした</h1><p>GitHub が ${r.status} を返しました。</p>`)
    return page(`<h1>起動しました</h1><p>数分でサイトに出ます。</p><p><a href="https://github.com/${REPO}/actions/workflows/publish.yml">進み具合（GitHub Actions）</a></p>`)
  },
}

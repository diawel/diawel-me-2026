// 検索エンジン向けのページ一覧。プロジェクトの lastmod は変更日（Notionでの編集も含む）
import site from '../data/site.json'

export function GET({ site: origin }) {
  // トップは活動も載るので、公開用リポジトリの最新のコミット日時。一覧はいちばん新しいプロジェクトの変更日
  const latest = site.projects.map((p) => p.modified).sort().at(-1)
  const pages = [['/', site.lastCommit ?? latest], ['/projects', latest], ...site.projects.map((p) => [`/projects/${p.slug}`, p.modified])]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(([p, d]) => `<url><loc>${new URL(p, origin).href}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
}

// プロジェクトのRSS。更新順で、日付は更新日（更新されると上に来る）
import site from '../data/site.json'
import { DESCRIPTION } from '../lib/site.js'

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const rfc822 = (d) => new Date(`${d}T00:00:00+09:00`).toUTCString()

export function GET({ site: origin }) {
  const home = new URL('/', origin).href
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Diawel</title>
<link>${home}</link>
<description>${esc(DESCRIPTION)}</description>
<language>ja</language>
<atom:link href="${new URL('/rss.xml', origin).href}" rel="self" type="application/rss+xml"/>
${site.projects[0] ? `<lastBuildDate>${rfc822(site.projects[0].updated)}</lastBuildDate>\n` : ''}${site.projects
    .map((p) => {
      const url = new URL(`/projects/${p.slug}`, origin).href
      return `<item><title>${esc(p.title)}</title><link>${url}</link><guid>${url}</guid><description>${esc(p.summary)}</description><pubDate>${rfc822(p.updated)}</pubDate>${p.tags.map((t) => `<category>${esc(t)}</category>`).join('')}</item>`
    })
    .join('\n')}
</channel>
</rss>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } })
}

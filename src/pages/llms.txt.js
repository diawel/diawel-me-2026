// AI向けの案内（https://llmstxt.org の形）。プロジェクトの一覧と、元の文章を取る方法
import site from '../data/site.json'
import { DESCRIPTION, GIT, MAIL, SOCIAL } from '../lib/site.js'

export function GET({ site: origin }) {
  const u = (p) => new URL(p, origin).href
  const txt = `# Diawel

> ${DESCRIPTION}作ったものを「プロジェクト」単位でまとめた個人サイトです。記事・リポジトリ・3Dモデルは、各プロジェクトのページから外部（note・Zenn・GitHub・MakerWorld）へリンクしています。

サイトの元になる文章（プロジェクトごとのMarkdown）と、外から取った情報（activity/links.json）は、\`${GIT}\` で取得できます。

## プロジェクト

${site.projects.map((p) => `- [${p.title}](${u(`/projects/${p.slug}`)}): ${p.summary}`).join('\n')}

## 活動

${site.activities.map((a) => `- ${a.url ? `[${a.title}](${a.url})` : a.title}: ${a.dateLabel}`).join('\n')}

## 連絡先

- メール: ${MAIL}
${SOCIAL.map(([n, url]) => `- ${n}: ${url}`).join('\n')}
`
  return new Response(txt, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

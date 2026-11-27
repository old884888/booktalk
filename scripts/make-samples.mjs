#!/usr/bin/env node
/**
 * 生成两本示例书，用于本地演示与冒烟测试。
 * 文本全部是原创的仿古白话，不涉及任何版权作品。
 * 用法：node scripts/make-samples.mjs [输出目录]
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(process.argv[2] ?? join(root, 'samples'))

const CHAPTERS = [
  {
    title: '第一章 渡口风雪',
    paras: [
      '那年冬天来得早。河面结了薄冰，渡口的艄公把船拴在木桩上，蹲在棚子里烤火。',
      '沈砚到的时候，天已经黑透。他从马上下来，抖了抖肩上的雪，问艄公还过不过河。艄公抬眼看了看他，又看了看他腰间那把刀，没说话。',
      '“多给三钱。”沈砚说。',
      '艄公这才站起来，把缆绳解开。船到河心，风卷着雪粒打在脸上，像细小的针。沈砚忽然问：“上个月，有没有一个穿青衫的女子从这里过河？”艄公没有回头，只说：“客官问的人，我不认得。”',
    ],
  },
  {
    title: '第二章 旧宅灯影',
    paras: [
      '对岸的镇子叫柳溪，只有一条长街。沈砚在三更敲开了一家客栈的门。',
      '掌柜的是个瘸腿的老头，提着灯照了照他的脸，忽然愣了一下，把他让进后院，说：“东厢还空着。”',
      '夜里沈砚睡不着。他听见隔壁有人在磨墨，一声一声，很轻，也很稳。他起身推窗，隔壁的灯还亮着，窗上贴着两个字：等雪。',
      '第二天早起，隔壁空了。桌上留着一张纸，纸上只画了一条河，河上一条船，船头站着一个看不清脸的人。',
    ],
  },
  {
    title: '第三章 一言不合',
    paras: [
      '柳溪的集在初五。沈砚在人群里看见了她——那件青衫，那把伞，连走路的姿势都没有变。',
      '他追上去，隔着三步停下。“我找了你半年。”他说。',
      '女子转过身，把伞抬了抬，露出一双很静的眼睛。“我知道。”她说，“可你不该来。”',
      '话没说完，街口忽然来了七八个短打的汉子，把两个人围在中间。为首的一个抱拳道：“沈爷，我们东家请您过府一叙。”',
    ],
  },
]

const TEXT = CHAPTERS.map((chapter) => `${chapter.title}\n\n${chapter.paras.join('\n\n')}`).join('\n\n') + '\n'

const OPF = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:6f1c2f0a-0000-4000-8000-000000000001</dc:identifier>
    <dc:title>渡口（示例书）</dc:title>
    <dc:creator>示例作者</dc:creator>
    <dc:language>zh-CN</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    ${CHAPTERS.map((_, index) => `<item id="c${index + 1}" href="text/ch${index + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine>
    ${CHAPTERS.map((_, index) => `<itemref idref="c${index + 1}"/>`).join('\n    ')}
  </spine>
</package>`

const NAV = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>目录</title></head>
<body><nav epub:type="toc"><ol>
${CHAPTERS.map((chapter, index) => `<li><a href="text/ch${index + 1}.xhtml">${chapter.title}</a></li>`).join('\n')}
</ol></nav></body></html>`

function chapterXhtml(title, paras) {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head>
<body>
<h1>${title}</h1>
${paras.map((para) => `<p>${para}</p>`).join('\n')}
</body></html>`
}

function makeEpub() {
  const files = {
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ),
    'OEBPS/content.opf': strToU8(OPF),
    'OEBPS/nav.xhtml': strToU8(NAV),
  }
  CHAPTERS.forEach((chapter, index) => {
    files[`OEBPS/text/ch${index + 1}.xhtml`] = strToU8(chapterXhtml(chapter.title, chapter.paras))
  })
  return zipSync(files)
}

await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, 'sample-chapters.txt'), TEXT, 'utf8')
await writeFile(join(outDir, 'sample-book.epub'), makeEpub())
console.log(`[ok] 已生成：${join(outDir, 'sample-chapters.txt')}`)
console.log(`[ok] 已生成：${join(outDir, 'sample-book.epub')}`)

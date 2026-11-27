import { buildChapterRewritePrompt } from '../pipeline/prompts/rewrite-chapter'
import { buildWholeChapterPrompt } from '../pipeline/prompts/whole-chapter'
import type { RewriteMode, StyleCard } from './types'

/**
 * 把风格卡渲染成"真的会发给模型的系统提示词"。
 * 正文与标题用占位符代替，其余一个字不改——用户看到的就是实际生效的东西，不是另一套描述。
 * R1/R2 走整章重写，模板与逐段不同，不能拿逐段的预览糊弄。
 */
export function previewSystemPrompt(style: StyleCard, mode: RewriteMode): string {
  const bundle =
    mode === 'R1' || mode === 'R2'
      ? buildWholeChapterPrompt({
          style,
          mode,
          title: '（这里放本章标题）',
          text: '（这里放要重写的本章正文）',
        })
      : buildChapterRewritePrompt({
          style,
          mode,
          title: '（这里放本章标题）',
          blocks: [{ id: 'p1', text: '（这里放要改写的正文段落）' }],
        })
  return bundle.messages.find((message) => message.role === 'system')?.content ?? ''
}

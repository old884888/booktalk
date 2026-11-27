# Disclaimer

BookTalk is a local tool for re-writing a book **you already have the right to use**
into another style, for your own reading. Please read this before you use it.

## 1. Intended use

- **Personal use only.** Use it for study, research and private reading of works you
  lawfully own.
- **Do not** use it to publish, sell, distribute, or otherwise exploit a derivative of
  a work you do not control the rights to. That is not a gray area: rewriting a
  copyrighted work and publishing the result exercises the author's exclusive right
  to prepare derivative works (in China, 《著作权法》 Article 10, the right of
  adaptation). Changing every sentence does not change that.
- Works in the **public domain** (in China: the author died more than 50 years ago)
  are fair game for any use, including distribution — subject to the law where you
  live.

## 2. Your responsibility

- You are solely responsible for the books you load and for what you do with the
  output. The authors of this software do not verify, host, or distribute any book
  content.
- If you are not sure whether you have the right to rewrite or share a text, don't.

## 3. Data and keys

- The software runs entirely on your machine. It does not upload your manuscripts to
  any server owned by this project, and it does not collect telemetry.
- The only network calls are the ones you configure: your own LLM endpoint
  (OpenAI-compatible), carrying the chapter being rewritten. No API key is ever sent
  anywhere except that endpoint.
- API keys are encrypted at rest (AES-256-GCM) with a key file stored at
  `data/secret.key` on your machine. Nothing under `data/` is part of this repository.
- This repository contains **no book content**. The sample books under `samples/` are
  original text written for testing.

## 4. No warranty

The software is provided "as is", without warranty of any kind. Model output may be
wrong, incomplete, or stylistically poor. Always read what you are going to keep.

---

## 中文摘要

本软件只用于**个人学习、研究与自用阅读**：把你合法持有的书稿改写成另一种文风，供自己读。**不要**把改写结果公开发布、售卖或分发——改写受版权保护的作品属于行使原作者的改编权，改得再彻底也一样；只有进入公有领域的作品（作者去世满 50 年）才可以随意使用。

书稿和 API Key 都只留在你自己的电脑上：软件不上传、不托管、不分发任何书籍内容，也不收集任何使用数据；唯一的网络请求发往你自己配置的模型端点。仓库里不含任何书籍内容，`samples/` 下两本示例书是为测试原创的文本。

软件按"现状"提供，不附带任何担保。模型输出可能有错，保存前请自己读一遍。

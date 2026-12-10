# markdown

## Overview
Markdown rendering for in-app previews: the `MarkdownPreview` component plus link-resolution helpers and small remark/rehype plugins (auto text direction, soft line breaks).

## Interface
- `MarkdownVariant`, `MarkdownPreviewProps { source, baseRel?, root?, onOpenMarkdownLink?, variant? }`, `MarkdownPreview` (memoized component) [MarkdownPreview.tsx]
- `resolveRel(baseRel, href)`, `isExternal(href)`, `isRelativeMd(href)`, `resolveLocalImageRel(baseRel, src)` [mdLinks.ts]
- `rehypeAutoDir()` [rehypeAutoDir.ts]
- `remarkSoftBreaks()` [remarkSoftBreaks.ts]

## Invariants
- No `rehype-raw` import exists in the file; code comment states react-markdown without it "renders to React elements only — no HTML sink exists" and "Keep it that way: never add rehype-raw here" [MarkdownPreview.tsx]
- `resolveRel`'s `..` can only ever pop segments the function itself pushed, so the result is always a path under the workspace root [mdLinks.ts:resolveRel]
- `resolveLocalImageRel` refuses any URI with a scheme; only extensions passing `isImagePath` are allowed; query/hash are stripped before resolving; a leading `/` is treated as workspace-root-relative, not filesystem-absolute [mdLinks.ts:resolveLocalImageRel]
- `rehypeAutoDir`'s `SKIP` set excludes `pre`/`code` subtrees from recursion, so `dir=auto` is never applied inside code [rehypeAutoDir.ts:SKIP]
- `remarkSoftBreaks`'s `walk` only splits `text` nodes containing `\n`; code/inlineCode nodes are left untouched by construction [remarkSoftBreaks.ts:walk]

## Side Effects
- Click handler calls `window.cth.openExternal?.(h)` for external links, and `onOpenMarkdownLink(resolveRel(...))` for relative `.md` links [MarkdownPreview.tsx:onClick handler]

## Verification
- Run: `npm run test:focused`

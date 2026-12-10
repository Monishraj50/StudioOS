# i18n

## Overview
Localization setup for the renderer: the i18next instance/config, RTL direction helpers, and a hook that keeps the orchestrator's display name in sync with the active locale's interpolation variables.

## Interface
- `LANGUAGES`, `LanguageCode`, `isRtlLanguage(lng)`, `directionFor(lng)`, `setGodName(name)`, `OFFERED_LANGUAGES`, `hasSavedLanguage()`, `setLanguage(lng)`, default export `i18n` instance [i18n/index.ts]
- `systemLanguageOf(wanted, offered)` [systemLanguage.ts]
- `useRtl()`, `useDirectionSync()` [useDirection.ts]
- `useGodNameSync()` [useGodNameSync.ts]

## Invariants
- `detectLanguage` reads only `localStorage`, never `navigator.language` [i18n/index.ts:detectLanguage]
- `isRtlLanguage` is an exact-match on a registered code only, not a prefix or script guess [i18n/index.ts:isRtlLanguage]
- `OFFERED_LANGUAGES` excludes locales whose resource file is still `{}` [i18n/index.ts:OFFERED_LANGUAGES]
- `systemLanguageOf` matches Chinese as Simplified only, via a regex gated on `'zh-cn'` [systemLanguage.ts:systemLanguageOf]
- `useRtl`/`useDirectionSync` derive only from `i18n.language`, never `navigator.language` or the OS [useDirection.ts]

## Side Effects
- `localStorage` get/set of the language storage key [i18n/index.ts]
- `i18n.changeLanguage(lng)` call [i18n/index.ts:setLanguage]
- `i18n.options.interpolation.defaultVariables.godName` mutation plus `i18n.emit('languageChanged', ...)` [i18n/index.ts:setGodName]
- Module-level `i18n.use(initReactI18next).init(...)` runs as an import-time side effect [i18n/index.ts]
- `document.documentElement.setAttribute('dir'/'lang')` inside a `useEffect` [useDirection.ts:useDirectionSync]
- `setGodName(name)` call inside a `useEffect` [useGodNameSync.ts:useGodNameSync]

## Verification
- Run: `npm run test:focused`

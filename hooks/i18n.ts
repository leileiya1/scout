// The words people read, in their language: English unless they chose Chinese. Each place says both, side by side,
// so nothing is ever left without words. What is kept in files (keys, step names of old records) stays as it was.
export type Lang = 'en' | 'zh'
let lang: Lang = 'en'

export const setLang = (next: string | undefined) => { lang = next === 'zh' ? 'zh' : 'en' }
export const langOf = (): Lang => lang
export const t = (zh: string, en: string) => (lang === 'zh' ? zh : en)
// A note that says something is under way ends so; it is how a busy one is told from a finished one.
export const BUSY = '…'
export const isBusy = (note: string | undefined) => note?.endsWith(BUSY) ?? false

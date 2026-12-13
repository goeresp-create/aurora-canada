var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
const FROM_HTML = { 'en-CA': 'en', 'fr-CA': 'fr', 'zh-Hant-TW': 'zh-TW', 'ja-JP': 'ja', 'ko-KR': 'ko', 'pt-BR': 'pt-BR' };
const FILE = {
    en: ['en', 'en'],
    fr: ['fr', 'fr'],
    'zh-TW': ['zh-tw', 'zhTW'],
    ja: ['ja', 'ja'],
    ko: ['ko', 'ko'],
    'pt-BR': ['pt', 'pt'],
};
const LOCALE = { en: 'en-CA', fr: 'fr-CA', 'zh-TW': 'zh-TW', ja: 'ja-JP', ko: 'ko-KR', 'pt-BR': 'pt-BR' };
const current = FROM_HTML[document.documentElement.lang] ?? 'en';
const load = async (c) => {
    const [file, name] = FILE[c];
    return (await import(__rewriteRelativeImportExtension(new URL(`../../apps/mobile/src/i18n/${file}.js`, import.meta.url).href)))[name];
};
const en = await load('en');
const table = current === 'en' ? en : await load(current);
export function language() {
    return current;
}
export function locale() {
    return LOCALE[current];
}
export function t(key, vars) {
    let s = table[key] ?? en[key] ?? key;
    if (vars)
        for (const [k, v] of Object.entries(vars))
            s = s.split(`{${k}}`).join(String(v));
    return s;
}

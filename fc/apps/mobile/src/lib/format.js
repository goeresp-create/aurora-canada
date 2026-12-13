import { language, locale } from '@/i18n';
const deviceZone = (() => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    catch {
        return undefined;
    }
})();
export function deviceTimeZone() {
    return deviceZone ?? 'UTC';
}
const h24 = () => ['zh-TW', 'ja', 'ko', 'pt-BR'].includes(language());
const clock = () => (h24() ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { hour: 'numeric', minute: '2-digit' });
const hourOnly = () => (h24() ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { hour: 'numeric' });
export function fmtTime(iso, timeZone) {
    const d = new Date(iso);
    try {
        return new Intl.DateTimeFormat(locale(), { ...clock(), timeZone }).format(d);
    }
    catch {
        return new Intl.DateTimeFormat(locale(), clock()).format(d);
    }
}
export function fmtHour(iso, timeZone) {
    const d = new Date(iso);
    try {
        return new Intl.DateTimeFormat(locale(), { ...hourOnly(), timeZone }).format(d);
    }
    catch {
        return new Intl.DateTimeFormat(locale(), hourOnly()).format(d);
    }
}
export function minutesAgo(iso, now = Date.now()) {
    return Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
}
export function fmtDateTime(iso, timeZone) {
    const opts = { month: 'short', day: 'numeric', ...clock() };
    try {
        return new Intl.DateTimeFormat(locale(), { ...opts, timeZone }).format(new Date(iso));
    }
    catch {
        return new Intl.DateTimeFormat(locale(), opts).format(new Date(iso));
    }
}

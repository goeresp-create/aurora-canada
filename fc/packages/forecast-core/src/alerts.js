import { nightOutlookScore } from "./outlook.js";
import { viewingScore } from "./viewing.js";
const ORDER = ["poor", "fair", "good", "excellent"];
const rank = (c) => ORDER.indexOf(c);
export const DEFAULT_QUIET = { start: 22, end: 7 };
export const DEFAULT_ALERT_PREFS = { enabled: false, minCategory: "good", evening: true, now: true, tomorrow: true, storm: true, quiet: DEFAULT_QUIET };
export function inQuietHours(hour, quiet) {
    const q = quiet === undefined ? DEFAULT_QUIET : quiet;
    if (!q || q.start === q.end)
        return false;
    return q.start < q.end ? hour >= q.start && hour < q.end : hour >= q.start || hour < q.end;
}
export function quietAllows(d, hour, quiet) {
    if (!d.send || !inQuietHours(hour, quiet))
        return true;
    return d.kind === "now" && d.category === "excellent";
}
export const TOMORROW_MIN_SCORE = { good: 5, excellent: 7 };
export const STORM_KP = 6;
export const STORM_LOOKAHEAD_MS = 48 * 3600000;
export const TOMORROW_HOURS = [12, 20];
export const NOW_COOLDOWN_MS = 3 * 3600000;
export const IMPROVEMENT_GAP_MS = 45 * 60000;
export const MAX_NOW_PER_NIGHT = 2;
export const EVENING_LEAD_MS = 3 * 3600000;
const DARK = new Set(["night", "astronomical-twilight"]);
export function localDate(iso, timeZone) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
    const get = (t) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
}
export function decideNowAlert(r, prefs, history, now) {
    const skip = (reason) => ({ send: false, kind: "now", reason });
    if (!prefs.enabled || !prefs.now)
        return skip("disabled");
    const v = r.now.viewing;
    if (v.status !== "ok")
        return skip("unavailable");
    if (!DARK.has(r.now.darkness))
        return skip("not-dark");
    if (r.now.aurora?.freshness !== "fresh")
        return skip("stale-aurora");
    if (v.reducedConfidence)
        return skip("low-confidence");
    if (prefs.minScore !== undefined) {
        const n = r.now;
        if (!n.cloud || !n.aurora)
            return skip("unavailable");
        const score = viewingScore({ category: v.category, darkness: n.darkness, cloudPct: n.cloud.pct, ovation: n.aurora.nearbyMax, moonlight: n.moon.light });
        if (score < prefs.minScore)
            return skip("below-threshold");
    }
    else if (rank(v.category) < rank(prefs.minCategory))
        return skip("below-threshold");
    const nightStart = r.darkWindow && "start" in r.darkWindow ? r.darkWindow.start : undefined;
    const sameNight = nightStart !== undefined && history.nightStart === nightStart;
    if (sameNight && (history.nowCountThisNight ?? 0) >= MAX_NOW_PER_NIGHT)
        return skip("night-limit");
    const last = history.lastNow;
    if (last) {
        const since = now.getTime() - Date.parse(last.at);
        const improved = rank(v.category) > rank(last.category);
        if (since < NOW_COOLDOWN_MS && !(improved && since >= IMPROVEMENT_GAP_MS))
            return skip("duplicate");
    }
    return { send: true, kind: "now", category: v.category, auroraElevated: (r.now.aurora?.nearbyMax ?? 0) >= 15 };
}
export function decideEveningAlert(r, prefs, history, now) {
    const skip = (reason) => ({ send: false, kind: "evening", reason });
    if (!prefs.enabled || !prefs.evening)
        return skip("disabled");
    const w = r.darkWindow;
    if (!w || !("start" in w))
        return skip("no-clear-dark-window");
    const untilDark = Date.parse(w.start) - now.getTime();
    if (untilDark <= 0 || untilDark > EVENING_LEAD_MS)
        return skip("outside-evening-window");
    const today = localDate(now.toISOString(), r.location.timeZone);
    if (history.lastEveningDate === today)
        return skip("already-sent-today");
    const best = r.bestSkyWindow;
    if (!best || rank(best.sky) < rank("good"))
        return skip("no-clear-dark-window");
    const g = r.geomagnetic;
    const outlook = !g ? "unknown" : g.level === "quiet" ? "quiet" : "elevated";
    return { send: true, kind: "evening", window: { start: best.start, end: best.end }, outlook };
}
function localHour(iso, timeZone) {
    return Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));
}
export function decideTomorrowAlert(nights, loc, prefs, history, now) {
    const skip = (reason) => ({ send: false, kind: "tomorrow", reason });
    if (!prefs.enabled || !prefs.tomorrow)
        return skip("disabled");
    const nowIso = now.toISOString();
    const h = localHour(nowIso, loc.timeZone);
    if (h < TOMORROW_HOURS[0] || h >= TOMORROW_HOURS[1])
        return skip("outside-tomorrow-window");
    const today = localDate(nowIso, loc.timeZone);
    if (history.lastTomorrowDate === today)
        return skip("already-sent-today");
    const tomorrow = localDate(new Date(now.getTime() + 24 * 3600000).toISOString(), loc.timeZone);
    const night = nights.find((n) => n.date === tomorrow);
    if (!night)
        return skip("unavailable");
    const score = nightOutlookScore(night, loc);
    if (score === undefined)
        return skip("unavailable");
    if (score < (prefs.minScore ?? TOMORROW_MIN_SCORE[prefs.minCategory]))
        return skip("below-threshold");
    return { send: true, kind: "tomorrow", date: tomorrow, score, sentOn: today };
}
export function decideStormWatch(kp, prefs, history, now) {
    const skip = (reason) => ({ send: false, kind: "storm", reason });
    if (!prefs.enabled || !prefs.storm)
        return skip("disabled");
    const t = now.getTime();
    const ahead = kp.bins.filter((b) => {
        const s = Date.parse(b.start);
        return s + 3 * 3600000 > t && s <= t + STORM_LOOKAHEAD_MS;
    });
    const peak = ahead.reduce((m, b) => (!m || b.kp > m.kp ? b : m), undefined);
    if (!peak || peak.kp < STORM_KP)
        return skip("no-storm");
    const last = history.lastStorm;
    if (last && Math.abs(Date.parse(last.peakStart) - Date.parse(peak.start)) < 24 * 3600000)
        return skip("duplicate");
    return { send: true, kind: "storm", peakKp: peak.kp, peakStart: peak.start };
}
export function recordAlert(history, d, r, now) {
    if (!d.send)
        return history;
    if (d.kind === "tomorrow")
        return { ...history, lastTomorrowDate: d.sentOn };
    if (d.kind === "storm")
        return { ...history, lastStorm: { at: now.toISOString(), peakStart: d.peakStart } };
    if (!r)
        return history;
    if (d.kind === "evening")
        return { ...history, lastEveningDate: localDate(now.toISOString(), r.location.timeZone) };
    const nightStart = r.darkWindow && "start" in r.darkWindow ? r.darkWindow.start : undefined;
    const sameNight = nightStart !== undefined && history.nightStart === nightStart;
    return {
        ...history,
        lastNow: { at: now.toISOString(), category: d.category },
        ...(nightStart ? { nightStart } : {}),
        nowCountThisNight: (sameNight ? (history.nowCountThisNight ?? 0) : 0) + 1,
    };
}

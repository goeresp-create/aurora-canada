import { fetchCloudWithFallback } from "./adapters/eccc-cloud.js";
import { moonAt } from "./moon.js";
import { darkHoursOnNight } from "./season.js";
const HOUR = 3600000;
export function zoneOffsetMs(utcMs, timeZone) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs));
    const get = (t) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(utcMs / 1000) * 1000;
}
function localYmd(utcMs, timeZone) {
    const d = new Date(utcMs + zoneOffsetMs(utcMs, timeZone));
    return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}
export function nightFrames(loc, now, count) {
    const [y, m, d] = localYmd(now.getTime() - 6 * HOUR, loc.timeZone);
    const out = [];
    for (let i = 0; i < count; i++) {
        const wallMidnight = Date.UTC(y, m, d + i + 1);
        const midnight = wallMidnight - zoneOffsetMs(wallMidnight, loc.timeZone);
        const ev = new Date(Date.UTC(y, m, d + i));
        out.push({ date: ev.toISOString().slice(0, 10), midnight });
    }
    return out;
}
export function kpForNight(midnight, series, outlook) {
    const from = midnight - 6 * HOUR;
    const to = midnight + 6 * HOUR;
    const bins = series?.bins.filter((b) => Date.parse(b.start) < to && Date.parse(b.start) + 3 * HOUR > from) ?? [];
    if (bins.length >= 2)
        return { max: Math.max(...bins.map((b) => b.kp)), source: "forecast" };
    const day = new Date(midnight).toISOString().slice(0, 10);
    const o = outlook?.days.find((x) => x.date === day);
    return o ? { max: o.kpMax, source: "outlook" } : undefined;
}
const nearest3h = (ms) => new Date(Math.round(ms / (3 * HOUR)) * 3 * HOUR).toISOString().replace(".000Z", "Z");
export async function buildNights(fetchFn, loc, now, opts = {}) {
    const frames = nightFrames(loc, now, opts.nights ?? 7);
    const sources = [];
    const nights = await Promise.all(frames.map(async (f) => {
        const samples = await Promise.all([f.midnight - 2 * HOUR, f.midnight + 2 * HOUR].filter((t) => t > now.getTime()).map((t) => fetchCloudWithFallback(fetchFn, loc, nearest3h(t), now)));
        const ok = samples.flatMap((s) => (s.status === "ok" ? [s] : []));
        ok.forEach((s) => sources.push(s.provenance));
        const worst = ok.reduce((a, s) => (!a || s.value.cloudPct > a.value.cloudPct ? s : a), undefined);
        const kp = kpForNight(f.midnight, opts.kp, opts.outlook);
        return {
            date: f.date,
            midnight: new Date(f.midnight).toISOString(),
            darkHours: Math.round(darkHoursOnNight(loc, new Date(f.midnight)) * 2) / 2,
            moonIllumination: moonAt(new Date(f.midnight), loc.lat, loc.lon).illumination,
            ...(kp ? { kp } : {}),
            ...(worst ? { cloud: { pct: Math.round(worst.value.cloudPct), source: worst.value.model } } : {}),
        };
    }));
    return { nights, sources };
}

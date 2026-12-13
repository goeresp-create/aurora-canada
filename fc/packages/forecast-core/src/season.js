import { solarDeclination } from "./darkness.js";
const RAD = Math.PI / 180;
export const SEASON_SUN_DEG = -12;
export const SEASON_MIN_HOURS = 3;
export function darkHoursOnNight(loc, midnight) {
    const sinH0 = Math.sin(SEASON_SUN_DEG * RAD);
    const phi = loc.lat * RAD;
    const dec = solarDeclination(midnight) * RAD;
    const k = (sinH0 - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    return k <= -1 ? 0 : k >= 1 ? 24 : 24 - (2 * Math.acos(k)) / RAD / 15;
}
export function darkHoursByDay(loc, year = 2027) {
    const out = [];
    for (let i = 0; i < 365; i++) {
        const midnight = Date.UTC(year, 0, 1 + i, 24) - (loc.lon / 15) * 3600000;
        out.push(darkHoursOnNight(loc, new Date(midnight)));
    }
    return out;
}
const md = (year, dayIndex) => {
    const d = new Date(Date.UTC(year, 0, 1 + dayIndex));
    return { month: d.getUTCMonth(), day: d.getUTCDate() };
};
const half = (h) => Math.round(h * 2) / 2;
export function darkSeason(loc, year = 2027) {
    const hours = darkHoursByDay(loc, year);
    const ok = hours.map((h) => h >= SEASON_MIN_HOURS);
    const midwinter = half(hours[354]);
    if (ok.every(Boolean))
        return { kind: "all-year", midwinterHours: midwinter, midsummerHours: half(hours[171]) };
    const n = ok.length;
    let start = -1;
    let end = -1;
    for (let i = 0; i < n; i++) {
        const prev = ok[(i - 1 + n) % n];
        const next = ok[(i + 1) % n];
        if (ok[i] && !prev)
            start = i;
        if (ok[i] && !next)
            end = i;
    }
    return { kind: "season", start: md(year, start), end: md(year, end), midwinterHours: midwinter };
}

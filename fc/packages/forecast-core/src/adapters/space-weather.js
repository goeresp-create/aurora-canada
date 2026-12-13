import { timeoutSignal } from "../http.js";
export const SWPC_RTSW_MAG_URL = "https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json";
export const SWPC_RTSW_WIND_URL = "https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json";
export const SWPC_HEMI_POWER_URL = "https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt";
export const SWPC_KP_1M_URL = "https://services.swpc.noaa.gov/json/planetary_k_index_1m.json";
export const SWPC_DISCUSSION_URL = "https://services.swpc.noaa.gov/text/discussion.txt";
export const SPACE_WEATHER_ATTRIBUTION = "NOAA Space Weather Prediction Center";
export const L1_DISTANCE_KM = 1500000;
export const SPACE_WEATHER_STALE_MS = 30 * 60000;
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
export function swpcTime(s) {
    if (typeof s !== "string" || !s)
        return null;
    const d = new Date(s.replace(" ", "T").replace("_", "T").replace(/Z?$/, "Z"));
    return Number.isNaN(d.getTime()) ? null : d;
}
export function parseRtsw(body) {
    if (!Array.isArray(body))
        return [];
    const out = [];
    for (const r of body) {
        if (!r || r.active !== true)
            continue;
        const at = swpcTime(r.time_tag);
        if (!at)
            continue;
        out.push({ at, bz: num(r.bz_gsm), bt: num(r.bt), speed: num(r.proton_speed), density: num(r.proton_density) });
    }
    return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}
export function parseHemiPower(text) {
    const out = [];
    for (const line of text.split("\n")) {
        const m = /^(\d{4}-\d\d-\d\d_\d\d:\d\d)\s+\S+\s+(\d+)\s+(\d+)/.exec(line);
        const at = m ? swpcTime(m[1]) : null;
        if (m && at)
            out.push({ at, gw: Number(m[2]) });
    }
    return out;
}
export function parseKp1m(body) {
    if (!Array.isArray(body) || !body.length)
        return null;
    const r = body[body.length - 1];
    const at = swpcTime(r.time_tag);
    const kp = num(r.estimated_kp);
    return at && kp != null ? { at, kp } : null;
}
const SECTIONS = /^(Solar Activity|Energetic Particle|Solar Wind|Geospace)$/;
export function parseDiscussion(text) {
    const lines = text.replace(/\r/g, "").split("\n");
    const block = (section, part) => {
        const i = lines.indexOf(section);
        if (i < 0)
            return "";
        let j = i + 1;
        for (; j < lines.length && !lines[j].startsWith(part); j++)
            if (SECTIONS.test(lines[j]))
                return "";
        const out = [];
        for (let k = j + 1; k < lines.length; k++) {
            const l = lines[k];
            if (/^\.(Forecast|24 hr Summary)/.test(l) || SECTIONS.test(l))
                break;
            out.push(l);
        }
        return out
            .join("\n")
            .trim()
            .split(/\n{2,}/)
            .map((p) => p.replace(/\n/g, " ").trim())
            .filter(Boolean)
            .join("\n\n");
    };
    const sun = block("Solar Activity", ".24 hr Summary");
    const wind = block("Solar Wind", ".Forecast");
    const geo = block("Geospace", ".Forecast");
    if (!sun && !wind && !geo)
        return null;
    return {
        issued: /^:Issued:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? "",
        sun,
        wind,
        geo,
        mentionsCme: /\bCMEs?\b/.test(text),
        mentionsCoronalHole: /CH HSS|coronal hole/i.test(text),
    };
}
export function spaceLevel(bz30, gw, kp) {
    if (bz30 == null && gw == null && kp == null)
        return null;
    if ((gw != null && gw >= 100) || (bz30 != null && bz30 <= -15) || (kp != null && kp >= 7))
        return 3;
    if ((gw != null && gw >= 50) || (bz30 != null && bz30 <= -8) || (kp != null && kp >= 5))
        return 2;
    if ((gw != null && gw >= 35) || (bz30 != null && bz30 <= -4) || (kp != null && kp >= 4))
        return 1;
    return 0;
}
export function summarizeSpaceWeather(input, now) {
    const mag = input.mag ?? [];
    const wind = input.wind ?? [];
    const lastMag = mag.find((r) => r.bz != null);
    const lastWind = wind.find((r) => r.speed != null);
    const cut = lastMag ? lastMag.at.getTime() - 30 * 60000 : 0;
    const recent = mag.filter((r) => r.bz != null && r.at.getTime() > cut).map((r) => r.bz);
    const bz30 = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
    let southMinutes = 0;
    for (const r of mag) {
        if (r.bz == null)
            continue;
        if (r.bz < 0)
            southMinutes++;
        else
            break;
    }
    const hemi = input.hemi?.length ? input.hemi[input.hemi.length - 1] : null;
    const speed = lastWind?.speed ?? null;
    const observed = [lastMag?.at, lastWind?.at].filter((d) => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
        observedAt: observed,
        stale: observed ? now.getTime() - observed.getTime() > SPACE_WEATHER_STALE_MS : false,
        bz: lastMag?.bz ?? null,
        bz30,
        bt: lastMag?.bt ?? null,
        speed,
        density: lastWind?.density ?? null,
        hemiPowerGw: hemi?.gw ?? null,
        kp: input.kp?.kp ?? null,
        southMinutes,
        arrivalMinutes: speed && speed > 0 ? Math.round(L1_DISTANCE_KM / speed / 60) : null,
        level: spaceLevel(bz30, hemi?.gw ?? null, input.kp?.kp ?? null),
        discussion: input.discussion,
    };
}
async function getText(fetchFn, url, timeoutMs) {
    try {
        const signal = timeoutSignal(timeoutMs);
        const res = await fetchFn(url, signal ? { signal } : undefined);
        if (!res.ok)
            return null;
        return await res.text();
    }
    catch {
        return null;
    }
}
const asJson = (t) => {
    if (t == null)
        return null;
    try {
        return JSON.parse(t);
    }
    catch {
        return null;
    }
};
export async function fetchSpaceWeather(fetchFn, now = new Date(), timeoutMs = 20000) {
    const [mag, wind, hemi, kp, disc] = await Promise.all([
        getText(fetchFn, SWPC_RTSW_MAG_URL, timeoutMs),
        getText(fetchFn, SWPC_RTSW_WIND_URL, timeoutMs),
        getText(fetchFn, SWPC_HEMI_POWER_URL, timeoutMs),
        getText(fetchFn, SWPC_KP_1M_URL, timeoutMs),
        getText(fetchFn, SWPC_DISCUSSION_URL, timeoutMs),
    ]);
    const magRows = asJson(mag);
    const windRows = asJson(wind);
    const hemiPts = hemi ? parseHemiPower(hemi) : [];
    return summarizeSpaceWeather({
        mag: magRows ? parseRtsw(magRows) : null,
        wind: windRows ? parseRtsw(windRows) : null,
        hemi: hemiPts.length ? hemiPts : null,
        kp: parseKp1m(asJson(kp)),
        discussion: disc ? parseDiscussion(disc) : null,
    }, now);
}

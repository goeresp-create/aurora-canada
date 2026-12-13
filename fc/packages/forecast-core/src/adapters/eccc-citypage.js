import { unavailable, withSignal } from "../http.js";
import { ATTRIBUTION } from "../types.js";
import { assessFreshness } from "../freshness.js";
export const CITYPAGE_SITES = {
    yellowknife: { site: "s0000366", province: "NT" },
    whitehorse: { site: "s0000825", province: "YT" },
    churchill: { site: "s0000779", province: "MB" },
    inuvik: { site: "s0000519", province: "NT" },
};
export const CURRENT_CLOUD_PCT = {
    clear: 0,
    mainlyClear: 20,
    partlyCloudy: 47,
    mainlyCloudy: 89,
    cloudy: 100,
    precipitation: 98,
    chanceOfPrecip: 94,
    obscured: 100,
};
export const FORECAST_CLOUD_PCT = {
    clear: 41,
    mainlyClear: 49,
    partlyCloudy: 62,
    mainlyCloudy: 85,
    cloudy: 91,
    precipitation: 96,
    chanceOfPrecip: 94,
    obscured: 100,
};
export const FORECAST_HIT_RATE = {
    clear: 0.63,
    mainlyClear: 0.57,
    partlyCloudy: 0.68,
    mainlyCloudy: 0.92,
    cloudy: 0.96,
    precipitation: 0.99,
    chanceOfPrecip: 0.97,
    obscured: 1,
};
export const CONDITION_CLOUD_PCT = CURRENT_CLOUD_PCT;
export function conditionCategory(condition) {
    const c = condition.trim().toLowerCase();
    if (!c || c === "not observed" || c === "n/a")
        return undefined;
    if (/^(sunny|clear)$/.test(c))
        return "clear";
    if (/^mainly (sunny|clear)$/.test(c))
        return "mainlyClear";
    if (/partly cloudy|mix of sun and cloud|a few clouds|clearing/.test(c))
        return "partlyCloudy";
    if (/(mainly|mostly) cloudy|cloudy periods|increasing cloudiness/.test(c))
        return "mainlyCloudy";
    if (/^(cloudy|overcast)$/.test(c))
        return "cloudy";
    if (/^(fog|ice fog|freezing fog)/.test(c) || /\bfog\b/.test(c))
        return "obscured";
    if (/chance of|risk of|possibility of/.test(c))
        return "chanceOfPrecip";
    const falling = c.replace(/(blowing|drifting) snow/g, "");
    if (/(snow|flurr|rain|drizzle|shower|ice pellets|sleet|hail|thunder)/.test(falling)) {
        return "precipitation";
    }
    return undefined;
}
export function conditionToCloudPct(condition) {
    const cat = conditionCategory(condition);
    return cat === undefined ? undefined : CURRENT_CLOUD_PCT[cat];
}
export function forecastConditionToCloud(condition) {
    const cat = conditionCategory(condition);
    return cat === undefined ? undefined : { pct: FORECAST_CLOUD_PCT[cat], hitRate: FORECAST_HIT_RATE[cat], category: cat };
}
function utcStamp(s) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(s.trim());
    if (!m)
        return undefined;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0))).toISOString();
}
export function parseCitypageXml(xml, knownAt) {
    if (!xml.includes("<siteData"))
        return { error: "not a citypage document" };
    const hourly = [];
    const group = /<hourlyForecastGroup>([\s\S]*?)<\/hourlyForecastGroup>/.exec(xml)?.[1] ?? "";
    for (const m of group.matchAll(/<hourlyForecast dateTimeUTC="(\d{12})">([\s\S]*?)<\/hourlyForecast>/g)) {
        const at = utcStamp(m[1]);
        const condition = /<condition>([^<]*)<\/condition>/.exec(m[2])?.[1];
        const icon = /<iconCode[^>]*>(\d+)<\/iconCode>/.exec(m[2])?.[1];
        if (at && condition !== undefined)
            hourly.push({ at, condition: condition.trim(), iconCode: icon ? Number(icon) : undefined });
    }
    const cc = /<currentConditions>([\s\S]*?)<\/currentConditions>/.exec(xml)?.[1];
    let current;
    if (cc) {
        const stamp = /<dateTime name="observation" zone="UTC"[^>]*>[\s\S]*?<timeStamp>(\d{14})<\/timeStamp>/.exec(cc)?.[1];
        const condition = /<condition>([^<]*)<\/condition>/.exec(cc)?.[1];
        const icon = /<iconCode[^>]*>(\d+)<\/iconCode>/.exec(cc)?.[1];
        const at = stamp ? utcStamp(stamp) : undefined;
        if (at && condition !== undefined && condition.trim()) {
            current = { at, condition: condition.trim(), iconCode: icon ? Number(icon) : undefined };
        }
    }
    return { knownAt, hourly, ...(current ? { current } : {}) };
}
export function knownAtFromFilename(name) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z_/.exec(name);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString() : undefined;
}
export function parseCitypageFeature(feature) {
    const p = feature?.properties;
    if (!p)
        return { error: "no properties" };
    const en = (x) => typeof x === "string" ? x : typeof x?.en === "string" ? x.en : undefined;
    const num = (x) => {
        const v = x?.value;
        const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
        return Number.isFinite(n) ? n : undefined;
    };
    const knownAt = en(p["lastUpdated"]);
    if (!knownAt || Number.isNaN(Date.parse(knownAt)))
        return { error: "missing lastUpdated" };
    const hourly = [];
    const hfs = p["hourlyForecastGroup"]?.hourlyForecasts ?? [];
    for (const h of hfs) {
        const at = en(h["timestamp"]);
        const condition = en(h["condition"]);
        if (at && condition && !Number.isNaN(Date.parse(at))) {
            hourly.push({ at: new Date(at).toISOString(), condition, iconCode: num(h["iconCode"]) });
        }
    }
    const cc = p["currentConditions"];
    const ccAt = en(cc?.["timestamp"]);
    const ccCond = en(cc?.["condition"]);
    const current = ccAt && ccCond && !Number.isNaN(Date.parse(ccAt))
        ? { at: new Date(ccAt).toISOString(), condition: ccCond, iconCode: num(cc?.["iconCode"]) }
        : undefined;
    return { knownAt: new Date(knownAt).toISOString(), hourly, ...(current ? { current } : {}) };
}
export const CITYPAGE_API = "https://api.weather.gc.ca/collections/citypageweather-realtime/items";
export const CITYPAGE_MAX_DISTANCE_KM = 40;
export async function fetchCitypage(fetchFn, loc, now = new Date()) {
    const SOURCE = "eccc-citypage";
    const d = 0.6;
    const url = `${CITYPAGE_API}?f=json&bbox=${(loc.lon - d).toFixed(3)},${(loc.lat - d).toFixed(3)},${(loc.lon + d).toFixed(3)},${(loc.lat + d).toFixed(3)}`;
    let res;
    try {
        res = await fetchFn(url, withSignal(30000));
    }
    catch (e) {
        return unavailable(SOURCE, "network-error", String(e));
    }
    if (!res.ok)
        return unavailable(SOURCE, "http-error", `HTTP ${res.status}`);
    let body;
    try {
        body = JSON.parse(await res.text());
    }
    catch {
        return unavailable(SOURCE, "malformed-response", "not JSON");
    }
    let best;
    for (const f of body.features ?? []) {
        const c = f.geometry?.coordinates;
        if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number")
            continue;
        const km = distanceKm(loc.lat, loc.lon, c[1], c[0]);
        if (!best || km < best.km)
            best = { f, km };
    }
    if (!best || best.km > CITYPAGE_MAX_DISTANCE_KM) {
        return unavailable(SOURCE, "outside-coverage", best ? `nearest community ${best.km.toFixed(0)} km away` : "no community nearby");
    }
    const page = parseCitypageFeature(best.f);
    if ("error" in page)
        return unavailable(SOURCE, "malformed-response", page.error);
    const freshness = assessFreshness(SOURCE, page.knownAt, now);
    if (freshness === "expired")
        return unavailable(SOURCE, "expired", `last updated ${page.knownAt}`);
    return {
        status: "ok",
        value: { ...page, siteName: en2(best.f.properties?.name) ?? "", distanceKm: Math.round(best.km * 10) / 10 },
        freshness,
        provenance: {
            source: SOURCE,
            attribution: ATTRIBUTION.eccc,
            issuedAt: page.knownAt,
            validAt: page.hourly.at(-1)?.at ?? page.knownAt,
            fetchedAt: now.toISOString(),
            origin: "live",
        },
    };
}
function distanceKm(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180;
    const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
}
function en2(x) {
    return typeof x === "string" ? x : typeof x?.en === "string" ? x.en : undefined;
}

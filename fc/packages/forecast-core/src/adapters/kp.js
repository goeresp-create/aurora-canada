import { assessFreshness } from "../freshness.js";
import { fetchJson, isIsoUtc, normalizeUtc, unavailable } from "../http.js";
import { ATTRIBUTION } from "../types.js";
export const KP_FORECAST_URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json";
const SOURCE = "noaa-swpc-kp-forecast";
export function parseKpForecast(body) {
    if (!Array.isArray(body) || body.length === 0)
        return { error: "body is not a non-empty array" };
    const rows = [];
    if (Array.isArray(body[0])) {
        const header = body[0];
        const iT = header.indexOf("time_tag");
        const iK = header.indexOf("kp");
        const iO = header.indexOf("observed");
        const iS = header.indexOf("noaa_scale");
        if (iT < 0 || iK < 0 || iO < 0)
            return { error: "legacy header missing columns" };
        for (const r of body.slice(1)) {
            if (!Array.isArray(r))
                return { error: "legacy row not an array" };
            const bin = toBin(r[iT], r[iK], r[iO], iS >= 0 ? r[iS] : null);
            if ("error" in bin)
                return bin;
            rows.push(bin);
        }
    }
    else {
        for (const r of body) {
            if (typeof r !== "object" || r === null)
                return { error: "row not an object" };
            const o = r;
            const bin = toBin(o["time_tag"], o["kp"], o["observed"], o["noaa_scale"] ?? null);
            if ("error" in bin)
                return bin;
            rows.push(bin);
        }
    }
    rows.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const lastObs = [...rows].reverse().find((r) => r.kind === "observed");
    if (!lastObs)
        return { error: "no observed bins" };
    return { bins: rows, latestObservedStart: lastObs.start };
}
function toBin(t, k, o, s) {
    if (!isIsoUtc(t))
        return { error: `bad time_tag ${String(t)}` };
    const kp = typeof k === "string" ? Number(k) : k;
    if (typeof kp !== "number" || Number.isNaN(kp) || kp < 0 || kp > 9)
        return { error: `bad kp ${String(k)}` };
    if (o !== "observed" && o !== "estimated" && o !== "predicted")
        return { error: `bad observed flag ${String(o)}` };
    return { start: normalizeUtc(t), kp, kind: o, noaaScale: typeof s === "string" ? s : null };
}
export function kpAt(series, at) {
    const t = at.getTime();
    return series.bins.find((b) => {
        const s = Date.parse(b.start);
        return t >= s && t < s + 3 * 3600000;
    });
}
export async function fetchKpForecast(fetchFn, now = new Date(), origin = "live") {
    const res = await fetchJson(fetchFn, KP_FORECAST_URL, SOURCE);
    if (!res.ok)
        return res.unavailable;
    return kpFromBody(res.body, now, origin);
}
export function kpFromBody(body, now, origin) {
    const series = parseKpForecast(body);
    if ("error" in series)
        return unavailable(SOURCE, "malformed-response", series.error);
    const freshness = assessFreshness(SOURCE, series.latestObservedStart, now);
    if (freshness === "expired")
        return unavailable(SOURCE, "expired", `latest observed ${series.latestObservedStart}`);
    const last = series.bins[series.bins.length - 1];
    return {
        status: "ok",
        value: series,
        freshness,
        provenance: {
            source: SOURCE,
            attribution: ATTRIBUTION.noaa,
            issuedAt: series.latestObservedStart,
            validAt: last.start,
            fetchedAt: now.toISOString(),
            origin,
        },
    };
}

import { assessFreshness } from "../freshness.js";
import { isIsoUtc, queryString, unavailable, withSignal } from "../http.js";
import { ATTRIBUTION } from "../types.js";
export const GEOMET_URL = "https://geo.weather.gc.ca/geomet";
export const CLOUD_MODELS = [
    { source: "eccc-hrdps-cloud", layer: "HRDPS.CONTINENTAL_NT", maxSnapKm: 10 },
    { source: "eccc-rdps-cloud", layer: "RDPS_10km_TotalCloudCover", maxSnapKm: 30 },
    { source: "eccc-gdps-cloud", layer: "GDPS_15km_TotalCloudCover", maxSnapKm: 40 },
];
export function buildGetFeatureInfoUrl(layer, lat, lon, time, referenceTime) {
    const d = 0.5;
    const n = 101;
    const q = {
        service: "WMS",
        version: "1.3.0",
        request: "GetFeatureInfo",
        layers: layer,
        query_layers: layer,
        crs: "EPSG:4326",
        bbox: `${lat - d},${lon - d},${lat + d},${lon + d}`,
        width: String(n),
        height: String(n),
        i: String((n - 1) / 2),
        j: String((n - 1) / 2),
        info_format: "application/json",
    };
    if (time)
        q["time"] = geometTime(time);
    if (referenceTime)
        q["dim_reference_time"] = geometTime(referenceTime);
    return `${GEOMET_URL}?${queryString(q)}`;
}
export function geometTime(iso) {
    return new Date(iso).toISOString().replace(/\.\d{3}Z$/, "Z");
}
export function parseGetFeatureInfo(text) {
    const trimmed = text.trim();
    if (trimmed.startsWith("<")) {
        if (/code="NoMatch"/.test(trimmed) && /locator="time"/.test(trimmed)) {
            return { kind: "no-data-for-time", detail: "time outside valid hours" };
        }
        const m = /<ogc:ServiceException[^>]*>([^<]*)/.exec(trimmed);
        return { kind: "malformed", detail: `service exception: ${m?.[1]?.trim() ?? trimmed.slice(0, 200)}` };
    }
    let body;
    try {
        body = JSON.parse(trimmed);
    }
    catch {
        return { kind: "malformed", detail: `not JSON: ${trimmed.slice(0, 200)}` };
    }
    if (typeof body !== "object" || body === null)
        return { kind: "malformed", detail: "not an object" };
    const features = body.features;
    if (features === undefined || (Array.isArray(features) && features.length === 0)) {
        return { kind: "outside-coverage" };
    }
    if (!Array.isArray(features))
        return { kind: "malformed", detail: "features is not an array" };
    const f = features[0];
    const coords = f.geometry?.coordinates;
    const p = f.properties ?? {};
    if (!Array.isArray(coords) || typeof coords[0] !== "number" || typeof coords[1] !== "number") {
        return { kind: "malformed", detail: "missing geometry" };
    }
    if (typeof p.value !== "number" || p.value < 0 || p.value > 100.5) {
        return { kind: "malformed", detail: `bad value ${String(p.value)}` };
    }
    if (!isIsoUtc(p.time) || !isIsoUtc(p.dim_reference_time)) {
        return { kind: "malformed", detail: "missing time or reference time" };
    }
    return {
        kind: "value",
        cloudPct: Math.min(100, p.value),
        validAt: new Date(p.time).toISOString(),
        referenceTime: new Date(p.dim_reference_time).toISOString(),
        lon: coords[0],
        lat: coords[1],
    };
}
function distanceKm(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180;
    const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
        Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
}
export function cloudFromText(text, model, loc, requestedTime, now, origin) {
    const parsed = parseGetFeatureInfo(text);
    switch (parsed.kind) {
        case "outside-coverage":
            return unavailable(model.source, "outside-coverage", `${model.layer} returned no feature`);
        case "no-data-for-time":
            return unavailable(model.source, "no-data-for-time", parsed.detail);
        case "malformed":
            return unavailable(model.source, "malformed-response", parsed.detail);
    }
    const snap = distanceKm(loc.lat, loc.lon, parsed.lat, parsed.lon);
    if (snap > model.maxSnapKm) {
        return unavailable(model.source, "outside-coverage", `nearest grid point ${snap.toFixed(1)} km away`);
    }
    if (requestedTime && Date.parse(requestedTime) !== Date.parse(parsed.validAt)) {
        return unavailable(model.source, "no-data-for-time", `asked ${requestedTime}, got ${parsed.validAt}`);
    }
    const freshness = assessFreshness(model.source, parsed.referenceTime, now);
    if (freshness === "expired")
        return unavailable(model.source, "expired", `model run ${parsed.referenceTime}`);
    return {
        status: "ok",
        value: { cloudPct: parsed.cloudPct, model: model.source, gridPoint: { lat: parsed.lat, lon: parsed.lon } },
        freshness,
        provenance: {
            source: model.source,
            attribution: ATTRIBUTION.eccc,
            issuedAt: parsed.referenceTime,
            validAt: parsed.validAt,
            fetchedAt: now.toISOString(),
            origin,
        },
    };
}
export async function fetchCloudFromModel(fetchFn, model, loc, time, now = new Date()) {
    let res;
    try {
        res = await fetchFn(buildGetFeatureInfoUrl(model.layer, loc.lat, loc.lon, time), {
            ...withSignal(30000),
        });
    }
    catch (err) {
        return unavailable(model.source, "network-error", String(err));
    }
    if (!res.ok)
        return unavailable(model.source, "http-error", `HTTP ${res.status}`);
    let text;
    try {
        text = await res.text();
    }
    catch (err) {
        return unavailable(model.source, "network-error", String(err));
    }
    return cloudFromText(text, model, loc, time, now, "live");
}
export async function fetchCloudWithFallback(fetchFn, loc, time, now = new Date(), models = CLOUD_MODELS) {
    const failures = [];
    let first;
    for (const m of models) {
        const r = await fetchCloudFromModel(fetchFn, m, loc, time, now);
        if (r.status === "ok")
            return r;
        first ?? (first = r);
        failures.push(`${m.source}: ${r.reason}${r.detail ? ` (${r.detail})` : ""}`);
    }
    const f = first;
    if (f.status === "ok")
        return f;
    return { status: "unavailable", source: f.source, reason: f.reason, detail: failures.join("; ") };
}
export async function fetchCloudAllModels(fetchFn, loc, time, now = new Date(), models = CLOUD_MODELS) {
    return Promise.all(models.map((m) => fetchCloudFromModel(fetchFn, m, loc, time, now)));
}

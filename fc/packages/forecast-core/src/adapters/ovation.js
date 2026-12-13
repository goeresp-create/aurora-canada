import { assessFreshness } from "../freshness.js";
import { fetchJson, isIsoUtc, normalizeUtc, unavailable } from "../http.js";
import { ATTRIBUTION } from "../types.js";
export const OVATION_URL = "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json";
const SOURCE = "noaa-swpc-ovation";
export function parseOvation(body) {
    if (typeof body !== "object" || body === null)
        return { error: "body is not an object" };
    const b = body;
    const obs = b["Observation Time"];
    const fc = b["Forecast Time"];
    const coords = b["coordinates"];
    if (!isIsoUtc(obs) || !isIsoUtc(fc))
        return { error: "missing Observation/Forecast Time" };
    if (!Array.isArray(coords) || coords.length === 0)
        return { error: "missing coordinates" };
    const grid = new Map();
    for (const c of coords) {
        if (!Array.isArray(c) || c.length < 3)
            return { error: "malformed coordinate triple" };
        const [lon, lat, v] = c;
        if (typeof lon !== "number" || typeof lat !== "number" || typeof v !== "number") {
            return { error: "non-numeric coordinate triple" };
        }
        if (v < 0 || v > 100)
            return { error: `aurora value out of range: ${v}` };
        grid.set(key(lon, lat), v);
    }
    return {
        observationTime: normalizeUtc(obs),
        forecastTime: normalizeUtc(fc),
        get: (lon360, lat) => grid.get(key(lon360, lat)),
        cellCount: grid.size,
    };
}
function key(lon360, lat) {
    return Math.round(lat) * 1000 + Math.round(lon360);
}
export function toLon360(lon) {
    return ((Math.round(lon) % 360) + 360) % 360;
}
const EARTH_KM = 6371;
function haversineKm(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180;
    const dLat = (lat2 - lat1) * r;
    const dLon = (lon2 - lon1) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.sqrt(a));
}
export function sampleOvation(grid, loc, nearbyKm = 300) {
    const cell = { lon360: toLon360(loc.lon), lat: Math.round(loc.lat) };
    const atLocation = grid.get(cell.lon360, cell.lat);
    if (atLocation === undefined)
        return undefined;
    let nearbyMax = atLocation;
    const dLat = Math.ceil(nearbyKm / 111) + 1;
    const cosLat = Math.max(Math.cos((loc.lat * Math.PI) / 180), 0.05);
    const dLon = Math.min(180, Math.ceil(nearbyKm / (111 * cosLat)) + 1);
    for (let la = cell.lat - dLat; la <= cell.lat + dLat; la++) {
        if (la < -90 || la > 90)
            continue;
        for (let lo = -dLon; lo <= dLon; lo++) {
            const lon360 = toLon360(cell.lon360 + lo);
            const v = grid.get(lon360, la);
            if (v === undefined || v <= nearbyMax)
                continue;
            if (haversineKm(loc.lat, loc.lon, la, lon360 > 180 ? lon360 - 360 : lon360) <= nearbyKm)
                nearbyMax = v;
        }
    }
    return { atLocation, nearbyMax, nearbyKm, gridCell: cell };
}
export async function fetchOvationForLocation(fetchFn, loc, now = new Date(), origin = "live") {
    const res = await fetchJson(fetchFn, OVATION_URL, SOURCE);
    if (!res.ok)
        return res.unavailable;
    return ovationFromBody(res.body, loc, now, origin);
}
export function ovationFromBody(body, loc, now, origin) {
    const grid = parseOvation(body);
    if ("error" in grid)
        return unavailable(SOURCE, "malformed-response", grid.error);
    const value = sampleOvation(grid, loc);
    if (!value)
        return unavailable(SOURCE, "outside-coverage", `no grid cell for ${loc.lat},${loc.lon}`);
    const freshness = assessFreshness(SOURCE, grid.observationTime, now);
    if (freshness === "expired") {
        return unavailable(SOURCE, "expired", `observation time ${grid.observationTime}`);
    }
    return {
        status: "ok",
        value,
        freshness,
        provenance: {
            source: SOURCE,
            attribution: ATTRIBUTION.noaa,
            issuedAt: grid.observationTime,
            validAt: grid.forecastTime,
            fetchedAt: now.toISOString(),
            origin,
        },
    };
}
export function ovationBands(grid, bands = [10, 30, 50], minLat = 40) {
    const out = [];
    const bandOf = (v) => [...bands].reverse().find((b) => v >= b);
    for (let lat = minLat; lat <= 90; lat++) {
        let run;
        for (let lon = 0; lon <= 360; lon++) {
            const v = lon < 360 ? grid.get(lon, lat) : undefined;
            const b = v === undefined ? undefined : bandOf(v);
            if (run && b !== run.min) {
                const w = run.start - 0.5;
                const e = lon - 0.5;
                out.push({ min: run.min, lat, west: w > 180 ? w - 360 : w, east: e > 180 ? e - 360 : e });
                run = undefined;
            }
            if (b !== undefined && !run)
                run = { min: b, start: lon };
        }
    }
    return out;
}
const r2 = (x) => Math.round(x * 100) / 100;
export const MAP_MAX_LAT = 85;
const clampLat = (lat) => Math.max(-MAP_MAX_LAT, Math.min(MAP_MAX_LAT, lat));
function weightedAvg(xs, i, w) {
    let s = 0;
    let n = 0;
    for (let k = Math.max(0, i - w); k <= Math.min(xs.length - 1, i + w); k++) {
        const weight = w + 1 - Math.abs(k - i);
        s += xs[k] * weight;
        n += weight;
    }
    return s / n;
}
function chaikin(ring, passes) {
    let pts = ring.slice(0, -1);
    for (let p = 0; p < passes; p++) {
        const next = [];
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % pts.length];
            next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
        }
        pts = next;
    }
    const out = pts.map(([x, y]) => [r2(x), r2(y)]);
    return [...out, out[0]];
}
export function ovationRibbons(grid, thresholds = [5, 10, 20, 35, 50], minAbsLat = 35, smooth = 5) {
    const out = [];
    for (const t of thresholds) {
        for (const hemi of [1, -1]) {
            let seg = [];
            const flush = () => {
                if (seg.length >= 2) {
                    if (smooth <= 0) {
                        const south = seg.map((p) => [p.lon, p.lo]);
                        const north = seg.map((p) => [p.lon, p.hi]).reverse();
                        out.push({ threshold: t, ring: [...south, ...north, south[0]] });
                    }
                    else {
                        const lo = seg.map((p) => p.lo);
                        const hi = seg.map((p) => p.hi);
                        const taper = Math.min(5, Math.floor(seg.length / 2));
                        const south = [];
                        const north = [];
                        seg.forEach((p, i) => {
                            let a = weightedAvg(lo, i, smooth);
                            let b = weightedAvg(hi, i, smooth);
                            const d = Math.min(i, seg.length - 1 - i);
                            if (d < taper) {
                                const f = Math.sin(((d + 0.5) / taper) * (Math.PI / 2));
                                const mid = (a + b) / 2;
                                a = mid + (a - mid) * f;
                                b = mid + (b - mid) * f;
                            }
                            south.push([p.lon, a]);
                            north.push([p.lon, b]);
                        });
                        out.push({ threshold: t, ring: chaikin([...south, ...north.reverse(), south[0]], 2) });
                    }
                }
                seg = [];
            };
            for (let lon = -180; lon <= 180; lon++) {
                let lo;
                let hi;
                if (lon < 180) {
                    for (let a = minAbsLat; a <= 90; a++) {
                        const lat = a * hemi;
                        const v = grid.get(toLon360(lon), lat);
                        if (v !== undefined && v >= t) {
                            lo = lo === undefined ? lat : hemi > 0 ? Math.min(lo, lat) : Math.max(lo, lat);
                            hi = hi === undefined ? lat : hemi > 0 ? Math.max(hi, lat) : Math.min(hi, lat);
                        }
                    }
                }
                if (lo === undefined || hi === undefined) {
                    flush();
                    continue;
                }
                const loEdge = clampLat(lo - 0.5 * hemi);
                const hiEdge = clampLat(hi + 0.5 * hemi);
                if (loEdge === hiEdge) {
                    flush();
                    continue;
                }
                seg.push({ lon, lo: loEdge, hi: hiEdge });
            }
            flush();
        }
    }
    return out;
}

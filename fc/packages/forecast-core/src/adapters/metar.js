import { assessFreshness } from "../freshness.js";
import { fetchJson, unavailable } from "../http.js";
import { ATTRIBUTION } from "../types.js";
export const METAR_URL = "https://aviationweather.gov/api/data/metar";
export const STATIONS = {
    yellowknife: { icao: "CYZF", lat: 62.463, lon: -114.440 },
    whitehorse: { icao: "CYXY", lat: 60.710, lon: -135.059 },
    churchill: { icao: "CYYQ", lat: 58.739, lon: -94.065 },
    inuvik: { icao: "CYEV", lat: 68.304, lon: -133.483 },
};
const CLOUD_TYPES = "CI|CS|CC|AS|ACC|AC|NS|SC|ST|SF|CU|TCU|CB|FG|SN|BLSN|DZ|RA|FU|BR|HZ|IC";
const OPACITY_RE = new RegExp(`(?<=^|\\s|\\d)(?:${CLOUD_TYPES})(\\d)(?=$|\\s|[A-Z])`, "g");
export function parseRemarkOktas(rmk) {
    let total = 0;
    let found = false;
    for (const m of rmk.matchAll(OPACITY_RE)) {
        total += Number(m[1]);
        found = true;
    }
    return found ? Math.min(8, total) : undefined;
}
export function parseOpacityOktas(raw) {
    const [body = "", rmk = ""] = raw.split(/\sRMK\s/);
    const isAuto = /\sAUTO\s/.test(body);
    const hasSkyClear = /\s(SKC)\s/.test(` ${body} `);
    const hasClr = /\s(CLR|NCD|NSC)\s/.test(` ${body} `);
    const hasVV = /\sVV\d{3}\s/.test(` ${body} `);
    const hasLayers = /\s(FEW|SCT|BKN|OVC)\d{3}/.test(` ${body}`);
    if (hasVV)
        return 8;
    if (hasSkyClear && !hasLayers)
        return 0;
    if (hasClr && !hasLayers)
        return isAuto ? undefined : 0;
    return parseRemarkOktas(rmk);
}
export function parseMetarObservations(body) {
    if (!Array.isArray(body))
        return [];
    const out = [];
    for (const m of body) {
        if (typeof m.icaoId !== "string" || typeof m.reportTime !== "string" || typeof m.rawOb !== "string")
            continue;
        const oktas = parseOpacityOktas(m.rawOb);
        if (oktas === undefined)
            continue;
        out.push({
            station: m.icaoId,
            at: new Date(m.reportTime).toISOString(),
            oktas,
            pct: (oktas / 8) * 100,
            raw: m.rawOb,
        });
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
}
export async function fetchLatestObservation(fetchFn, icao, now = new Date()) {
    const SOURCE = "nav-canada-metar";
    const res = await fetchJson(fetchFn, `${METAR_URL}?ids=${encodeURIComponent(icao)}&format=json&hours=3`, SOURCE);
    if (!res.ok)
        return res.unavailable;
    const all = parseMetarObservations(res.body).filter((o) => o.station === icao);
    const latest = all.at(-1);
    if (!latest)
        return unavailable(SOURCE, "no-data-for-time", `no usable observation for ${icao}`);
    const freshness = assessFreshness(SOURCE, latest.at, now);
    if (freshness === "expired")
        return unavailable(SOURCE, "expired", `latest ${latest.at}`);
    return {
        status: "ok",
        value: latest,
        freshness,
        provenance: {
            source: SOURCE,
            attribution: ATTRIBUTION.metar,
            issuedAt: latest.at,
            validAt: latest.at,
            fetchedAt: now.toISOString(),
            origin: "live",
        },
    };
}

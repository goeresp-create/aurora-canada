import { assessFreshness } from "../freshness.js";
import { unavailable, withSignal } from "../http.js";
import { ATTRIBUTION } from "../types.js";
export const KP_OUTLOOK_URL = "https://services.swpc.noaa.gov/text/27-day-outlook.txt";
const SOURCE = "noaa-swpc-27day";
const MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
export function parseKpOutlook(text) {
    const issuedMatch = text.match(/^:Issued:\s+(\d{4}) (\w{3}) (\d{2}) (\d{2})(\d{2}) UTC/m);
    if (!issuedMatch)
        return { error: "no :Issued: line" };
    const [, y, mon, d, hh, mm] = issuedMatch;
    if (!MONTHS[mon])
        return { error: `unknown month ${mon}` };
    const issued = `${y}-${MONTHS[mon]}-${d}T${hh}:${mm}:00Z`;
    const days = [];
    for (const line of text.split("\n")) {
        const m = line.match(/^(\d{4}) (\w{3}) (\d{2})\s+\d+\s+\d+\s+(\d+)\s*$/);
        if (!m || !MONTHS[m[2]])
            continue;
        days.push({ date: `${m[1]}-${MONTHS[m[2]]}-${m[3]}`, kpMax: Number(m[4]) });
    }
    if (!days.length)
        return { error: "no outlook rows" };
    return { issued, days };
}
export function kpOutlookFromText(text, now, origin) {
    const parsed = parseKpOutlook(text);
    if ("error" in parsed)
        return unavailable(SOURCE, "malformed-response", parsed.error);
    const freshness = assessFreshness(SOURCE, parsed.issued, now);
    if (freshness === "expired")
        return unavailable(SOURCE, "expired", `issued ${parsed.issued}`);
    return {
        status: "ok",
        value: parsed,
        freshness,
        provenance: {
            source: SOURCE,
            attribution: ATTRIBUTION.noaa,
            issuedAt: parsed.issued,
            validAt: `${parsed.days[parsed.days.length - 1].date}T00:00:00Z`,
            fetchedAt: now.toISOString(),
            origin,
        },
    };
}
export async function fetchKpOutlook(fetchFn, now = new Date()) {
    let res;
    try {
        res = await fetchFn(KP_OUTLOOK_URL, { ...withSignal(20000) });
    }
    catch (err) {
        return unavailable(SOURCE, "network-error", String(err));
    }
    if (!res.ok)
        return unavailable(SOURCE, "http-error", `HTTP ${res.status}`);
    return kpOutlookFromText(await res.text(), now, "live");
}

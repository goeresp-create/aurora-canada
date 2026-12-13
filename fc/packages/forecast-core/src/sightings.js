export const BRIGHTNESS_ORDER = ["none", "faint", "clear", "bright", "intense"];
export const APPROX_GRID_DEG = 0.1;
export function approximateLocation(lat, lon) {
    const snap = (v, step) => Math.round((Math.floor(v / step) * step + step / 2) * 1000) / 1000;
    const cellLat = snap(lat, APPROX_GRID_DEG);
    const lonStep = APPROX_GRID_DEG / Math.max(0.2, Math.cos((cellLat * Math.PI) / 180));
    return { lat: cellLat, lon: snap(lon, lonStep) };
}
export function distanceKm(a, b) {
    const R = 6371;
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const DEFAULT_CROWD_RULE = { radiusKm: 150, windowMin: 60, minReports: 3, minPositiveShare: 0.6 };
export function crowdSighting(reports, here, now, rule = DEFAULT_CROWD_RULE) {
    const since = now.getTime() - rule.windowMin * 60000;
    const nearby = reports
        .filter((r) => Date.parse(r.at) >= since && Date.parse(r.at) <= now.getTime())
        .map((r) => ({ r, km: distanceKm(here, r) }))
        .filter((x) => x.km <= rule.radiusKm);
    if (!nearby.length)
        return { notify: false, reason: "none-nearby" };
    const positive = nearby.filter((x) => x.r.brightness !== "none");
    if (positive.length < rule.minReports)
        return { notify: false, reason: "too-few" };
    if (positive.length / nearby.length < rule.minPositiveShare)
        return { notify: false, reason: "mostly-nothing" };
    const brightest = positive.reduce((b, x) => (BRIGHTNESS_ORDER.indexOf(x.r.brightness) > BRIGHTNESS_ORDER.indexOf(b) ? x.r.brightness : b), "faint");
    return { notify: true, reports: positive.length, nearestKm: Math.round(Math.min(...positive.map((x) => x.km))), brightest };
}

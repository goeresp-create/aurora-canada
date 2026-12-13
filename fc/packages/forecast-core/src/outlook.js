const RAD = Math.PI / 180;
export const GEOMAGNETIC_POLE = { lat: 80.8, lon: -72.8 };
export function geomagneticLatitude(lat, lon) {
    const p = GEOMAGNETIC_POLE;
    const s = Math.sin(lat * RAD) * Math.sin(p.lat * RAD) + Math.cos(lat * RAD) * Math.cos(p.lat * RAD) * Math.cos((lon - p.lon) * RAD);
    return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}
export function ovalEdge(kp) {
    return 66 - 2 * Math.max(0, Math.min(9, kp));
}
export function kpActivityFactor(kp, lat, lon) {
    const mlat = Math.abs(geomagneticLatitude(lat, lon));
    const d = mlat - ovalEdge(kp);
    let position = Math.max(0, Math.min(1, (d + 4) / 6));
    if (d > 14)
        position *= 0.6;
    const intensity = 0.3 + (0.7 * Math.min(kp, 8)) / 8;
    return position * intensity;
}
const DARK = { daylight: 0, "civil-twilight": 0, "nautical-twilight": 0.5, "astronomical-twilight": 0.85, night: 1 };
const MOON = { none: 1, some: 0.9, bright: 0.75 };
export function outlookScore(i) {
    if (i.cloudPct === undefined || i.kp === undefined)
        return undefined;
    const clear = 1 - Math.max(0, Math.min(100, i.cloudPct)) / 100;
    return Math.round(10 * DARK[i.darkness] * clear * kpActivityFactor(i.kp, i.lat, i.lon) * MOON[i.moonlight]);
}
export function nightOutlookScore(n, loc) {
    const moonlight = n.moonIllumination > 0.6 ? "bright" : n.moonIllumination > 0.25 ? "some" : "none";
    const darkness = n.darkHours >= 3 ? "night" : n.darkHours > 0 ? "nautical-twilight" : "daylight";
    return outlookScore({ darkness, cloudPct: n.cloud?.pct, kp: n.kp?.max, moonlight, lat: loc.lat, lon: loc.lon });
}

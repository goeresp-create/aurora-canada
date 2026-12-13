const RAD = Math.PI / 180;
export function solarDeclination(date) {
    const t = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;
    const L0 = mod(280.46646 + t * (36000.76983 + t * 0.0003032), 360);
    const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
        Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t) +
        Math.sin(3 * M * RAD) * 0.000289;
    const omega = 125.04 - 1934.136 * t;
    const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * RAD);
    const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
    return Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;
}
export function solarElevation(date, lat, lon) {
    const jd = date.getTime() / 86400000 + 2440587.5;
    const t = (jd - 2451545) / 36525;
    const L0 = mod(280.46646 + t * (36000.76983 + t * 0.0003032), 360);
    const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
        Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t) +
        Math.sin(3 * M * RAD) * 0.000289;
    const trueLong = L0 + C;
    const omega = 125.04 - 1934.136 * t;
    const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
    const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
    const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;
    const y = Math.tan((eps / 2) * RAD) ** 2;
    const eqTime = (4 / RAD) *
        (y * Math.sin(2 * L0 * RAD) -
            2 * e * Math.sin(M * RAD) +
            4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) -
            0.5 * y * y * Math.sin(4 * L0 * RAD) -
            1.25 * e * e * Math.sin(2 * M * RAD));
    const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
    const trueSolarTime = mod(utcMinutes + eqTime + 4 * lon, 1440);
    const hourAngle = trueSolarTime / 4 - 180;
    const cosZenith = Math.sin(lat * RAD) * Math.sin(decl * RAD) + Math.cos(lat * RAD) * Math.cos(decl * RAD) * Math.cos(hourAngle * RAD);
    const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith))) / RAD;
    return 90 - zenith;
}
export function darknessLevel(elevationDeg) {
    if (elevationDeg > 0)
        return "daylight";
    if (elevationDeg > -6)
        return "civil-twilight";
    if (elevationDeg > -12)
        return "nautical-twilight";
    if (elevationDeg > -18)
        return "astronomical-twilight";
    return "night";
}
export function darknessSeries(start, hours, lat, lon, stepMinutes = 60) {
    const out = [];
    const steps = Math.floor((hours * 60) / stepMinutes);
    for (let i = 0; i <= steps; i++) {
        const d = new Date(start.getTime() + i * stepMinutes * 60000);
        const el = solarElevation(d, lat, lon);
        out.push({ at: d.toISOString(), sunElevationDeg: round2(el), level: darknessLevel(el) });
    }
    return out;
}
export function darkWindow(from, lat, lon, thresholdDeg = -12) {
    const stepMs = 5 * 60000;
    const t0 = Math.floor(from.getTime() / 60000) * 60000;
    let start;
    let sawLight = false;
    for (let t = t0; t <= t0 + 24 * 3600000; t += stepMs) {
        const dark = solarElevation(new Date(t), lat, lon) < thresholdDeg;
        if (!dark)
            sawLight = true;
        if (dark && start === undefined)
            start = t;
        if (!dark && start !== undefined) {
            return { start: new Date(start).toISOString(), end: new Date(t).toISOString() };
        }
    }
    if (!sawLight)
        return { allDark: true };
    if (start !== undefined) {
        return { start: new Date(start).toISOString(), end: new Date(t0 + 24 * 3600000).toISOString() };
    }
    return null;
}
function mod(a, n) {
    return ((a % n) + n) % n;
}
function round2(x) {
    return Math.round(x * 100) / 100;
}

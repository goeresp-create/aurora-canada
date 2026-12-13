import { outlookScore } from '@northlight/forecast-core';
export function hourOutlook(r, h) {
    const at = Date.parse(h.at);
    const bin = r.geomagnetic?.bins.find((b) => Date.parse(b.start) <= at && at < Date.parse(b.start) + 3 * 3600000);
    return outlookScore({ darkness: h.darkness, cloudPct: h.cloud?.pct, kp: bin?.kp ?? r.geomagnetic?.maxKp, moonlight: h.moonlight, lat: r.location.lat, lon: r.location.lon });
}
const HOUR = 3600000;
const isDark = (d) => d !== 'daylight' && d !== 'civil-twilight';
export function tonightPlan(r, nowScore, now = Date.now()) {
    const hrs = r.hours
        .filter((h) => Date.parse(h.at) > now && isDark(h.darkness))
        .map((h) => ({ h, s: hourOutlook(r, h) }))
        .filter((x) => x.s !== undefined);
    const darkNow = isDark(r.now.darkness);
    if (!hrs.length)
        return { mode: 'now' };
    const best = Math.max(...hrs.map((x) => x.s));
    const cur = r.hours.find((h) => Date.parse(h.at) <= now && now < Date.parse(h.at) + HOUR);
    const curOutlook = cur && isDark(cur.darkness) ? hourOutlook(r, cur) : undefined;
    const ref = Math.max(nowScore ?? 0, curOutlook ?? 0);
    const leadWithBest = !darkNow || (best >= 2 && best >= ref + 1);
    if (leadWithBest) {
        let win;
        if (best >= 1) {
            const i = hrs.findIndex((x) => x.s === best);
            const floor = best >= 2 ? Math.max(best - 1, 2) : best;
            const touching = (j, k) => Math.abs(Date.parse(hrs[j].h.at) - Date.parse(hrs[k].h.at)) <= HOUR;
            let a = i;
            let b = i;
            while (a > 0 && hrs[a - 1].s >= floor && touching(a, a - 1))
                a--;
            while (b < hrs.length - 1 && hrs[b + 1].s >= floor && touching(b, b + 1))
                b++;
            win = { start: hrs[a].h.at, end: new Date(Date.parse(hrs[b].h.at) + HOUR).toISOString(), hour: hrs[i].h };
        }
        if (best >= 2)
            return { mode: 'best', score: best, ...win };
        const clearSky = Math.max(...hrs.map((x) => hourOutlook(r, { ...x.h, cloud: x.h.cloud ? { ...x.h.cloud, pct: 0 } : x.h.cloud }) ?? 0));
        const poor = clearSky < 2 ? 'weak' : hrs.some((x) => x.h.cloud) ? 'cloud' : 'other';
        return { mode: 'best', score: best, ...(win ? { start: win.start, end: win.end } : {}), poor };
    }
    if (nowScore === undefined || nowScore < 2)
        return { mode: 'now' };
    let prev = now;
    let end;
    for (const h of r.hours) {
        const at = Date.parse(h.at);
        if (at <= now)
            continue;
        const s = isDark(h.darkness) ? hourOutlook(r, h) : undefined;
        if (s === undefined || s < Math.max(nowScore - 1, 2) || at - prev > HOUR)
            break;
        end = at + HOUR;
        prev = at;
    }
    return end ? { mode: 'now', until: new Date(end).toISOString() } : { mode: 'now' };
}
export function categoryForScore(score) {
    return score >= 7 ? 'excellent' : score >= 4 ? 'good' : score >= 2 ? 'fair' : 'poor';
}
export function tonightNight(r, now = Date.now()) {
    if (!r)
        return undefined;
    const hrs = r.hours.filter((x) => isDark(x.darkness) && Date.parse(x.at) + HOUR > now);
    if (!hrs.length)
        return undefined;
    const scores = hrs.map((x) => hourOutlook(r, x)).filter((v) => v !== undefined);
    const clouds = hrs.flatMap((x) => (x.cloud ? [x.cloud.pct] : []));
    return {
        ...(scores.length ? { score: Math.max(...scores) } : {}),
        ...(clouds.length ? { cloud: Math.round(clouds.reduce((a, b) => a + b, 0) / clouds.length) } : {}),
    };
}

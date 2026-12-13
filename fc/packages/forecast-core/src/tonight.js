import { fetchCitypage, forecastConditionToCloud, conditionToCloudPct } from "./adapters/eccc-citypage.js";
import { fetchCloudAllModels } from "./adapters/eccc-cloud.js";
import { fetchKpForecast } from "./adapters/kp.js";
import { fetchOvationForLocation } from "./adapters/ovation.js";
import { estimateCloud } from "./cloud-estimate.js";
import { darkWindow, darknessLevel, solarElevation } from "./darkness.js";
import { moonAt, moonlight } from "./moon.js";
import { assessViewing, cloudCap, darknessCap } from "./viewing.js";
export function geomagneticLevel(kp) {
    if (kp >= 5)
        return "storm";
    if (kp >= 4)
        return "active";
    if (kp >= 3)
        return "unsettled";
    return "quiet";
}
const ORDER = ["poor", "fair", "good", "excellent"];
const minCat = (...c) => ORDER[Math.min(...c.map((x) => ORDER.indexOf(x)))];
const HOUR_CONCURRENCY = 4;
function hourStarts(from, count) {
    const t = new Date(from);
    t.setUTCMinutes(0, 0, 0);
    return Array.from({ length: count }, (_, i) => new Date(t.getTime() + (i + 1) * 3600000).toISOString());
}
export async function buildTonight(fetchFn, location, now = new Date(), maxHours = 16) {
    const sources = [];
    const unavailable = [];
    const keep = (s) => {
        if (s.status === "ok") {
            sources.push(s.provenance);
            return s.value;
        }
        unavailable.push({ source: s.source, reason: s.reason, ...(s.detail ? { detail: s.detail } : {}) });
        return undefined;
    };
    const [ovation, kp, citypage, modelsNow] = await Promise.all([
        fetchOvationForLocation(fetchFn, location, now),
        fetchKpForecast(fetchFn, now),
        fetchCitypage(fetchFn, location, now),
        fetchCloudAllModels(fetchFn, location, undefined, now),
    ]);
    const aurora = keep(ovation);
    const kpSeries = keep(kp);
    const page = keep(citypage);
    const okModels = modelsNow.filter((m) => m.status === "ok");
    for (const m of modelsNow)
        keep(m);
    const sunNow = solarElevation(now, location.lat, location.lon);
    const moonNow = moonAt(now, location.lat, location.lon);
    let window = darkWindow(now, location.lat, location.lon, -12);
    if (window && "start" in window) {
        const left = Date.parse(window.end) - now.getTime();
        const solarHour = (((now.getUTCHours() + now.getUTCMinutes() / 60 + location.lon / 15) % 24) + 24) % 24;
        if (left < 2 * 3600000 && solarHour >= 4 && solarHour < 12) {
            const next = darkWindow(new Date(Date.parse(window.end) + 3600000), location.lat, location.lon, -12);
            if (next && "start" in next)
                window = next;
        }
    }
    const curPct = page?.current ? conditionToCloudPct(page.current.condition) : undefined;
    const currentSky = page?.current && curPct !== undefined ? { pct: curPct, at: page.current.at, source: "eccc-current-conditions" } : undefined;
    const publicForecastAt = (iso) => {
        const h = page?.hourly.find((x) => Date.parse(x.at) === Date.parse(iso));
        const mapped = h ? forecastConditionToCloud(h.condition) : undefined;
        return h && mapped ? { pct: mapped.pct, hitRate: mapped.hitRate, wording: h.condition } : undefined;
    };
    const toModelInputs = (ms) => ms.map((m) => ({ model: m.value.model, pct: m.value.cloudPct, issuedAt: m.provenance.issuedAt }));
    const nowHour = okModels[0]?.provenance.validAt ?? (() => { const t = new Date(now); t.setUTCMinutes(0, 0, 0); return t.toISOString(); })();
    const pfNow = publicForecastAt(nowHour) ?? publicForecastAt(hourStarts(now, 1)[0]);
    const cloudNow = estimateCloud({
        validAt: nowHour,
        requestTime: now,
        models: toModelInputs(okModels),
        ...(pfNow ? { publicForecast: pfNow } : {}),
        ...(currentSky ? { currentSky } : {}),
    });
    const cloudFreshness = okModels.some((m) => m.freshness !== "fresh") || (citypage.status === "ok" && citypage.freshness !== "fresh") ? "stale" : "fresh";
    const viewing = assessViewing({
        darkness: darknessLevel(sunNow),
        moonlight: moonlight(moonNow),
        ...(cloudNow ? { cloud: { pct: cloudNow.pct, freshness: cloudFreshness, confidence: cloudNow.confidence } } : {}),
        ...(aurora && ovation.status === "ok" ? { aurora: { value: aurora.nearbyMax, freshness: ovation.freshness } } : {}),
    });
    let endMs = now.getTime() + 12 * 3600000;
    let fromMs = now.getTime();
    if (window && "end" in window) {
        endMs = Date.parse(window.end);
        fromMs = Math.max(now.getTime(), Date.parse(window.start) - 2 * 3600000);
    }
    if (window && "allDark" in window)
        endMs = now.getTime() + 24 * 3600000;
    const count = Math.max(1, Math.min(maxHours, Math.ceil((endMs - fromMs) / 3600000)));
    const hourIsos = hourStarts(new Date(fromMs), count);
    const modelsByHour = new Map();
    const needModels = hourIsos.filter((at) => !publicForecastAt(at));
    for (let i = 0; i < needModels.length; i += HOUR_CONCURRENCY) {
        await Promise.all(needModels.slice(i, i + HOUR_CONCURRENCY).map(async (at) => {
            const ms = await fetchCloudAllModels(fetchFn, location, at, now);
            modelsByHour.set(at, toModelInputs(ms.filter((m) => m.status === "ok")));
        }));
    }
    const hours = [];
    for (const at of hourIsos) {
        const d = new Date(at);
        const el = solarElevation(d, location.lat, location.lon);
        const ml = moonlight(moonAt(d, location.lat, location.lon));
        const pf = publicForecastAt(at);
        const models = pf ? [] : (modelsByHour.get(at) ?? []);
        const cloud = estimateCloud({ validAt: at, requestTime: now, models, ...(pf ? { publicForecast: pf } : {}), ...(currentSky ? { currentSky } : {}) });
        const darkness = darknessLevel(el);
        hours.push({
            at,
            sunElevationDeg: Math.round(el * 10) / 10,
            darkness,
            moonlight: ml,
            ...(cloud ? { cloud, sky: minCat(darknessCap(darkness), ml === "bright" ? "good" : "excellent", cloudCap(cloud.pct)) } : {}),
        });
    }
    let bestSkyWindow;
    let run = [];
    const flush = () => {
        if (run.length >= 2) {
            const sky = minCat(...run.map((h) => h.sky));
            const cand = { start: run[0].at, end: new Date(Date.parse(run.at(-1).at) + 3600000).toISOString(), sky };
            const len = (w) => Date.parse(w.end) - Date.parse(w.start);
            if (!bestSkyWindow || len(cand) > len(bestSkyWindow))
                bestSkyWindow = cand;
        }
        run = [];
    };
    for (const h of hours) {
        if (h.sky && ORDER.indexOf(h.sky) >= ORDER.indexOf("good"))
            run.push(h);
        else
            flush();
    }
    flush();
    let geomagnetic;
    if (kpSeries) {
        const startMs = now.getTime() - 3 * 3600000;
        const bins = kpSeries.bins.filter((b) => Date.parse(b.start) + 3 * 3600000 > startMs && Date.parse(b.start) < endMs);
        if (bins.length) {
            const maxKp = Math.max(...bins.map((b) => b.kp));
            geomagnetic = { maxKp, level: geomagneticLevel(maxKp), bins };
        }
    }
    return {
        location,
        generatedAt: now.toISOString(),
        now: {
            viewing,
            darkness: darknessLevel(sunNow),
            sunElevationDeg: Math.round(sunNow * 10) / 10,
            moon: { ...moonNow, light: moonlight(moonNow) },
            ...(cloudNow ? { cloud: cloudNow } : {}),
            ...(aurora && ovation.status === "ok" ? { aurora: { ...aurora, freshness: ovation.freshness, validAt: ovation.provenance.validAt } } : {}),
            ...(page?.current ? { currentConditions: { wording: page.current.condition, at: page.current.at, siteName: page.siteName } } : {}),
        },
        darkWindow: window,
        hours,
        ...(bestSkyWindow ? { bestSkyWindow } : {}),
        ...(geomagnetic ? { geomagnetic } : {}),
        sources,
        unavailable,
    };
}

import { viewingScore, nightOutlookScore } from '@northlight/forecast-core';
import { t } from '@/i18n';
import { fmtDateTime, fmtTime } from './format';
import { RATING } from './rating-colors';
import { categoryForScore } from './tonight-plan';
export { categoryForScore, hourOutlook, tonightPlan } from './tonight-plan';
export function ratingLabel(c) {
    return c ? t(`rating.${c}`) : t('common.unavailable');
}
export function viewingHeadline(c) {
    return c ? t(`headline.${c}`) : t('tonight.unavailable');
}
export function ratingColor(c) {
    return c ? RATING[c] : RATING.unavailable;
}
export function answerLine(c) {
    return c ? t(`answer.${c}`) : t('answer.none');
}
export function nowExplanation(r) {
    const v = r.now.viewing;
    const tz = r.location.timeZone;
    if (v.status === 'unavailable') {
        const cloud = v.missing.includes('cloud');
        const aurora = v.missing.includes('aurora-activity');
        return t(cloud && aurora ? 'why.missing.both' : cloud ? 'why.missing.cloud' : 'why.missing.aurora');
    }
    if (v.category === 'excellent')
        return t('why.excellent');
    const poor = v.category === 'poor';
    switch (v.limitedBy[0]) {
        case 'darkness':
            if (r.darkWindow && 'start' in r.darkWindow && Date.parse(r.darkWindow.start) > Date.now()) {
                return t('why.notDarkUntil', { time: fmtTime(r.darkWindow.start, tz) });
            }
            return r.now.darkness === 'daylight' ? t('why.daylight') : t('why.bright');
        case 'cloud':
            return poor ? t('why.cloud') : t('why.someCloud');
        case 'aurora-activity':
            return poor ? t('why.aurora') : t('why.auroraModerate');
        case 'moonlight':
            return t('why.moon');
        default:
            return '';
    }
}
export function auroraWord(v) {
    if (v < 5)
        return t('aurora.low');
    if (v < 15)
        return t('aurora.moderate');
    if (v < 30)
        return t('aurora.high');
    return t('aurora.veryHigh');
}
export function skyWord(pct) {
    if (pct === undefined)
        return t('sky.noData');
    if (pct < 30)
        return t('sky.clear');
    if (pct < 70)
        return t('sky.some');
    return t('sky.cloudy');
}
export function cloudWord(pct) {
    if (pct < 20)
        return t('cloud.clear');
    if (pct < 45)
        return t('cloud.mostlyClear');
    if (pct < 70)
        return t('cloud.partly');
    if (pct < 90)
        return t('cloud.mostlyCloudy');
    return t('cloud.overcast');
}
export function cloudNote(c) {
    if (c.notes.includes('forecast-clearer-than-models') || c.notes.includes('models-disagree'))
        return t('cloud.disagree');
    if (c.confidence === 'low')
        return t('cloud.uncertain');
    return confidenceWord(c.confidence);
}
export function confidenceWord(c) {
    return t(`conf.${c}`);
}
export function geomagneticLabel(l) {
    return t(`geo.${l}`);
}
export function moonLine(r) {
    const m = r.now.moon;
    const lit = Math.round(m.illumination * 100);
    const phase = lit >= 97 ? t('moon.full') : lit <= 3 ? t('moon.new') : t('moon.lit', { pct: lit });
    return t('moon.line', { phase, where: m.altitudeDeg > 0 ? t('moon.up') : t('moon.down') });
}
export function sourceName(s) {
    return t(`src.${s}`);
}
export function reasonText(reason) {
    const known = ['network-error', 'http-error', 'malformed-response', 'outside-coverage', 'no-data-for-time', 'expired'];
    return known.includes(reason) ? t(`reason.${reason}`) : reason;
}
export function alertText(d, place) {
    if (!d.send)
        return undefined;
    const name = place.name.split(',')[0];
    const tz = place.timeZone;
    switch (d.kind) {
        case 'now':
            return { title: t('alert.now.title', { place: name }), body: d.auroraElevated ? t('alert.now.bodyElevated') : t('alert.now.body') };
        case 'evening': {
            const vars = { start: fmtTime(d.window.start, tz), end: fmtTime(d.window.end, tz) };
            return { title: t('alert.evening.title', { place: name }), body: d.outlook === 'elevated' ? t('alert.evening.bodyElevated', vars) : t('alert.evening.body', vars) };
        }
        case 'tomorrow':
            return { title: t('alert.tomorrow.title', { place: name }), body: t('alert.tomorrow.body', { n: d.score }) };
        case 'storm':
            return { title: t('alert.storm.title'), body: t('alert.storm.body', { kp: Math.round(d.peakKp), time: fmtDateTime(d.peakStart) }) };
    }
}
export function scoreFor(r) {
    const v = r.now.viewing;
    if (v.status !== 'ok' || !r.now.cloud || !r.now.aurora)
        return undefined;
    return viewingScore({ category: v.category, darkness: r.now.darkness, cloudPct: r.now.cloud.pct, ovation: r.now.aurora.nearbyMax, moonlight: r.now.moon.light });
}
export function hourReason(r, h) {
    const at = Date.parse(h.at);
    const bin = r.geomagnetic?.bins.find((b) => Date.parse(b.start) <= at && at < Date.parse(b.start) + 3 * 3600000);
    const kp = bin?.kp ?? r.geomagnetic?.maxKp;
    if (kp === undefined)
        return undefined;
    return h.cloud ? t('tonight.bestReason', { cloud: Math.round(h.cloud.pct), kp: Math.round(kp) }) : t('tonight.bestReasonKp', { kp: Math.round(kp) });
}
export function scoreRatingKey(score) {
    return `rating.${categoryForScore(score)}`;
}
export function nightOutlook(n, loc) {
    return nightOutlookScore(n, loc);
}
export function scoreColor(score) {
    if (score === undefined)
        return RATING.unavailable;
    return score >= 7 ? RATING.excellent : score >= 4 ? RATING.good : score >= 2 ? RATING.fair : RATING.poor;
}

export const CLOUD_POLICY = {
    currentTauHours: 6,
    currentMaxLeadHours: 6,
    currentMaxAgeMinutes: 90,
    spreadMedium: 25,
    spreadLow: 50,
    longLeadHours: 24,
    hitRateHigh: 0.85,
    hitRateMedium: 0.65,
};
const RANK = { high: 2, medium: 1, low: 0 };
const lower = (a, b) => (RANK[a] <= RANK[b] ? a : b);
const higher = (a, b) => (RANK[a] >= RANK[b] ? a : b);
export function estimateCloud(args) {
    const { models, publicForecast } = args;
    if (models.length === 0 && !publicForecast)
        return undefined;
    const notes = [];
    const validMs = Date.parse(args.validAt);
    const modelRange = models.length
        ? { min: Math.min(...models.map((m) => m.pct)), max: Math.max(...models.map((m) => m.pct)) }
        : undefined;
    let pct;
    let confidence;
    let method;
    if (publicForecast) {
        method = "eccc-forecast";
        pct = publicForecast.pct;
        confidence =
            publicForecast.hitRate >= CLOUD_POLICY.hitRateHigh ? "high" : publicForecast.hitRate >= CLOUD_POLICY.hitRateMedium ? "medium" : "low";
        if (modelRange && pct < 50 && modelRange.max >= 80) {
            notes.push("forecast-clearer-than-models");
            confidence = "low";
        }
    }
    else {
        method = "conservative-models";
        const { min, max } = modelRange;
        pct = max;
        confidence = "high";
        if (models.length === 1) {
            notes.push("single-model");
            confidence = "medium";
        }
        if (max - min >= CLOUD_POLICY.spreadLow) {
            notes.push("models-disagree");
            confidence = "low";
        }
        else if (max - min >= CLOUD_POLICY.spreadMedium) {
            confidence = lower(confidence, "medium");
        }
        const newestRun = Math.max(...models.map((m) => Date.parse(m.issuedAt)));
        if ((validMs - newestRun) / 3600000 > CLOUD_POLICY.longLeadHours) {
            notes.push("long-lead");
            confidence = lower(confidence, "medium");
        }
    }
    let currentWeight = 0;
    const cur = args.currentSky;
    if (cur) {
        const ageMin = (args.requestTime.getTime() - Date.parse(cur.at)) / 60000;
        const leadH = (validMs - Date.parse(cur.at)) / 3600000;
        if (ageMin >= 0 && ageMin <= CLOUD_POLICY.currentMaxAgeMinutes && leadH >= 0 && leadH <= CLOUD_POLICY.currentMaxLeadHours) {
            currentWeight = Math.exp(-leadH / CLOUD_POLICY.currentTauHours);
            const base = pct;
            pct = currentWeight * cur.pct + (1 - currentWeight) * base;
            if (cur.pct - base >= 50)
                notes.push("observed-cloudier-than-forecast");
            else if (base - cur.pct >= 50)
                notes.push("observed-clearer-than-forecast");
            if (leadH <= 3)
                confidence = higher(confidence, "medium");
        }
    }
    return {
        pct: Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10,
        confidence,
        method,
        nowcast: currentWeight > 0,
        notes,
        ...(modelRange ? { modelRange } : {}),
        ...(publicForecast ? { wording: publicForecast.wording } : {}),
        currentWeight: Math.round(currentWeight * 1000) / 1000,
    };
}

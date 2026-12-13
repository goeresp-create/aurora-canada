const ORDER = ["poor", "fair", "good", "excellent"];
export function darknessCap(d) {
    switch (d) {
        case "daylight":
        case "civil-twilight":
            return "poor";
        case "nautical-twilight":
            return "good";
        case "astronomical-twilight":
        case "night":
            return "excellent";
    }
}
export function moonCap(m, ovationValue) {
    if (m !== "bright")
        return "excellent";
    return ovationValue !== undefined && ovationValue >= 30 ? "excellent" : "good";
}
export function cloudCap(pct) {
    if (pct >= 80)
        return "poor";
    if (pct >= 50)
        return "fair";
    if (pct >= 25)
        return "good";
    return "excellent";
}
export function auroraCap(ovationValue) {
    if (ovationValue < 5)
        return "poor";
    if (ovationValue < 15)
        return "fair";
    if (ovationValue < 30)
        return "good";
    return "excellent";
}
export function assessViewing(input) {
    const missing = [];
    if (!input.cloud)
        missing.push("cloud");
    if (!input.aurora)
        missing.push("aurora-activity");
    if (!input.cloud || !input.aurora)
        return { status: "unavailable", missing };
    const caps = {
        darkness: darknessCap(input.darkness),
        moonlight: moonCap(input.moonlight, input.aurora.value),
        cloud: cloudCap(input.cloud.pct),
        "aurora-activity": auroraCap(input.aurora.value),
    };
    const rank = (c) => ORDER.indexOf(c);
    const minRank = Math.min(...Object.values(caps).map(rank));
    const category = ORDER[minRank];
    const limitedBy = Object.keys(caps).filter((k) => rank(caps[k]) === minRank && category !== "excellent");
    return {
        status: "ok",
        category,
        limitedBy,
        reducedConfidence: input.cloud.freshness !== "fresh" || input.aurora.freshness !== "fresh" || input.cloud.confidence === "low",
        caps,
        isHeuristic: true,
    };
}
export const SCORE_BANDS = {
    poor: [0, 2],
    fair: [2, 4],
    good: [4, 7],
    excellent: [7, 10],
};
const DARKNESS_FACTOR = {
    daylight: 0,
    "civil-twilight": 0,
    "nautical-twilight": 0.5,
    "astronomical-twilight": 0.85,
    night: 1,
};
export function auroraFactor(ovation) {
    const pts = [
        [0, 0],
        [5, 0.25],
        [15, 0.6],
        [30, 0.85],
        [50, 1],
    ];
    if (ovation >= 50)
        return 1;
    for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        if (ovation <= x1)
            return y0 + ((Math.max(ovation, 0) - x0) / (x1 - x0)) * (y1 - y0);
    }
    return 1;
}
export function viewingScore(i) {
    const moon = i.moonlight === "bright" && i.ovation < 30 ? 0.75 : i.moonlight === "some" ? 0.9 : 1;
    const raw = 10 * DARKNESS_FACTOR[i.darkness] * (1 - Math.min(100, Math.max(0, i.cloudPct)) / 100) * auroraFactor(i.ovation) * moon;
    const [lo, hi] = SCORE_BANDS[i.category];
    return Math.round(Math.min(hi, Math.max(lo, raw)));
}

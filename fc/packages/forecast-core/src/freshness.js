export const FRESHNESS_POLICY = {
    "noaa-swpc-ovation": { staleAfter: 20, expireAfter: 90 },
    "noaa-swpc-kp-forecast": { staleAfter: 6 * 60, expireAfter: 24 * 60 },
    "noaa-swpc-27day": { staleAfter: 8 * 24 * 60, expireAfter: 15 * 24 * 60 },
    "eccc-hrdps-cloud": { staleAfter: 12 * 60, expireAfter: 24 * 60 },
    "eccc-rdps-cloud": { staleAfter: 12 * 60, expireAfter: 24 * 60 },
    "eccc-gdps-cloud": { staleAfter: 18 * 60, expireAfter: 36 * 60 },
    "eccc-citypage": { staleAfter: 90, expireAfter: 6 * 60 },
    "nav-canada-metar": { staleAfter: 75, expireAfter: 90 },
    "computed-solar": { staleAfter: Infinity, expireAfter: Infinity },
};
export function assessFreshness(source, issuedAt, now) {
    const issued = Date.parse(issuedAt);
    if (Number.isNaN(issued))
        return "expired";
    const ageMin = (now.getTime() - issued) / 60000;
    const p = FRESHNESS_POLICY[source];
    if (ageMin <= p.staleAfter)
        return "fresh";
    if (ageMin <= p.expireAfter)
        return "stale";
    return "expired";
}

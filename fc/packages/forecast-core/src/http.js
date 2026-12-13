export function timeoutSignal(ms) {
    const AS = globalThis.AbortSignal;
    if (AS && typeof AS.timeout === "function")
        return AS.timeout(ms);
    if (typeof AbortController === "undefined")
        return undefined;
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
}
export function queryString(params) {
    return Object.entries(params)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join("&");
}
export async function fetchJson(fetchFn, url, source, timeoutMs = 20000) {
    let res;
    try {
        res = await fetchFn(url, withSignal(timeoutMs));
    }
    catch (err) {
        return fail(source, "network-error", String(err));
    }
    if (!res.ok)
        return fail(source, "http-error", `HTTP ${res.status}`);
    let text;
    try {
        text = await res.text();
    }
    catch (err) {
        return fail(source, "network-error", `body read failed: ${String(err)}`);
    }
    try {
        return { ok: true, body: JSON.parse(text), text };
    }
    catch {
        return fail(source, "malformed-response", `not JSON: ${text.slice(0, 200)}`);
    }
}
function fail(source, reason, detail) {
    return { ok: false, unavailable: { status: "unavailable", source, reason, detail } };
}
export function unavailable(source, reason, detail) {
    return detail === undefined
        ? { status: "unavailable", source, reason }
        : { status: "unavailable", source, reason, detail };
}
export function isIsoUtc(s) {
    return typeof s === "string" && !Number.isNaN(Date.parse(s));
}
export function normalizeUtc(s) {
    return /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? new Date(s).toISOString() : new Date(s + "Z").toISOString();
}
export function withSignal(ms) {
    const signal = timeoutSignal(ms);
    return signal ? { signal } : {};
}

export class FixtureInLiveViewError extends Error {
    constructor(source) {
        super(`Fixture data from ${source} must not be shown in a live view`);
        this.name = "FixtureInLiveViewError";
    }
}
export function forLiveView(s) {
    if (s.status === "ok" && s.provenance.origin !== "live") {
        throw new FixtureInLiveViewError(s.provenance.source);
    }
    return s;
}

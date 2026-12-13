import * as A from "astronomy-engine";
export function moonAt(date, lat, lon) {
    const observer = new A.Observer(lat, lon, 0);
    const eq = A.Equator(A.Body.Moon, date, observer, true, true);
    const hor = A.Horizon(date, observer, eq.ra, eq.dec);
    const illum = A.Illumination(A.Body.Moon, date);
    return {
        altitudeDeg: Math.round(hor.altitude * 100) / 100,
        illumination: Math.round(illum.phase_fraction * 1000) / 1000,
    };
}
export function moonlight(m) {
    if (m.altitudeDeg <= 0 || m.illumination < 0.25)
        return "none";
    if (m.illumination >= 0.6 && m.altitudeDeg >= 10)
        return "bright";
    return "some";
}

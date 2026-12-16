import { buildNights, buildTonight, distanceKm, fetchKpForecast, fetchKpOutlook, OVATION_URL, ovationRibbons, parseOvation, } from '@northlight/forecast-core';
import { auroraWord, categoryForScore, cloudWord, hourOutlook, hourReason, nightOutlook, nowExplanation, scoreColor, scoreFor, scoreRatingKey, skyWord, tonightPlan, viewingHeadline, } from '@/lib/copy';
import { tonightNight } from '@/lib/tonight-plan';
import { fmtHour, fmtTime } from '@/lib/format';
import { language, locale, t } from '@/i18n';
const W = window;
const L = W.FC_T ?? {};
const PLACES = W.FC_PLACES ?? [];
const lbl = (k, v) => {
    let s = L[k] ?? k;
    if (v)
        for (const [a, b] of Object.entries(v))
            s = s.split(`{${a}}`).join(String(b));
    return s;
};
const TIMEOUT_MS = 15000;
const memo = new Map();
const sharedFetch = (url) => {
    let p = memo.get(url);
    if (!p) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        p = fetch(url, { signal: ctrl.signal })
            .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.text() }))
            .finally(() => clearTimeout(timer));
        p.catch(() => memo.delete(url));
        memo.set(url, p);
    }
    return p.then((x) => ({ ok: x.ok, status: x.status, text: () => Promise.resolve(x.body) }));
};
const tonightCache = new Map();
const tonight = (p) => {
    let r = tonightCache.get(p.id);
    if (!r) {
        r = buildTonight(sharedFetch, p, new Date());
        tonightCache.set(p.id, r);
    }
    return r;
};
let kpShared;
const nights = async (p) => {
    const now = new Date();
    kpShared ?? (kpShared = Promise.all([fetchKpForecast(sharedFetch, now), fetchKpOutlook(sharedFetch, now)]));
    const [kp, outlook] = await kpShared;
    const r = await buildNights(sharedFetch, p, now, {
        nights: 7,
        ...(kp.status === 'ok' ? { kp: kp.value } : {}),
        ...(outlook.status === 'ok' ? { outlook: outlook.value } : {}),
    });
    return r.nights;
};
function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls)
        e.className = cls;
    if (text !== undefined)
        e.textContent = String(text);
    return e;
}
const isDark = (d) => d !== 'daylight' && d !== 'civil-twilight';
const trimStop = (s) => s.replace(/[.。]\s*$/, '');
const lowerFirst = (s) => (language() === 'en' || language() === 'fr' || language() === 'pt-BR' ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const BEST_TIME_MIN = 4;
function localClock(tz) {
    return fmtTime(new Date().toISOString(), tz);
}
function dayLabel(date) {
    return new Intl.DateTimeFormat(locale(), { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}
function answer(r) {
    const tz = r.location.timeZone;
    const v = r.now.viewing;
    const cat = v.status === 'ok' ? v.category : undefined;
    const score = scoreFor(r);
    const plan = tonightPlan(r, score);
    const darkNow = isDark(r.now.darkness);
    const nowRating = score !== undefined ? t(scoreRatingKey(score)) : cat ? t(`rating.${cat}`) : undefined;
    const reason = nowExplanation(r);
    let eyebrow;
    let headline = viewingHeadline(cat);
    let big = score;
    let why = reason;
    let pill;
    if (plan.mode === 'best') {
        eyebrow = plan.start && plan.end && plan.score >= BEST_TIME_MIN ? t('tonight.bestTonight', { start: fmtHour(plan.start, tz), end: fmtHour(plan.end, tz) }) : t('tonight.outlook');
        headline = viewingHeadline(categoryForScore(plan.score));
        big = plan.score;
        why = plan.hour ? hourReason(r, plan.hour) : t(plan.poor === 'weak' ? 'tonight.poorWeak' : plan.poor === 'cloud' ? 'tonight.poorCloud' : 'tonight.poorOther');
        if (darkNow && nowRating)
            pill = score !== undefined ? t('tonight.nowPill', { rating: nowRating, score }) : t('tonight.nowPillNoScore', { rating: nowRating });
        else if (reason)
            pill = t('tonight.nowPillReason', { reason: lowerFirst(trimStop(reason)) });
    }
    else {
        eyebrow = cat ? t('tonight.rightNow') : undefined;
        pill = plan.until ? t('tonight.untilPill', { end: fmtHour(plan.until, tz) }) : undefined;
    }
    return { eyebrow, headline, big, why, pill };
}
function darkLine(r) {
    const tz = r.location.timeZone;
    const w = r.darkWindow;
    if (!w)
        return lbl('noDark');
    if ('allDark' in w)
        return lbl('allDark');
    return `${fmtTime(w.start, tz)} – ${fmtTime(w.end, tz)}`;
}
function moonText(r) {
    const pct = Math.round(r.now.moon.illumination * 100);
    return pct >= 97 ? t('moon.full') : pct <= 3 ? t('moon.new') : t('moon.pctLit', { pct });
}
function sourcesLine(r) {
    const parts = [t('tonight.updated', { time: fmtTime(r.generatedAt, r.location.timeZone) })];
    if (r.unavailable.length)
        parts.push(lbl('someMissing'));
    return parts.join(' · ');
}
function scoreBadge(n, size = 'lg') {
    const b = h('div', `fc-score fc-score-${size}`);
    b.style.setProperty('--c', scoreColor(n));
    b.append(h('strong', '', n ?? '–'), h('span', '', '/10'));
    return b;
}
function card(p, onPick) {
    const el = h('article', 'fc-card is-loading');
    el.dataset.id = p.id;
    const head = h('header', 'fc-card-head');
    const name = h('h3', '', p.name);
    const sub = h('p', 'fc-sub', [p.region, localClock(p.timeZone)].filter(Boolean).join(' · '));
    head.append(name, sub);
    const body = h('div', 'fc-card-body');
    body.append(h('p', 'fc-loading', lbl('loading')));
    const more = h('button', 'fc-more', lbl('seeHours'));
    more.type = 'button';
    el.addEventListener('click', (e) => {
        if (e.target.closest('a'))
            return;
        onPick(p);
    });
    el.tabIndex = -1;
    el.append(head, body, more);
    tonight(p).then((r) => {
        el.classList.remove('is-loading');
        body.replaceChildren(...cardBody(r));
    }, () => {
        el.classList.remove('is-loading');
        body.replaceChildren(h('p', 'fc-error', lbl('failed')));
    });
    return el;
}
function cardBody(r) {
    const a = answer(r);
    const top = h('div', 'fc-answer');
    const words = h('div', 'fc-words');
    if (a.eyebrow)
        words.append(h('p', 'fc-eyebrow', a.eyebrow));
    words.append(h('p', 'fc-headline', a.headline));
    top.append(scoreBadge(a.big), words);
    const out = [top];
    if (a.why)
        out.push(h('p', 'fc-why', a.why));
    if (a.pill)
        out.push(h('p', 'fc-pill', a.pill));
    const facts = h('dl', 'fc-facts');
    const fact = (k, v) => {
        const d = h('div');
        d.append(h('dt', '', k), h('dd', '', v));
        facts.append(d);
    };
    const c = r.now.cloud;
    fact(t('tonight.cloud'), c ? `${cloudWord(c.pct)} · ${Math.round(c.pct)}%` : t('common.unavailable'));
    fact(t('tonight.aurora'), r.now.aurora ? auroraWord(r.now.aurora.nearbyMax) : t('common.unavailable'));
    fact(t('tonight.darkHours'), darkLine(r));
    fact(t('tonight.moon'), moonText(r));
    out.push(facts, h('p', 'fc-stamp', sourcesLine(r)));
    return out;
}
function hourTable(r) {
    const tz = r.location.timeZone;
    const now = Date.now();
    const hrs = r.hours.filter((x) => isDark(x.darkness) && Date.parse(x.at) + 3600000 > now);
    const wrap = h('div', 'fc-hours');
    if (!hrs.length) {
        wrap.append(h('p', 'fc-empty', lbl('noDarkHours')));
        return wrap;
    }
    const chart = h('ol', 'fc-bars');
    chart.setAttribute('aria-label', t('aurora.outlookHourly'));
    for (const x of hrs) {
        const s = hourOutlook(r, x);
        const at = Date.parse(x.at);
        const bin = r.geomagnetic?.bins.find((b) => Date.parse(b.start) <= at && at < Date.parse(b.start) + 3 * 3600000);
        const li = h('li', 'fc-bar');
        li.style.setProperty('--v', String((s ?? 0) / 10));
        li.style.setProperty('--c', scoreColor(s));
        const pct = x.cloud ? Math.round(x.cloud.pct) : undefined;
        li.title = [fmtHour(x.at, tz), s !== undefined ? t('tonight.scoreShort', { n: s }) : '', pct !== undefined ? `${pct}% ${lbl('cloudShort')}` : ''].filter(Boolean).join(' · ');
        const col = h('div', 'fc-bar-col');
        col.append(h('span', 'fc-bar-n', s ?? '–'), h('span', 'fc-bar-fill'));
        const kp = bin ? Math.round(bin.kp * 10) / 10 : undefined;
        li.append(h('span', 'fc-bar-t', fmtHour(x.at, tz)), col, ...mini('fc-cloud', pct === undefined ? 0 : pct / 100, pct !== undefined ? `${pct}%` : '–', skyWord(pct)), ...mini('fc-kp', kp === undefined ? 0 : kp / 9, kp !== undefined ? `Kp ${Math.round(kp)}` : '–'), h('span', `fc-bar-moon moon-${x.moonlight}`, x.moonlight === 'bright' ? '◐' : x.moonlight === 'some' ? '◔' : '○'));
        chart.append(li);
    }
    const scroller = h('div', 'fc-scroll');
    scroller.append(chart);
    const rows = h('div', 'fc-rows');
    const names = h('div', 'fc-rowlabels');
    names.setAttribute('aria-hidden', 'true');
    names.append(h('span', 'rl-t'), h('span', 'rl-score', lbl('rowScore')), h('span', 'rl-mini', lbl('rowCloud')), h('span', 'rl-mini', lbl('rowKp')), h('span', 'rl-moon', lbl('rowMoon')));
    rows.append(names, scroller);
    wrap.append(rows);
    sideScroll(scroller, wrap);
    const legend = h('p', 'fc-legend');
    legend.append(h('span', '', lbl('legendBar')), h('span', '', lbl('legendCloud')), h('span', '', lbl('legendMoon')));
    wrap.append(legend, h('p', 'fc-note', t('aurora.outlookNote')));
    return wrap;
}
function mini(cls, frac, text, title) {
    const m = h('div', `fc-mini ${cls}`);
    if (title)
        m.title = title;
    const f = h('span', 'fc-mini-fill');
    f.style.height = `${Math.max(4, Math.min(1, frac) * 100)}%`;
    m.append(f);
    return [m, h('span', `fc-mini-n ${cls}-n`, text)];
}
function sideScroll(el, wrap) {
    const hint = h('p', 'fc-scroll-hint', lbl('scrollHint'));
    const update = () => {
        const more = el.scrollWidth > el.clientWidth + 2;
        hint.hidden = !more;
    };
    wrap.append(hint);
    requestAnimationFrame(update);
    addEventListener('resize', update);
    el.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth)
            return;
        const max = el.scrollWidth - el.clientWidth;
        if ((e.deltaY > 0 && el.scrollLeft < max - 1) || (e.deltaY < 0 && el.scrollLeft > 0)) {
            el.scrollLeft += e.deltaY;
            e.preventDefault();
        }
    }, { passive: false });
    let startX = 0;
    let startLeft = 0;
    let id;
    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || el.scrollWidth <= el.clientWidth)
            return;
        id = e.pointerId;
        startX = e.clientX;
        startLeft = el.scrollLeft;
        el.setPointerCapture(id);
        el.classList.add('is-dragging');
    });
    el.addEventListener('pointermove', (e) => {
        if (e.pointerId === id)
            el.scrollLeft = startLeft - (e.clientX - startX);
    });
    const end = (e) => {
        if (e.pointerId !== id)
            return;
        id = undefined;
        el.classList.remove('is-dragging');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
}
function nightsTable(p, list, r) {
    const first = tonightNight(r);
    const table = h('table', 'fc-nights');
    const head = h('thead');
    const hr = h('tr');
    for (const k of ['night', 'outlook', 'cloud', 'kp', 'dark', 'moon'])
        hr.append(h('th', '', lbl(`col.${k}`)));
    head.append(hr);
    const body = h('tbody');
    list.forEach((n, i) => {
        const t0 = i === 0 ? first : undefined;
        const s = t0?.score ?? nightOutlook(n, p);
        const cloudPct = t0?.cloud ?? n.cloud?.pct;
        const tr = h('tr');
        const th = h('th', '', dayLabel(n.date) + (t0 ? ' †' : ''));
        th.scope = 'row';
        const sc = h('td', 'fc-n-score');
        const bar = h('span', 'fc-n-bar');
        bar.style.setProperty('--v', String((s ?? 0) / 10));
        bar.style.setProperty('--c', scoreColor(s));
        sc.append(h('strong', '', s ?? '–'), bar, h('span', 'fc-n-word', s !== undefined ? t(scoreRatingKey(s)) : ''));
        const kp = n.kp ? `${Math.round(n.kp.max)}${n.kp.source === 'outlook' ? '*' : ''}` : '–';
        tr.append(th, sc, h('td', '', cloudPct !== undefined ? `${cloudPct}%` : '–'), h('td', n.kp?.source === 'outlook' ? 'fc-dim' : '', kp), h('td', '', lbl('hoursN', { n: String(n.darkHours).replace('.', language() === 'fr' || language() === 'pt-BR' ? ',' : '.') })), h('td', '', `${Math.round(n.moonIllumination * 100)}%`));
        body.append(tr);
    });
    table.append(head, body);
    const wrap = h('div', 'fc-nights-wrap');
    wrap.append(table, ...(first ? [h('p', 'fc-note', lbl('tonightNote'))] : []), h('p', 'fc-note', lbl('nightsNote')));
    return wrap;
}
function detail(target, p) {
    target.replaceChildren();
    target.dataset.id = p.id;
    const head = h('div', 'fc-detail-head');
    head.append(h('p', 'fc-kicker', lbl('detailKicker')), h('h2', '', p.name));
    if (p.page) {
        const a = h('a', 'fc-link', lbl('aboutPlace', { place: p.name }));
        a.href = p.page;
        head.append(a);
    }
    const grid = h('div', 'fc-detail-grid');
    const left = h('section', 'fc-panel fc-panel-wide');
    left.append(h('h3', '', lbl('hoursH')), h('p', 'fc-loading', lbl('loading')));
    const right = h('section', 'fc-panel');
    right.append(h('h3', '', lbl('nightsH')), h('p', 'fc-loading', lbl('loading')));
    grid.append(left, auroraMap(p), right);
    target.append(head, grid);
    tonight(p).then((r) => left.replaceChildren(h('h3', '', lbl('hoursH')), hourTable(r)), () => left.replaceChildren(h('h3', '', lbl('hoursH')), h('p', 'fc-error', lbl('failed'))));
    Promise.all([nights(p), tonight(p).catch(() => undefined)]).then(([list, r]) => right.replaceChildren(h('h3', '', lbl('nightsH')), nightsTable(p, list, r)), () => right.replaceChildren(h('h3', '', lbl('nightsH')), h('p', 'fc-error', lbl('failed'))));
}
function board(root) {
    const cards = h('div', 'fc-cards');
    const tools = h('div', 'fc-tools');
    const locate = h('button', 'fc-locate', lbl('useLocation'));
    locate.type = 'button';
    const status = h('span', 'fc-locate-msg');
    status.setAttribute('aria-live', 'polite');
    const find = h('div', 'fc-find');
    const input = h('input', 'fc-search');
    input.type = 'search';
    input.placeholder = lbl('search');
    input.setAttribute('aria-label', lbl('search'));
    input.autocomplete = 'off';
    const results = h('ul', 'fc-results');
    results.hidden = true;
    find.append(input, results);
    tools.append(find, locate, status);
    const det = h('div', 'fc-detail');
    det.id = 'hours';
    root.replaceChildren(tools, cards, det);
    const places = [...PLACES];
    const pick = (p, scroll = true) => {
        cards.querySelectorAll('.fc-card').forEach((c) => c.classList.toggle('is-picked', c.dataset.id === p.id));
        detail(det, p);
        const u = new URL(location.href);
        u.searchParams.set('place', p.id);
        history.replaceState(null, '', u);
        if (scroll)
            det.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    let saved = loadSaved();
    const isSaved = (p) => saved.some((x) => x.id === p.id);
    const addCard = (p, front = false) => {
        cards.querySelector(`[data-id="${CSS.escape(p.id)}"]`)?.remove();
        const c = card(p, pick);
        const row = h('div', 'fc-card-actions');
        const star = h('button', 'fc-save', isSaved(p) ? lbl('saved') : lbl('save'));
        star.type = 'button';
        star.setAttribute('aria-pressed', String(isSaved(p)));
        star.addEventListener('click', (e) => {
            e.stopPropagation();
            saved = isSaved(p) ? saved.filter((x) => x.id !== p.id) : [...saved, p];
            storeSaved(saved);
            star.textContent = isSaved(p) ? lbl('saved') : lbl('save');
            star.setAttribute('aria-pressed', String(isSaved(p)));
        });
        const rm = h('button', 'fc-remove', lbl('remove'));
        rm.type = 'button';
        rm.addEventListener('click', (e) => {
            e.stopPropagation();
            saved = saved.filter((x) => x.id !== p.id);
            storeSaved(saved);
            c.remove();
        });
        row.append(star, rm);
        c.querySelector('.fc-card-head')?.after(row);
        if (front)
            cards.prepend(c);
        else
            cards.append(c);
        return c;
    };
    for (const p of places)
        cards.append(card(p, pick));
    for (const p of saved)
        addCard(p);
    if (saved.length)
        tools.after(h('p', 'fc-saved-note', lbl('savedNote')));
    const wanted = new URL(location.href).searchParams.get('place');
    const known = [...places, ...saved].find((p) => p.id === wanted);
    pick(known ?? places[0], false);
    if (!known && wanted?.startsWith('t-')) {
        void towns().then((list) => {
            const tw = list.find((t) => townPlace(t).id === wanted);
            if (!tw)
                return;
            const p = townPlace(tw);
            addCard(p, true);
            pick(p, false);
        });
    }
    let seq = 0;
    const choose = (tw) => {
        const p = townPlace(tw);
        input.value = '';
        results.hidden = true;
        addCard(p, true);
        pick(p);
    };
    input.addEventListener('input', async () => {
        const my = ++seq;
        const list = await searchTowns(input.value);
        if (my !== seq)
            return;
        results.replaceChildren();
        if (input.value.trim().length < 2) {
            results.hidden = true;
            return;
        }
        if (!list.length)
            results.append(h('li', 'fc-results-none', lbl('searchNone')));
        for (const tw of list) {
            const li = h('li');
            const b = h('button', '', `${tw.name}, ${tw.prov}`);
            b.type = 'button';
            b.addEventListener('click', () => choose(tw));
            li.append(b);
            results.append(li);
        }
        results.hidden = false;
    });
    input.addEventListener('keydown', async (e) => {
        if (e.key === 'Enter') {
            const list = await searchTowns(input.value, 1);
            if (list[0])
                choose(list[0]);
        }
        else if (e.key === 'Escape')
            results.hidden = true;
    });
    document.addEventListener('click', (e) => {
        if (!find.contains(e.target))
            results.hidden = true;
    });
    locate.addEventListener('click', () => {
        if (!('geolocation' in navigator)) {
            status.textContent = lbl('locationNo');
            return;
        }
        status.textContent = t('tonight.findingLocation');
        locate.disabled = true;
        navigator.geolocation.getCurrentPosition((pos) => {
            status.textContent = '';
            const lat = Math.round(pos.coords.latitude * 100) / 100;
            const lon = Math.round(pos.coords.longitude * 100) / 100;
            let tz = 'UTC';
            try {
                tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            }
            catch { }
            const coords = `${Math.abs(lat)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon)}°${lon >= 0 ? 'E' : 'W'}`;
            nearestTown(lat, lon).then((town) => {
                const here = town
                    ? { id: 'here', name: town.name, lat, lon, timeZone: town.tz || tz, region: `${town.prov} · ${lbl('here')}` }
                    : { id: 'here', name: lbl('here'), lat, lon, timeZone: tz, region: coords };
                tonightCache.delete('here');
                if (town)
                    here.id = townPlace(town).id;
                addCard(here, true);
                pick(here);
                locate.disabled = false;
            });
        }, () => {
            status.textContent = t('tonight.locationError');
            locate.disabled = false;
        }, { maximumAge: 10 * 60000, timeout: 15000 });
    });
}
let townList;
function towns() {
    townList ?? (townList = Promise.all([
        fetch(new URL('../../data/eccc-communities.json', import.meta.url)).then((r) => r.json()),
        fetch(new URL('../../data/canada-towns.json', import.meta.url)).then((r) => r.json()),
    ]).then(([a, b]) => [
        ...a.communities,
        ...b.rows.split('\n').map((r) => {
            const [, name, prov, la, lo, z] = r.split('|');
            return { name: name, prov: prov, lat: Number(la), lon: Number(lo), tz: b.tz[Number(z)] };
        }),
    ]));
    return townList;
}
async function nearestTown(lat, lon) {
    try {
        let best;
        for (const t of await towns()) {
            if (Math.abs(t.lat - lat) > 1)
                continue;
            const km = distanceKm({ lat, lon }, t);
            if (!best || km < best.km)
                best = { t, km };
        }
        return best && best.km <= 60 ? best.t : undefined;
    }
    catch {
        return undefined;
    }
}
let basemapP;
const RIBBONS = [
    [5, 'rgba(70, 220, 140, 0.16)'],
    [10, 'rgba(80, 230, 140, 0.28)'],
    [20, 'rgba(120, 240, 140, 0.42)'],
    [35, 'rgba(210, 240, 110, 0.55)'],
    [50, 'rgba(255, 120, 170, 0.62)'],
];
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs))
        e.setAttribute(k, String(v));
    return e;
}
function auroraMap(p) {
    const box = h('section', 'fc-panel fc-map');
    box.append(h('h3', '', lbl('mapH')), h('p', 'fc-loading', lbl('loading')));
    basemapP ?? (basemapP = fetch(new URL('../../data/basemap.json', import.meta.url)).then((r) => r.json()));
    Promise.all([basemapP, sharedFetch(OVATION_URL).then((r) => r.text())]).then(([bm, body]) => {
        const grid = parseOvation(JSON.parse(body));
        const { west, east, south, north } = bm.view;
        const X = (lon) => ((lon - west) / (east - west)) * bm.width;
        const Y = (lat) => ((north - lat) / (north - south)) * bm.height;
        const svg = sv('svg', { viewBox: `0 0 ${bm.width} ${bm.height}`, class: 'fc-map-svg', role: 'img', 'aria-label': lbl('mapH') });
        svg.append(sv('rect', { x: 0, y: 0, width: bm.width, height: bm.height, class: 'map-sea' }), sv('path', { d: bm.land, class: 'map-land' }));
        const hour = new Date();
        hour.setUTCMinutes(0, 0, 0);
        const cloud = sv('image', {
            href: `https://geo.weather.gc.ca/geomet?service=WMS&version=1.3.0&request=GetMap&layers=RDPS_10km_TotalCloudCover&styles=&crs=EPSG:4326&bbox=${south},${west},${north},${east}&width=${bm.width}&height=${bm.height}&format=image/png&transparent=true&time=${hour.toISOString().replace('.000Z', 'Z')}`,
            x: 0, y: 0, width: bm.width, height: bm.height, preserveAspectRatio: 'none', class: 'map-cloud',
        });
        const noCloud = h('p', 'fc-note', lbl('mapNoCloud'));
        noCloud.hidden = true;
        cloud.addEventListener('error', () => { cloud.remove(); noCloud.hidden = false; });
        svg.append(cloud);
        if (!('error' in grid)) {
            for (const [th, fill] of RIBBONS) {
                for (const rb of ovationRibbons(grid, [th])) {
                    if (rb.ring.every(([lo]) => lo < west - 20 || lo > east + 20) || rb.ring.every(([, la]) => la < 0))
                        continue;
                    svg.append(sv('path', { d: 'M' + rb.ring.map(([lo, la]) => `${X(lo).toFixed(1)} ${Y(la).toFixed(1)}`).join('L') + 'Z', fill, class: 'map-aurora' }));
                }
            }
        }
        svg.append(sv('path', { d: bm.land, class: 'map-coast' }), sv('path', { d: bm.borders, class: 'map-border' }));
        for (const q of [...PLACES, ...(PLACES.some((x) => x.id === p.id) ? [] : [p])]) {
            const on = q.id === p.id;
            const g = sv('g', { class: on ? 'map-pin is-on' : 'map-pin' });
            g.append(sv('circle', { cx: X(q.lon), cy: Y(q.lat), r: on ? 7 : 4.5 }));
            const tx = sv('text', { x: X(q.lon) + 10, y: Y(q.lat) + 5 });
            tx.textContent = q.name;
            g.append(tx);
            svg.append(g);
        }
        const toggle = h('label', 'fc-map-toggle');
        const cb = h('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.addEventListener('change', () => cloud.classList.toggle('is-off', !cb.checked));
        toggle.append(cb, document.createTextNode(' ' + lbl('mapCloud')));
        const legend = h('div', 'fc-map-legend');
        legend.append(h('span', 'fc-map-legend-t', lbl('mapLegend')));
        for (const [th, fill] of RIBBONS.slice(1)) {
            const k = h('span', 'fc-map-key');
            const sw = h('i');
            sw.style.background = fill;
            k.append(sw, document.createTextNode(`${th}%${th === 50 ? '+' : ''}`));
            legend.append(k);
        }
        const time = 'error' in grid ? '' : fmtTime(grid.observationTime ?? new Date().toISOString(), p.timeZone);
        box.replaceChildren(h('h3', '', lbl('mapH')), svg, toggle, legend, noCloud, h('p', 'fc-note', lbl('mapSource', { time })));
    }, () => box.replaceChildren(h('h3', '', lbl('mapH')), h('p', 'fc-error', lbl('failed'))));
    return box;
}
const SAVED_KEY = 'auroracanada.saved.v1';
function loadSaved() {
    try {
        const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
        return Array.isArray(v) ? v.filter((x) => x && typeof x.lat === 'number' && typeof x.lon === 'number' && x.id) : [];
    }
    catch {
        return [];
    }
}
function storeSaved(list) {
    try {
        localStorage.setItem(SAVED_KEY, JSON.stringify(list.map(({ id, name, lat, lon, timeZone, region }) => ({ id, name, lat, lon, timeZone, region }))));
    }
    catch { }
}
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
async function searchTowns(q, limit = 8) {
    const n = fold(q.trim());
    if (n.length < 2)
        return [];
    const scored = [];
    const seen = new Set();
    for (const t of await towns()) {
        const k = fold(t.name);
        const sc = k.startsWith(n) ? 0 : k.split(/[\s\-.']+/).some((w) => w.startsWith(n)) ? 1 : k.includes(n) ? 2 : -1;
        const key = `${k}|${t.prov}`;
        if (sc >= 0 && !seen.has(key)) {
            seen.add(key);
            scored.push({ t, s: sc });
        }
    }
    return scored.sort((a, b) => a.s - b.s || a.t.name.localeCompare(b.t.name)).slice(0, limit).map((x) => x.t);
}
const townPlace = (t) => ({ id: `t-${fold(t.name).replace(/[^a-z0-9]+/g, '-')}-${t.prov.toLowerCase()}`, name: t.name, lat: t.lat, lon: t.lon, timeZone: t.tz, region: t.prov });
function snapshot(root) {
    const list = h('ul', 'fc-snap');
    for (const p of PLACES) {
        const li = h('li', 'is-loading');
        const a = h('a');
        a.href = `${W.FC_FORECAST_URL ?? 'forecast.html'}?place=${encodeURIComponent(p.id)}#hours`;
        const words = h('span', 'fc-snap-words');
        const name = h('strong', '', p.name);
        const line = h('span', 'fc-snap-line', lbl('loading'));
        words.append(name, line);
        const badge = scoreBadge(undefined, 'sm');
        a.append(badge, words);
        li.append(a);
        list.append(li);
        tonight(p).then((r) => {
            li.classList.remove('is-loading');
            const x = answer(r);
            badge.replaceWith(scoreBadge(x.big, 'sm'));
            line.textContent = [x.eyebrow, x.headline].filter(Boolean).join(' · ');
        }, () => {
            li.classList.remove('is-loading');
            line.textContent = lbl('failed');
        });
    }
    root.replaceChildren(list);
}
document.querySelectorAll('[data-fc="board"]').forEach(board);
document.querySelectorAll('[data-fc="snapshot"]').forEach(snapshot);
document.querySelectorAll('[data-fc="place"]').forEach((root) => {
    let p;
    try {
        p = JSON.parse(root.dataset.place ?? '');
    }
    catch {
        return;
    }
    const det = h('div', 'fc-detail');
    const cards = h('div', 'fc-cards fc-cards-one');
    cards.append(card(p, () => undefined));
    root.replaceChildren(cards, det);
    const { page: _page, ...withoutPage } = p;
    detail(det, withoutPage);
});

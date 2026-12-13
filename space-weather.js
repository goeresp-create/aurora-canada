/*
 * Live space weather for aurora, read straight from NOAA's Space Weather Prediction Center in the
 * visitor's browser (all feeds below send Access-Control-Allow-Origin: *). Hand-written, not generated.
 * Nothing here is invented: a value NOAA doesn't return is shown as "not available", and old data is flagged.
 *
 * Containers:  <div data-sw="full">  live page (charts, alerts, NOAA forecasters' discussion)
 *              <div data-sw="mini">  compact panel (home, destination pages, embeddable widget)
 * Labels come from window.SW_T (one table per language, written by scripts/build-website.ts).
 * Idea from a pro aurora photographer's feedback (Dec 2026): Bz, solar wind speed and density,
 * hemispheric power, CMEs and coronal holes, not just Kp and clouds.
 */
(function () {
  'use strict';
  var T = window.SW_T;
  if (!T) return;
  var BASE = 'https://services.swpc.noaa.gov/';
  var LANG = document.documentElement.lang || 'en';
  var chartHours = 3;
  try { var sh = Number(localStorage.getItem('auroracanada.swHours')); if (sh === 6 || sh === 24) chartHours = sh; } catch (e) { /* private mode */ }
  var L1_KM = 1500000; // distance from Earth to the L1 point, where the solar wind is measured

  function get(path, kind) {
    return fetch(BASE + path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' ' + r.status);
      return kind === 'text' ? r.text() : r.json();
    });
  }
  function settle(p) {
    return p.then(
      function (v) { return v; },
      function () { return null; }
    );
  }
  function fill(s, v) {
    return String(s).replace(/\{(\w+)\}/g, function (_, k) { return v[k] != null ? v[k] : ''; });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function utc(s) {
    // NOAA times are UTC; some have "Z", some don't, some use a space or an underscore.
    if (!s) return null;
    var d = new Date(String(s).replace(' ', 'T').replace('_', 'T').replace(/Z?$/, 'Z'));
    return isNaN(d.getTime()) ? null : d;
  }
  function num(x) {
    return typeof x === 'number' && isFinite(x) ? x : null;
  }
  function fmt(x, digits) {
    if (x == null) return '–';
    try {
      return x.toLocaleString(LANG, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    } catch (e) {
      return x.toFixed(digits);
    }
  }
  function hourLabel(d) {
    try {
      return d.toLocaleTimeString(LANG, { hour: 'numeric' });
    } catch (e) {
      return d.toISOString().slice(11, 13) + ':00 UTC';
    }
  }
  function clock(d) {
    try {
      return d.toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return d.toISOString().slice(11, 16) + ' UTC';
    }
  }
  var STALE_MS = 30 * 60 * 1000;

  // ---------- Feeds ----------
  /** Real-time solar wind, one row a minute, newest first. Several spacecraft report; only the active one counts. */
  function rtsw(file) {
    return settle(get('json/rtsw/' + file)).then(function (rows) {
      if (!Array.isArray(rows)) return null;
      return rows.filter(function (r) { return r && r.active; });
    });
  }
  /** Northern hemispheric power (gigawatts), NOAA's OVATION model, every 5 minutes, oldest first. */
  function hemiPower() {
    return settle(get('text/aurora-nowcast-hemi-power.txt', 'text')).then(function (t) {
      if (!t) return null;
      var out = [];
      t.split('\n').forEach(function (line) {
        var m = /^(\d{4}-\d\d-\d\d_\d\d:\d\d)\s+\S+\s+(\d+)\s+(\d+)/.exec(line);
        if (m) out.push({ t: utc(m[1]), gw: Number(m[2]) });
      });
      return out.length ? out : null;
    });
  }
  /** NOAA's estimated planetary Kp, every minute, oldest first. */
  function kpNow() {
    return settle(get('json/planetary_k_index_1m.json')).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) return null;
      var r = rows[rows.length - 1];
      return { t: utc(r.time_tag), kp: num(r.estimated_kp) };
    });
  }
  function magSummary() {
    return settle(get('products/summary/solar-wind-mag-field.json')).then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      return r ? { t: utc(r.time_tag || r.TimeStamp), bz: num(Number(r.bz_gsm != null ? r.bz_gsm : r.Bz)), bt: num(Number(r.bt != null ? r.bt : r.Bt)) } : null;
    });
  }
  function speedSummary() {
    return settle(get('products/summary/solar-wind-speed.json')).then(function (rows) {
      var r = Array.isArray(rows) ? rows[0] : rows;
      return r ? { t: utc(r.time_tag || r.TimeStamp), v: num(Number(r.proton_speed != null ? r.proton_speed : r.WindSpeed)) } : null;
    });
  }
  /** Alerts, warnings and watches NOAA issued in the last 24 hours (headline line only). */
  function alerts() {
    return settle(get('products/alerts.json')).then(function (rows) {
      if (!Array.isArray(rows)) return null;
      var since = Date.now() - 24 * 3600 * 1000;
      var seen = {};
      var out = [];
      rows.forEach(function (r) {
        var t = utc(r.issue_datetime);
        if (!t || t.getTime() < since) return;
        var msg = String(r.message || '').replace(/\r/g, '');
        var head = msg.split('\n').filter(function (l) {
          return /^(ALERT|WARNING|WATCH|EXTENDED WARNING|SUMMARY|CANCEL WATCH|CANCEL WARNING):/.test(l);
        })[0];
        if (!head) return;
        head = head.trim();
        if (seen[head]) return;
        seen[head] = 1;
        out.push({ t: t, head: head, cme: /\bCME\b|coronal mass ejection/i.test(msg) });
      });
      return out.slice(0, 8);
    });
  }
  /** NOAA forecasters' discussion: the paragraphs that cover CMEs, coronal holes and the geomagnetic outlook. */
  function discussion() {
    return settle(get('text/discussion.txt', 'text')).then(function (t) {
      if (!t) return null;
      var lines = t.replace(/\r/g, '').split('\n');
      var issued = (/^:Issued:\s*(.+)$/m.exec(t) || [])[1] || '';
      function block(section, part) {
        var i = lines.indexOf(section);
        if (i < 0) return '';
        for (var j = i + 1; j < lines.length && lines[j].indexOf(part) !== 0; j++) {
          if (/^(Solar Activity|Energetic Particle|Solar Wind|Geospace)$/.test(lines[j])) return '';
        }
        var out = [];
        for (var k = j + 1; k < lines.length; k++) {
          var l = lines[k];
          if (/^\.(Forecast|24 hr Summary)/.test(l) || /^(Solar Activity|Energetic Particle|Solar Wind|Geospace)$/.test(l)) break;
          out.push(l);
        }
        return out.join('\n').trim().replace(/\n{2,}/g, '\u2029').replace(/\n/g, ' ').split('\u2029').join('\n\n');
      }
      return {
        issued: issued,
        sun: block('Solar Activity', '.24 hr Summary'),
        wind: block('Solar Wind', '.Forecast'),
        geo: block('Geospace', '.Forecast'),
        cme: /\bCMEs?\b/.test(t),
        chhss: /CH HSS|coronal hole/i.test(t),
      };
    });
  }

  // ---------- Reading the numbers ----------
  function mean(xs) {
    var s = 0, n = 0;
    xs.forEach(function (x) { if (x != null) { s += x; n++; } });
    return n ? s / n : null;
  }
  /** 0 quiet, 1 picking up, 2 active, 3 storm. A rough guide to the space side only; clouds and darkness are separate. */
  function level(bz, gw, kp) {
    if ((gw != null && gw >= 100) || (bz != null && bz <= -15) || (kp != null && kp >= 7)) return 3;
    if ((gw != null && gw >= 50) || (bz != null && bz <= -8) || (kp != null && kp >= 5)) return 2;
    if ((gw != null && gw >= 35) || (bz != null && bz <= -4) || (kp != null && kp >= 4)) return 1;
    if (bz == null && gw == null && kp == null) return null;
    return 0;
  }
  function southMinutes(mag) {
    // Rows are newest first; count the unbroken run of southward (negative) Bz.
    var n = 0;
    for (var i = 0; i < mag.length; i++) {
      var b = num(mag[i].bz_gsm);
      if (b == null) continue;
      if (b < 0) n++;
      else break;
    }
    return n;
  }

  // ---------- Drawing ----------
  function tile(label, value, unit, hint, cls) {
    var d = el('div', 'sw-tile' + (cls ? ' ' + cls : ''));
    d.appendChild(el('span', 'sw-label', label));
    var v = el('span', 'sw-value', value);
    if (unit && value !== '–') v.appendChild(el('small', null, ' ' + unit));
    d.appendChild(v);
    if (hint) d.appendChild(el('span', 'sw-hint', hint));
    return d;
  }
  var clipSeq = 0;
  /** Small line chart. `zero` draws the zero line (Bz), below which the field points south. */
  function spark(points, opts) {
    var w = 300, h = 90, pad = 0;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('class', 'sw-spark');
    svg.setAttribute('aria-hidden', 'true');
    var vals = points.map(function (p) { return p.v; }).filter(function (v) { return v != null; });
    if (vals.length < 2) return svg;
    var t0 = points[0].t.getTime(), t1 = points[points.length - 1].t.getTime();
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (opts.zero) { var m = Math.max(10, Math.abs(lo), Math.abs(hi)); lo = -m; hi = m; }
    else { lo = Math.min(lo, opts.min != null ? opts.min : lo); hi = Math.max(hi, opts.max != null ? opts.max : hi); }
    if (hi === lo) hi = lo + 1;
    var yt = niceTicks(lo, hi);
    lo = Math.min(lo, yt[0]); hi = Math.max(hi, yt[yt.length - 1]);
    opts._lo = lo; opts._hi = hi; opts._yt = yt;
    var X = function (t) { return pad + ((t - t0) / Math.max(1, t1 - t0)) * (w - 2 * pad); };
    var Y = function (v) { return pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad); };
    if (opts.zero) {
      // Shade only where Bz is actually south, and more strongly below -5 nT, the level aurora chasers watch for
      // (founder, 12 Dec 2026: the whole lower half was shaded even on a quiet, northward night).
      var area = '';
      points.forEach(function (p) {
        if (p.v == null) return;
        area += (area ? 'L' : 'M') + X(p.t.getTime()).toFixed(1) + ' ' + Y(p.v).toFixed(1);
      });
      var firstX = X(points[0].t.getTime()).toFixed(1), lastX = X(t1).toFixed(1);
      area = 'M' + firstX + ' ' + Y(0).toFixed(1) + area.replace(/^M/, 'L') + 'L' + lastX + ' ' + Y(0).toFixed(1) + 'Z';
      [[0, 'sw-south'], [-5, 'sw-south-strong']].forEach(function (b) {
        var id = 'swclip' + (++clipSeq);
        var cp = document.createElementNS(ns, 'clipPath');
        cp.setAttribute('id', id);
        var cr = document.createElementNS(ns, 'rect');
        cr.setAttribute('x', 0); cr.setAttribute('y', Y(b[0])); cr.setAttribute('width', w); cr.setAttribute('height', Math.max(0, h - Y(b[0])));
        cp.appendChild(cr);
        svg.appendChild(cp);
        var a = document.createElementNS(ns, 'path');
        a.setAttribute('d', area);
        a.setAttribute('class', b[1]);
        a.setAttribute('clip-path', 'url(#' + id + ')');
        svg.appendChild(a);
      });
      var sl = document.createElementNS(ns, 'line');
      sl.setAttribute('x1', 0); sl.setAttribute('x2', w); sl.setAttribute('y1', Y(-5)); sl.setAttribute('y2', Y(-5));
      sl.setAttribute('class', 'sw-strongline');
      svg.appendChild(sl);
      var zl = document.createElementNS(ns, 'line');
      zl.setAttribute('x1', 0); zl.setAttribute('x2', w); zl.setAttribute('y1', Y(0)); zl.setAttribute('y2', Y(0));
      zl.setAttribute('class', 'sw-zero');
      svg.appendChild(zl);
    }
    var d = '';
    points.forEach(function (p) {
      if (p.v == null) return;
      d += (d ? 'L' : 'M') + X(p.t.getTime()).toFixed(1) + ' ' + Y(p.v).toFixed(1);
    });
    yt.forEach(function (v) {
      var gl = document.createElementNS(ns, 'line');
      gl.setAttribute('x1', 0); gl.setAttribute('x2', w); gl.setAttribute('y1', Y(v)); gl.setAttribute('y2', Y(v));
      gl.setAttribute('class', 'sw-grid');
      svg.appendChild(gl);
    });
    ticks(t0, t1).forEach(function (t) {
      var g = document.createElementNS(ns, 'line');
      g.setAttribute('x1', X(t)); g.setAttribute('x2', X(t)); g.setAttribute('y1', 0); g.setAttribute('y2', h);
      g.setAttribute('class', 'sw-grid');
      svg.appendChild(g);
    });
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'sw-line');
    svg.appendChild(path);
    return svg;
  }
  /**
   * Time scale under each chart (founder, 12 Dec 2026: "some time scale on the bottom is important"): whole hours in
   * the visitor's own time zone, every hour for the 3-hour charts and every 3 or 6 hours for longer ones.
   */
  function ticks(t0, t1) {
    var M = 60000, span = t1 - t0;
    // Smallest step that gives at most 5 labels: 15 min, 30 min, 1 h, 2 h, 3 h, 6 h.
    var steps = [15, 30, 60, 120, 180, 360], step = 360;
    for (var i = 0; i < steps.length; i++) if (span / (steps[i] * M) <= 5) { step = steps[i]; break; }
    var d = new Date(t0);
    d.setSeconds(0, 0);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15);
    var out = [];
    for (var t = d.getTime(); t <= t1; t += 15 * M) {
      var x = new Date(t), mins = x.getHours() * 60 + x.getMinutes();
      if (mins % step === 0) out.push(t);
    }
    return out;
  }
  /** 3–5 round values covering lo..hi, for the vertical scale. */
  function niceTicks(lo, hi) {
    var span = hi - lo, raw = span / 3, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).filter(function (s) { return span / s <= 4; })[0] || 10 * mag;
    var out = [];
    for (var v = Math.floor(lo / step) * step; v <= hi + step * 0.001; v += step) out.push(Math.round(v * 1000) / 1000);
    if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
    return out;
  }
  function axis(points) {
    var row = el('div', 'sw-axis');
    var pts = points.filter(function (p) { return p.v != null; });
    if (pts.length < 2) return row;
    var t0 = points[0].t.getTime(), t1 = points[points.length - 1].t.getTime(), pad = 0;
    ticks(t0, t1).forEach(function (t) {
      var x = pad + ((t - t0) / Math.max(1, t1 - t0)) * (1 - 2 * pad);
      var dt = new Date(t);
      var s = el('span', null, dt.getMinutes() ? dt.toLocaleTimeString(LANG, { hour: 'numeric', minute: '2-digit' }) : hourLabel(dt));
      s.style.left = (x * 100).toFixed(2) + '%';
      if (x > 0.9) s.className = 'end';
      else if (x < 0.1) s.className = 'start';
      row.appendChild(s);
    });
    return row;
  }
  function chart(title, note, points, opts) {
    var f = el('figure', 'sw-chart');
    var c = el('figcaption');
    c.appendChild(el('strong', null, title));
    if (note) c.appendChild(el('span', null, ' · ' + note));
    var vs = points.map(function (p) { return p.v; }).filter(function (v) { return v != null; });
    if (vs.length) {
      var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs), d = opts.digits || 0;
      c.appendChild(el('span', 'sw-range', fmt(lo, d) + ' ' + (T.to || '–') + ' ' + fmt(hi, d) + (opts.unit ? ' ' + opts.unit : '')));
    }
    f.appendChild(c);
    var plot = el('div', 'sw-plot');
    var svg = spark(points, opts);
    var ya = el('div', 'sw-yaxis');
    (opts._yt || []).forEach(function (v) {
      var s = el('span', null, fmt(v, Math.abs(v) < 10 && v % 1 ? 1 : 0));
      s.style.top = ((1 - (v - opts._lo) / (opts._hi - opts._lo)) * 100).toFixed(1) + '%';
      ya.appendChild(s);
    });
    if (opts.unit) ya.appendChild(el('span', 'sw-yunit', opts.unit));
    plot.appendChild(ya);
    plot.appendChild(svg);
    f.appendChild(plot);
    var ax = axis(points);
    f.appendChild(ax);
    return f;
  }
  function banner(lv, extra) {
    var b = el('div', 'sw-level sw-level-' + (lv == null ? 'na' : lv));
    b.appendChild(el('span', 'sw-level-k', T.levelK));
    b.appendChild(el('strong', null, lv == null ? T.unavailable : T.levels[lv]));
    if (lv != null) b.appendChild(el('p', null, T.levelP[lv]));
    if (extra) b.appendChild(el('p', 'sw-sub', extra));
    return b;
  }
  function stamp(box, t, stale) {
    var p = el('p', 'sw-stamp', t ? fill(T.updated, { t: clock(t) }) + (stale ? ' · ' + T.delayed : '') : T.unavailable);
    box.appendChild(p);
  }

  // ---------- Compact panel ----------
  function renderMini(box) {
    Promise.all([magSummary(), speedSummary(), hemiPower(), kpNow()]).then(function (r) {
      var mag = r[0], sp = r[1], hp = r[2], kp = r[3];
      var gw = hp && hp.length ? hp[hp.length - 1] : null;
      var bz = mag ? mag.bz : null;
      var lv = level(bz, gw && gw.gw, kp && kp.kp);
      var arrive = sp && sp.v ? fill(T.arrive, { m: Math.round(L1_KM / sp.v / 60) }) : '';
      box.textContent = '';
      box.appendChild(banner(lv, arrive));
      var g = el('div', 'sw-grid');
      g.appendChild(tile('Bz', bz == null ? '–' : (bz > 0 ? '+' : '') + fmt(bz, 1), 'nT', bz == null ? '' : bz <= -3 ? T.bzSouth : bz < 0 ? T.bzWeak : T.bzNorth, bz != null && bz <= -3 ? 'south' : ''));
      g.appendChild(tile(T.speed, sp && sp.v != null ? fmt(sp.v, 0) : '–', 'km/s'));
      g.appendChild(tile(T.hpShort || T.hp, gw ? fmt(gw.gw, 0) : '–', 'GW'));
      g.appendChild(tile('Kp', kp && kp.kp != null ? fmt(kp.kp, 1) : '–', ''));
      box.appendChild(g);
      var newest = [mag && mag.t, sp && sp.t].filter(Boolean).sort(function (a, b) { return b - a; })[0] || null;
      stamp(box, newest, newest && Date.now() - newest.getTime() > STALE_MS);
    });
  }

  // ---------- Live page ----------
  function renderFull(box) {
    Promise.all([rtsw('rtsw_mag_1m.json'), rtsw('rtsw_wind_1m.json'), hemiPower(), kpNow(), alerts(), discussion()]).then(function (r) {
      var mag = r[0], wind = r[1], hp = r[2], kp = r[3], al = r[4], disc = r[5];
      var lastMag = mag && mag[0], lastWind = wind && wind[0];
      var bzNow = lastMag ? num(lastMag.bz_gsm) : null;
      var bt = lastMag ? num(lastMag.bt) : null;
      var bz30 = mag ? mean(mag.slice(0, 30).map(function (x) { return num(x.bz_gsm); })) : null;
      var v = lastWind ? num(lastWind.proton_speed) : null;
      var n = lastWind ? num(lastWind.proton_density) : null;
      var gw = hp && hp.length ? hp[hp.length - 1].gw : null;
      var lv = level(bz30, gw, kp && kp.kp);
      var south = mag ? southMinutes(mag) : 0;

      box.textContent = '';
      var sub = [];
      if (v) sub.push(fill(T.arrive, { m: Math.round(L1_KM / v / 60) }));
      if (south >= 10) sub.push(fill(T.southFor, { m: south >= 180 ? '180+' : south }));
      box.appendChild(banner(lv, sub.join(' · ')));

      var verdict = el('p', 'sw-verdict');
      if (bzNow != null) {
        var strongRun = 0;
        for (var i = 0; i < mag.length; i++) { var b5 = num(mag[i].bz_gsm); if (b5 == null) continue; if (b5 <= -5) strongRun++; else break; }
        var vt = strongRun >= 15 ? fill(T.vStrong, { m: strongRun >= 180 ? '180+' : strongRun })
          : south >= 15 ? fill(T.vSouth, { m: south >= 180 ? '180+' : south })
          : bzNow < 0 ? T.vDip : T.vNorth;
        if (v != null && v >= 500) vt += ' ' + T.vFast;
        verdict.textContent = vt;
        verdict.className = 'sw-verdict' + (strongRun >= 15 ? ' is-strong' : south >= 15 ? ' is-south' : '');
        box.appendChild(verdict);
      }

      var flags = el('p', 'sw-flags');
      if (disc && disc.cme) flags.appendChild(el('span', 'sw-flag', T.flagCme));
      if (disc && disc.chhss) flags.appendChild(el('span', 'sw-flag', T.flagCh));
      if (flags.childNodes.length) box.appendChild(flags);

      var g = el('div', 'sw-grid sw-grid-6');
      g.appendChild(tile('Bz', bzNow == null ? '–' : (bzNow > 0 ? '+' : '') + fmt(bzNow, 1), 'nT', bzNow == null ? '' : bzNow <= -3 ? T.bzSouth : bzNow < 0 ? T.bzWeak : T.bzNorth, bzNow != null && bzNow <= -3 ? 'south' : ''));
      g.appendChild(tile('Bt', bt == null ? '–' : fmt(bt, 1), 'nT', T.btHint));
      g.appendChild(tile(T.speed, v == null ? '–' : fmt(v, 0), 'km/s', v == null ? '' : v >= 500 ? T.fast : v < 400 ? T.slow : T.normal));
      g.appendChild(tile(T.density, n == null ? '–' : fmt(n, 1), 'p/cm³', n == null ? '' : n >= 10 ? T.dense : ''));
      g.appendChild(tile(T.hp, gw == null ? '–' : fmt(gw, 0), 'GW', T.hpHint));
      g.appendChild(tile('Kp', kp && kp.kp != null ? fmt(kp.kp, 1) : '–', '', T.kpHint));
      box.appendChild(g);

      // 3 h / 6 h / 24 h (founder, 12 Dec 2026): a 3-hour window can hide the build-up to an event.
      var rangeBar = el('div', 'sw-range-bar');
      rangeBar.appendChild(el('span', null, T.range));
      var charts = el('div', 'sw-charts');
      var drawCharts = function () {
        var since = Date.now() - chartHours * 3600 * 1000;
        var recent = function (rows) {
          return (rows || []).filter(function (x) { var t = utc(x.time_tag); return t && t.getTime() >= since; }).reverse();
        };
        var magN = recent(mag), windN = recent(wind), note = fill(T.chartLast, { h: chartHours });
        charts.textContent = '';
        if (magN.length > 1) charts.appendChild(chart('Bz', note + ', ' + T.bzKey, magN.map(function (x) { return { t: utc(x.time_tag), v: num(x.bz_gsm) }; }), { zero: true, unit: 'nT', digits: 1 }));
        if (windN.length > 1) charts.appendChild(chart(T.speed, note, windN.map(function (x) { return { t: utc(x.time_tag), v: num(x.proton_speed) }; }), { min: 300, max: 600, unit: 'km/s' }));
        if (windN.length > 1) charts.appendChild(chart(T.density, note, windN.map(function (x) { return { t: utc(x.time_tag), v: num(x.proton_density) }; }), { min: 0, max: 10, unit: 'p/cm³', digits: 1 }));
        if (hp && hp.length > 1) charts.appendChild(chart(T.hp, T.chartToday, hp.map(function (x) { return { t: x.t, v: x.gw }; }), { min: 0, max: 50, unit: 'GW' }));
        rangeBar.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.h) === chartHours)); });
      };
      [3, 6, 24].forEach(function (hh) {
        var b = el('button', 'sw-range-btn', hh + ' h');
        b.type = 'button';
        b.dataset.h = hh;
        b.addEventListener('click', function () {
          chartHours = hh;
          try { localStorage.setItem('auroracanada.swHours', String(hh)); } catch (e) { /* private mode */ }
          drawCharts();
        });
        rangeBar.appendChild(b);
      });
      if (mag && mag.length > 1) box.appendChild(rangeBar);
      drawCharts();
      if (charts.childNodes.length) box.appendChild(charts);

      var newest = lastMag ? utc(lastMag.time_tag) : null;
      stamp(box, newest, newest && Date.now() - newest.getTime() > STALE_MS);
      var cams = el('p', 'sw-cams');
      var ca = el('a', null, T.cams + ' ↗');
      ca.href = 'https://aurorax.space/realtimeViewer';
      ca.target = '_blank';
      ca.rel = 'noopener';
      cams.appendChild(ca);
      box.appendChild(cams);

      var a = el('section', 'sw-block');
      a.appendChild(el('h3', null, T.alertsH));
      if (al == null) a.appendChild(el('p', null, T.unavailable));
      else if (!al.length) a.appendChild(el('p', null, T.noAlerts));
      else {
        var ul = el('ul', 'sw-alerts');
        al.forEach(function (x) {
          var li = el('li');
          li.appendChild(el('time', null, clock(x.t)));
          li.appendChild(document.createTextNode(' ' + x.head));
          ul.appendChild(li);
        });
        a.appendChild(ul);
      }
      a.appendChild(el('p', 'sw-note', T.englishNote));
      box.appendChild(a);

      var dd = el('section', 'sw-block');
      dd.appendChild(el('h3', null, T.discH));
      if (!disc) dd.appendChild(el('p', null, T.unavailable));
      else {
        [[T.discSun, disc.sun], [T.discWind, disc.wind], [T.discGeo, disc.geo]].forEach(function (x) {
          if (!x[1]) return;
          dd.appendChild(el('h4', null, x[0]));
          x[1].split('\n\n').forEach(function (para) { dd.appendChild(el('p', 'sw-noaa', para)); });
        });
        if (disc.issued) dd.appendChild(el('p', 'sw-note', fill(T.issued, { t: disc.issued }) + ' · ' + T.englishNote));
      }
      box.appendChild(dd);
    });
  }

  function run() {
    document.querySelectorAll('[data-sw="mini"]').forEach(renderMini);
    document.querySelectorAll('[data-sw="full"]').forEach(renderFull);
  }
  run();
  // Keep it live: NOAA updates every minute or so.
  setInterval(function () {
    if (document.visibilityState === 'visible') run();
  }, 120000);
})();

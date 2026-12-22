(() => {
  'use strict';

  const STORAGE_KEYS = {
    CONFIG: 'jeep_wrangler_cfg_v1',
    PROFILE: 'jeep_wrangler_profile_v1',
    THEME: 'jeep_wrangler_theme_v3',
    AUDIO: 'jeep_wrangler_audio_v2',
    DEMO_DATA: 'jeep_wrangler_demo_records_v5',
    LAST_CACHE: 'jeep_wrangler_last_records_v1',
    GEOCACHE: 'jeep_wrangler_geocache_v1',
  };

  // Firebase Push ID base64-like alphabet for decoding embedded creation timestamp when ts is omitted
  const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

  /**
   * Robust coordinate parser engineered for Italian iOS Shortcuts ("44,494887")
   * and Android MacroDroid ("44.494887" or numeric).
   */
  function parseCoordinate(raw, kind = 'lat') {
    if (raw === null || raw === undefined || raw === '') return null;
    let cleaned = String(raw)
      .trim()
      .replace(/°/g, '')
      .replace(/\s+/g, '');

    if (cleaned.includes(',') && !cleaned.includes('.')) {
      cleaned = cleaned.replace(',', '.');
    } else if (cleaned.includes(',') && cleaned.includes('.')) {
      const lastComma = cleaned.lastIndexOf(',');
      const lastDot = cleaned.lastIndexOf('.');
      if (lastComma > lastDot) {
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    }

    const value = Number.parseFloat(cleaned);
    if (!Number.isFinite(value)) return null;

    if (kind === 'lat' && (value < -90 || value > 90)) return null;
    if (kind === 'lng' && (value < -180 || value > 180)) return null;
    return Math.round(value * 1e6) / 1e6;
  }

  /**
   * Parses optional GNSS horizontal accuracy (meters), supporting Italian comma decimals ("5,8" or "5,8 m").
   */
  function parseAccuracy(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    let cleaned = String(raw)
      .trim()
      .replace(/±/g, '')
      .replace(/m(etri)?/gi, '')
      .replace(/\s+/g, '');
    if (!cleaned) return null;
    if (cleaned.includes(',') && !cleaned.includes('.')) {
      cleaned = cleaned.replace(',', '.');
    } else if (cleaned.includes(',') && cleaned.includes('.')) {
      const lastComma = cleaned.lastIndexOf(',');
      const lastDot = cleaned.lastIndexOf('.');
      cleaned = lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    }
    const val = Number.parseFloat(cleaned);
    if (!Number.isFinite(val) || val <= 0) return null;
    return Math.round(Math.min(500, Math.max(2, val)) * 10) / 10;
  }

  function decodePushIdTimestamp(id) {
    if (typeof id !== 'string' || id.length < 8 || !id.startsWith('-')) return 0;
    let time = 0;
    for (let i = 0; i < 8; i++) {
      const idx = PUSH_CHARS.indexOf(id.charAt(i));
      if (idx < 0) return 0;
      time = time * 64 + idx;
    }
    return time > 1500000000000 && time < 4102444800000 ? time : 0;
  }

  function parseTimestamp(rawTs, fallbackId = '') {
    if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
      return rawTs < 1e11 ? Math.round(rawTs * 1000) : Math.round(rawTs);
    }
    if (typeof rawTs === 'string' && rawTs.trim()) {
      const trimmed = rawTs.trim();
      if (/^\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number.parseFloat(trimmed);
        return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      }
      const parsedDate = Date.parse(trimmed);
      if (Number.isFinite(parsedDate)) return parsedDate;
    }
    const fromPush = decodePushIdTimestamp(fallbackId);
    return fromPush || Date.now();
  }

  function normalizeDriverName(rawBy) {
    if (!rawBy) return 'Bluetooth';
    const s = String(rawBy).trim();
    if (!s) return 'Bluetooth';
    if (/^alice/i.test(s)) return 'Alice';
    if (/^fede/i.test(s)) return 'Federico';
    return s.slice(0, 32);
  }

  /**
   * Normalizes any raw record coming from Firebase REST POST (manual app, iOS Shortcut, Android MacroDroid).
   */
  function normalizeParkingRecord(id, raw) {
    if (!raw || typeof raw !== 'object') return null;

    const rawLat = raw.lat ?? raw.latitude ?? raw.latitudine;
    const rawLng = raw.lng ?? raw.lon ?? raw.longitude ?? raw.longitudine;

    const lat = parseCoordinate(rawLat, 'lat');
    const lng = parseCoordinate(rawLng, 'lng');
    if (lat === null || lng === null) return null;

    if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return null;

    const by = normalizeDriverName(raw.by ?? raw.user ?? raw.utente ?? raw.chi);
    const rawSource = String(raw.source ?? raw.origine ?? '').toLowerCase();
    const source = rawSource.includes('bt') || rawSource.includes('blue') || rawSource.includes('auto')
      ? 'bluetooth'
      : 'manual';

    const ts = parseTimestamp(raw.ts ?? raw.timestamp ?? raw.createdAt ?? raw.clientTs ?? raw.ora, id);
    const remindAt = raw.remindAt ? parseTimestamp(raw.remindAt) : null;
    const refined = Boolean(raw.refined || raw.modo === 'affinato');
    const modo = refined
      ? 'affinato'
      : typeof raw.modo === 'string' && raw.modo.trim()
        ? raw.modo.trim().slice(0, 24)
        : source;
    const parsedAcc = parseAccuracy(raw.accuracy ?? raw.acc ?? raw.precisione ?? raw.hAcc);
    const accuracy = parsedAcc ?? (refined ? 3 : 12);
    const origLat = parseCoordinate(raw.rawLat, 'lat') ?? lat;
    const origLng = parseCoordinate(raw.rawLng, 'lng') ?? lng;
    const rawSnapped = typeof raw.snappedMeters === 'number' && Number.isFinite(raw.snappedMeters)
      ? Math.max(0, Math.round(raw.snappedMeters * 10) / 10)
      : (parseAccuracy(raw.snappedMeters) || 0);
    const snapChecked = Boolean(raw.snapChecked || refined || rawSnapped > 0);
    const heading = typeof raw.heading === 'number' && Number.isFinite(raw.heading)
      ? ((raw.heading % 360) + 360) % 360
      : null;

    return {
      id: String(id),
      lat,
      lng,
      rawLat: origLat,
      rawLng: origLng,
      accuracy,
      snappedMeters: refined ? 0 : rawSnapped,
      snapChecked,
      modo,
      by,
      source,
      ts,
      heading,
      address: typeof raw.address === 'string' ? raw.address.trim().slice(0, 160) : '',
      note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 180) : '',
      remindAt: remindAt && Number.isFinite(remindAt) ? remindAt : null,
      remindReason: typeof raw.remindReason === 'string' ? raw.remindReason.trim().slice(0, 80) : '',
      refined,
    };
  }

  function computePruneIds(sortedNewestFirst, maxThreshold = 25, keepCount = 20) {
    if (!Array.isArray(sortedNewestFirst) || sortedNewestFirst.length <= maxThreshold) {
      return [];
    }
    return sortedNewestFirst.slice(keepCount).map((r) => r.id);
  }

  function normalizeDbUrl(input) {
    if (!input) return '';
    let url = String(input).trim();
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) {
      url = 'https://' + url;
    }
    try {
      const parsed = new URL(url);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return '';
    }
  }

  function sanitizeRoomKey(input) {
    if (!input) return '';
    return String(input)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 64);
  }

  function generateRandomRoomKey() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    let suffix = '';
    for (let i = 0; i < bytes.length; i++) {
      suffix += chars[bytes[i] % chars.length];
    }
    return `jeep-sahara-${suffix}`;
  }

  function encodeMagicConfig(config, targetProfile = 'Alice') {
    const payload = JSON.stringify({
      u: config.dbUrl,
      k: config.roomKey,
      p: targetProfile,
    });
    const bytes = new TextEncoder().encode(payload);
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeMagicConfig(token) {
    try {
      const base64 = String(token).replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const obj = JSON.parse(new TextDecoder().decode(bytes));
      const dbUrl = normalizeDbUrl(obj.u);
      const roomKey = sanitizeRoomKey(obj.k);
      const profile = obj.p === 'Federico' ? 'Federico' : 'Alice';
      if (!dbUrl || roomKey.length < 12) return null;
      return { dbUrl, roomKey, profile };
    } catch {
      return null;
    }
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function offsetLngLatMeters(lat, lng, distanceMeters, bearingDeg) {
    const R = 6371000;
    const brng = (bearingDeg * Math.PI) / 180;
    const phi1 = (lat * Math.PI) / 180;
    const lam1 = (lng * Math.PI) / 180;
    const delta = distanceMeters / R;

    const phi2 = Math.asin(
      Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(brng)
    );
    const lam2 =
      lam1 +
      Math.atan2(
        Math.sin(brng) * Math.sin(delta) * Math.cos(phi1),
        Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2)
      );
    return {
      lat: (phi2 * 180) / Math.PI,
      lng: (lam2 * 180) / Math.PI,
    };
  }

  function medianOf(values) {
    if (!Array.isArray(values) || values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /**
   * Weighted Multi-Sample GNSS Filter:
   * 1. Median centroid + multipath wall-bounce outlier rejection (d > max(22m, 2.5 * medianDev))
   * 2. Static 2D Kalman inverse-variance fusion: w_i = 1 / max(acc_i, 2.5)^2 with recency stabilization
   */
  function fuseGnssSamples(rawSamples) {
    if (!Array.isArray(rawSamples) || rawSamples.length === 0) return null;
    const valid = [];
    for (const s of rawSamples) {
      if (!s || typeof s !== 'object') continue;
      const lat = parseCoordinate(s.lat ?? s.latitude, 'lat');
      const lng = parseCoordinate(s.lng ?? s.longitude, 'lng');
      if (lat === null || lng === null) continue;
      const acc = parseAccuracy(s.accuracy ?? s.acc) ?? 18;
      valid.push({ lat, lng, accuracy: acc, ts: s.ts || Date.now() });
    }
    if (valid.length === 0) return null;

    let inliers = valid;
    if (valid.length >= 3) {
      const medLat = medianOf(valid.map((s) => s.lat));
      const medLng = medianOf(valid.map((s) => s.lng));
      const dists = valid.map((s) => haversineMeters(medLat, medLng, s.lat, s.lng));
      const medianDev = medianOf(dists);
      const medianAcc = medianOf(valid.map((s) => s.accuracy));
      const outlierThreshold = Math.max(22, 2.5 * medianDev);

      const filtered = valid.filter((s, idx) => {
        const isMultipathSpike =
          dists[idx] > outlierThreshold && (s.accuracy >= medianAcc || dists[idx] > 35);
        return !isMultipathSpike;
      });
      if (filtered.length > 0) {
        inliers = filtered;
      }
    }

    const n = inliers.length;
    let sumW = 0;
    let sumIvar = 0;
    let sumLat = 0;
    let sumLng = 0;

    inliers.forEach((s, idx) => {
      const effAcc = Math.max(s.accuracy, 2.5);
      const ivar = 1 / (effAcc * effAcc);
      const recencyBoost = n > 1 ? 0.88 + 0.24 * (idx / (n - 1)) : 1.0;
      const w = ivar * recencyBoost;
      sumW += w;
      sumIvar += ivar;
      sumLat += w * s.lat;
      sumLng += w * s.lng;
    });

    const fusedLat = Math.round((sumLat / sumW) * 1e6) / 1e6;
    const fusedLng = Math.round((sumLng / sumW) * 1e6) / 1e6;

    let weightedSqDist = 0;
    inliers.forEach((s, idx) => {
      const effAcc = Math.max(s.accuracy, 2.5);
      const recencyBoost = n > 1 ? 0.88 + 0.24 * (idx / (n - 1)) : 1.0;
      const w = (1 / (effAcc * effAcc)) * recencyBoost;
      const d = haversineMeters(fusedLat, fusedLng, s.lat, s.lng);
      weightedSqDist += w * d * d;
    });

    const rmsSpread = Math.sqrt(weightedSqDist / sumW);
    const sigmaInvVar = 1 / Math.sqrt(sumIvar);
    const fusedAccuracy = Math.max(3, Math.round(Math.hypot(sigmaInvVar, rmsSpread * 0.45)));

    return {
      lat: fusedLat,
      lng: fusedLng,
      accuracy: fusedAccuracy,
      initialAccuracy: Math.round(valid[0].accuracy),
      totalSamples: valid.length,
      keptSamples: inliers.length,
      rejectedOutliers: valid.length - inliers.length,
    };
  }

  function computeMaxSnapMeters(accuracy) {
    const acc = Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 12;
    return Math.min(42, Math.max(24, acc * 1.6));
  }

  /**
   * Smart Snap-to-Road via free OSRM Nearest API (2.5s timeout).
   * Strictly preserves manual user refinement (modo === "affinato" / refined === true).
   */
  async function snapSpotToRoad(lat, lng, accuracy = 12, options = {}) {
    const normLat = parseCoordinate(lat, 'lat');
    const normLng = parseCoordinate(lng, 'lng');
    if (normLat === null || normLng === null) {
      return { lat, lng, rawLat: lat, rawLng: lng, snapped: false, snappedMeters: 0, snapChecked: true };
    }

    if (options && (options.refined === true || options.modo === 'affinato')) {
      return {
        lat: normLat,
        lng: normLng,
        rawLat: normLat,
        rawLng: normLng,
        snapped: false,
        snappedMeters: 0,
        snapChecked: true,
      };
    }

    const fetchFn = (options && options.fetchImpl) || window.fetch.bind(window);
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;

    try {
      const endpoint = `https://router.project-osrm.org/nearest/v1/driving/${normLng.toFixed(6)},${normLat.toFixed(6)}?number=1`;
      const res = await fetchFn(endpoint, {
        signal: controller ? controller.signal : undefined,
      });
      if (!res || !res.ok) {
        return {
          lat: normLat,
          lng: normLng,
          rawLat: normLat,
          rawLng: normLng,
          snapped: false,
          snappedMeters: 0,
          snapChecked: false,
        };
      }
      const data = await res.json();
      const wp = data && Array.isArray(data.waypoints) ? data.waypoints[0] : null;
      const loc = wp && Array.isArray(wp.location) ? wp.location : null;
      if (!loc || loc.length < 2) {
        return {
          lat: normLat,
          lng: normLng,
          rawLat: normLat,
          rawLng: normLng,
          snapped: false,
          snappedMeters: 0,
          snapChecked: true,
        };
      }

      const snapLng = parseCoordinate(loc[0], 'lng');
      const snapLat = parseCoordinate(loc[1], 'lat');
      if (snapLat === null || snapLng === null) {
        return {
          lat: normLat,
          lng: normLng,
          rawLat: normLat,
          rawLng: normLng,
          snapped: false,
          snappedMeters: 0,
          snapChecked: true,
        };
      }

      const dSnap = haversineMeters(normLat, normLng, snapLat, snapLng);
      const maxSnap = computeMaxSnapMeters(accuracy);
      const shouldSnap = dSnap >= 1.5 && dSnap <= maxSnap;

      return {
        lat: shouldSnap ? snapLat : normLat,
        lng: shouldSnap ? snapLng : normLng,
        rawLat: normLat,
        rawLng: normLng,
        snapped: shouldSnap,
        snappedMeters: shouldSnap ? Math.round(dSnap * 10) / 10 : 0,
        roadName: wp && typeof wp.name === 'string' ? wp.name.trim() : '',
        snapChecked: true,
      };
    } catch {
      return {
        lat: normLat,
        lng: normLng,
        rawLat: normLat,
        rawLng: normLng,
        snapped: false,
        snappedMeters: 0,
        snapChecked: false,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * True-meter spherical GeoJSON Polygon (64 vertices) representing GNSS horizontal accuracy ± X m.
   */
  function buildGeodesicCircleGeoJSON(lat, lng, radiusMeters = 8, steps = 64) {
    const R = 6371000;
    const safeRadius = Math.max(2.5, Math.min(250, Number(radiusMeters) || 8));
    const phi1 = (lat * Math.PI) / 180;
    const lam1 = (lng * Math.PI) / 180;
    const delta = safeRadius / R;
    const sinPhi1 = Math.sin(phi1);
    const cosPhi1 = Math.cos(phi1);
    const sinDelta = Math.sin(delta);
    const cosDelta = Math.cos(delta);

    const ring = [];
    for (let i = 0; i <= steps; i++) {
      const theta = (2 * Math.PI * (i % steps)) / steps;
      const sinPhi2 = sinPhi1 * cosDelta + cosPhi1 * sinDelta * Math.cos(theta);
      const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
      const y = Math.sin(theta) * sinDelta * cosPhi1;
      const x = cosDelta - sinPhi1 * Math.sin(phi2);
      const lam2 = lam1 + Math.atan2(y, x);
      ring.push([
        Math.round(((lam2 * 180) / Math.PI) * 1e6) / 1e6,
        Math.round(((phi2 * 180) / Math.PI) * 1e6) / 1e6,
      ]);
    }

    return {
      type: 'Feature',
      properties: { radiusMeters: safeRadius },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    };
  }

  function formatGnssTelemetryBadge(record) {
    if (!record) return 'GPS in attesa';
    const acc = Math.max(3, Math.round(record.accuracy || 8));
    if (record.refined || record.modo === 'affinato') {
      return `Pin affinato · ±${acc} m`;
    }
    if (record.snappedMeters && record.snappedMeters >= 1.5) {
      return `GPS ±${acc} m · Agganciato alla via`;
    }
    return `GPS ±${acc} m`;
  }

  function computeBearingDegrees(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const toDeg = (rad) => (rad * 180) / Math.PI;
    const phi1 = toRad(lat1);
    const phi2 = toRad(lat2);
    const dLambda = toRad(lng2 - lng1);
    const y = Math.sin(dLambda) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function shortestAngleDelta(fromDeg, toDeg) {
    let diff = ((toDeg - fromDeg + 540) % 360) - 180;
    if (diff === -180) diff = 180;
    return diff;
  }

  function cardinalFromAzimuth(deg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
    const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return dirs[idx];
  }

  function describeRadarGuidance(relativeAngleDeg, distanceMeters, targetAzimuthDeg = 0) {
    const dist = Math.max(0, distanceMeters);
    const absAngle = Math.abs(relativeAngleDeg);
    const walkMeters = Math.round(dist * 1.25);
    const steps = Math.max(1, Math.round(walkMeters / 0.74));
    const minutes = Math.max(1, Math.round(walkMeters / 76));

    let proximity = 'far';
    if (dist <= 10) proximity = 'here';
    else if (dist < 25) proximity = 'hot';
    else if (dist < 80) proximity = 'warm';

    const distanceLabel = dist <= 10
      ? 'ECCOLA QUI!'
      : dist < 1000
        ? `${Math.round(dist)} m`
        : `${(dist / 1000).toFixed(1).replace('.', ',')} km`;

    let directionText = 'Dritto davanti a te';
    if (dist <= 10) {
      directionText = 'Jeep Wrangler a portata di vista!';
    } else if (absAngle <= 14) {
      directionText = 'Dritto davanti a te';
    } else if (relativeAngleDeg > 14 && relativeAngleDeg <= 65) {
      directionText = 'Leggermente a destra';
    } else if (relativeAngleDeg > 65 && relativeAngleDeg <= 135) {
      directionText = 'Ruota a destra';
    } else if (relativeAngleDeg < -14 && relativeAngleDeg >= -65) {
      directionText = 'Leggermente a sinistra';
    } else if (relativeAngleDeg < -65 && relativeAngleDeg >= -135) {
      directionText = 'Ruota a sinistra';
    } else {
      directionText = 'Alle tue spalle';
    }

    return {
      proximity,
      distanceLabel,
      directionText,
      isAligned: dist <= 10 || absAngle <= 14,
      steps,
      minutes,
      cardinal: cardinalFromAzimuth(targetAzimuthDeg),
    };
  }

  function computeWalkingMinutes(straightLineMeters) {
    if (!Number.isFinite(straightLineMeters)) return 1;
    const walkMeters = Math.round(straightLineMeters * 1.28);
    return Math.max(1, Math.round(walkMeters / 76));
  }

  function shortenStreetAddress(address, fallbackLat = 0, fallbackLng = 0) {
    if (!address || !address.trim()) {
      return `${fallbackLat.toFixed(5)}, ${fallbackLng.toFixed(5)}`;
    }
    const firstPart = address.split(',')[0].trim();
    return firstPart || address.trim();
  }

  function formatRelativeTime(ts, now = Date.now()) {
    const diffMs = Math.max(0, now - ts);
    const mins = Math.floor(diffMs / 60000);
    const d = new Date(ts);
    const hhmm = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

    if (mins < 2) return `Adesso · ${hhmm}`;
    if (mins < 60) return `${mins} min fa · ${hhmm}`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h fa · ${hhmm}`;
    const days = Math.floor(hours / 24);
    if (days === 1) return `Ieri · ${hhmm}`;
    const dayStr = d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
    return `${dayStr} · ${hhmm}`;
  }

  function formatReminderStatus(remindAt, now = Date.now()) {
    const diff = remindAt - now;
    const targetDate = new Date(remindAt);
    const hhmm = targetDate.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const dayTime = targetDate.toLocaleDateString('it-IT', {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

    if (diff <= 0) {
      const overdueMin = Math.floor(Math.abs(diff) / 60000);
      return {
        level: 'urgent',
        hhmm,
        countdown: overdueMin < 60 ? `SCADUTO da ${overdueMin}m!` : 'ORARIO SCADUTO!',
        deadline: `Era entro ${dayTime}`,
      };
    }

    const totalMins = Math.ceil(diff / 60000);
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    const countdown = hours > 0 ? `Spostare tra ${hours}h ${mins}m` : `Spostare tra ${mins} min`;

    if (diff <= 3600 * 1000) {
      return { level: 'urgent', hhmm, countdown, deadline: `Entro ${dayTime}` };
    }
    if (diff <= 3 * 3600 * 1000) {
      return { level: 'warn', hhmm, countdown, deadline: `Entro ${dayTime}` };
    }
    return { level: 'safe', hhmm, countdown, deadline: `Entro ${dayTime}` };
  }

  function formatIcsDateUTC(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function generateIcsContent(spot) {
    const endMs = spot.remindAt;
    const startMs = endMs - 30 * 60 * 1000;
    const summary = `Spostare Jeep Wrangler Sahara${spot.remindReason ? ' · ' + spot.remindReason : ''}`;
    const location = spot.address || `${spot.lat}, ${spot.lng}`;
    const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${spot.lat},${spot.lng}&travelmode=walking`;
    const desc = [
      `Lasciata da: ${spot.by}`,
      spot.note ? `Nota: ${spot.note}` : '',
      `Percorso a piedi: ${mapsUrl}`,
    ].filter(Boolean).join('\\n');

    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//JeepWranglerSahara//FedericoAlice//IT',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:jeep-${spot.id}-${endMs}@wrangler.local`,
      `DTSTAMP:${formatIcsDateUTC(Date.now())}`,
      `DTSTART:${formatIcsDateUTC(startMs)}`,
      `DTEND:${formatIcsDateUTC(endMs)}`,
      `SUMMARY:${summary.replace(/[,;]/g, ' ')}`,
      `LOCATION:${location.replace(/[,;]/g, ' ')}`,
      `DESCRIPTION:${desc}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT15M',
      'ACTION:DISPLAY',
      'DESCRIPTION:Promemoria spostamento Jeep Wrangler Sahara arancione',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
  }

  function buildDemoRecords(now = Date.now()) {
    return [
      {
        id: 'demo-spot-current',
        lat: 44.493861,
        lng: 11.332742,
        rawLat: 44.493938,
        rawLng: 11.332769,
        accuracy: 6,
        snappedMeters: 8.9,
        snapChecked: true,
        modo: 'bluetooth',
        by: 'Federico',
        source: 'bluetooth',
        ts: now - 8 * 3600 * 1000 - 18 * 60 * 1000,
        heading: 58,
        address: "Via Sant'Isaia 27, Centro Storico",
        note: "Dietro Basilica San Francesco, vicino all'edicola verde · strisce residenti",
        remindAt: now + 98 * 60 * 1000,
        remindReason: 'Lavaggio strade lato civici dispari',
        refined: false,
      },
      {
        id: 'demo-spot-2',
        lat: 44.49618,
        lng: 11.34012,
        rawLat: 44.49621,
        rawLng: 11.34008,
        accuracy: 9,
        snappedMeters: 4.6,
        snapChecked: true,
        modo: 'bluetooth',
        by: 'Alice',
        source: 'bluetooth',
        ts: now - 26 * 3600 * 1000,
        heading: 162,
        address: 'Via Guglielmo Marconi 18, Centro Storico',
        note: 'Posto largo davanti alla farmacia notturna',
        remindAt: null,
        remindReason: '',
        refined: false,
      },
      {
        id: 'demo-spot-3',
        lat: 44.49195,
        lng: 11.33964,
        rawLat: 44.49195,
        rawLng: 11.33964,
        accuracy: 3,
        snappedMeters: 0,
        snapChecked: true,
        modo: 'affinato',
        by: 'Federico',
        source: 'manual',
        ts: now - 51 * 3600 * 1000,
        heading: 84,
        address: 'Piazza San Francesco 9, Centro Storico',
        note: 'Angolo fontanella in ghisa',
        remindAt: null,
        remindReason: '',
        refined: true,
      },
      {
        id: 'demo-spot-4',
        lat: 44.49535,
        lng: 11.33472,
        rawLat: 44.49539,
        rawLng: 11.33468,
        accuracy: 8,
        snappedMeters: 5.5,
        snapChecked: true,
        modo: 'bluetooth',
        by: 'Alice',
        source: 'bluetooth',
        ts: now - 79 * 3600 * 1000,
        heading: 108,
        address: 'Via del Pratello 41, Centro Storico',
        note: 'Prima del varco pedonale serale',
        remindAt: null,
        remindReason: '',
        refined: false,
      },
    ];
  }

  const MAP_STYLE_URLS = {
    dark: 'https://tiles.openfreemap.org/styles/dark',
    light: 'https://tiles.openfreemap.org/styles/positron',
  };

  function buildOfflineFallbackStyle(theme) {
    const isDark = theme === 'dark';
    return {
      version: 8,
      name: isDark ? 'Diorama Offline Dark' : 'Diorama Offline Light',
      sources: {},
      layers: [
        {
          id: 'offline-bg',
          type: 'background',
          paint: { 'background-color': isDark ? '#07090D' : '#ECE7DD' },
        },
      ],
    };
  }

  function isAppleMobileDevice() {
    return (
      /iPad|iPhone|iPod/i.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
  }

  // Application State
  const state = {
    mode: 'demo', // 'demo' | 'firebase'
    config: { dbUrl: '', roomKey: '' },
    profile: localStorage.getItem(STORAGE_KEYS.PROFILE) === 'Alice' ? 'Alice' : 'Federico',
    theme: 'dark',
    soundEnabled: localStorage.getItem(STORAGE_KEYS.AUDIO) !== 'off',
    isCloseUpOrbit: false,
    jeepBearing: 72,
    records: [],
    userCoords: null,
    isRefining: false,
    refineDraftCoords: null,
    btOsTab: 'ios',
    activeSheet: null, // 'spot' | 'menu' | null
    menuSubview: null, // null | 'History' | 'Share' | 'Bluetooth' | 'Settings'
    transientMode: null, // 'gnss' | 'saved' | null
    lastGeoAt: 0,
    pollTimer: null,
    countdownTimer: null,
    // AirTag Radar / Compass state
    radarOpen: false,
    radarSimDrawerOpen: false,
    radarUsingHardware: false,
    iosPermissionGranted: false,
    deviceHeading: 38,
    simHeading: 38,
    simDistance: null,
    displayHeading: 38,
    displayArrowAngle: 0,
    radarArrivedLatched: false,
    radarWatchId: null,
    radarRafId: 0,
  };

  // MapLibre GL + Three.js 3D Wrangler Sahara Instances & Web Audio Context
  let map = null;
  let jeep3d = null;
  let mapStyleReady = false;
  let hasFlownInitial = false;
  let audioCtx = null;

  const $ = (id) => document.getElementById(id);

  function showToast(message, durationMs = 2400) {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.classList.add('hidden');
    }, durationMs);
  }

  function collapseCompactAttribution() {
    const attrib = document.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact');
    if (attrib) {
      attrib.classList.remove('maplibregl-compact-show');
      attrib.removeAttribute('open');
    }
  }

  /**
   * Synthesized Web Audio API Jeep Wrangler central-locking double chirp + haptic vibration + 3D Sahara bounce/hazards.
   */
  function playJeepLockChirp(kind = 'lock') {
    if (!state.soundEnabled) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      const now = audioCtx.currentTime;
      const pulses = kind === 'arrived'
        ? [
            { start: 0.01, dur: 0.075, f0: 2150, f1: 2560, gain: 0.11 },
            { start: 0.12, dur: 0.085, f0: 2560, f1: 2920, gain: 0.13 },
          ]
        : [
            { start: 0.01, dur: 0.068, f0: 2220, f1: 2480, gain: 0.1 },
            { start: 0.118, dur: 0.078, f0: 2480, f1: 2680, gain: 0.12 },
          ];

      pulses.forEach((p) => {
        const osc = audioCtx.createOscillator();
        const overtone = audioCtx.createOscillator();
        const filter = audioCtx.createBiquadFilter();
        const amp = audioCtx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(p.f0, now + p.start);
        osc.frequency.exponentialRampToValueAtTime(p.f1, now + p.start + p.dur);

        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(p.f0 * 2, now + p.start);
        overtone.frequency.exponentialRampToValueAtTime(p.f1 * 2, now + p.start + p.dur);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2500, now + p.start);
        filter.Q.setValueAtTime(2.2, now + p.start);

        amp.gain.setValueAtTime(0.0001, now + p.start);
        amp.gain.linearRampToValueAtTime(p.gain, now + p.start + 0.008);
        amp.gain.exponentialRampToValueAtTime(0.0001, now + p.start + p.dur);

        osc.connect(filter);
        overtone.connect(filter);
        filter.connect(amp);
        amp.connect(audioCtx.destination);

        osc.start(now + p.start);
        overtone.start(now + p.start);
        osc.stop(now + p.start + p.dur + 0.01);
        overtone.stop(now + p.start + p.dur + 0.01);
      });
    } catch {
      // Ignore Web Audio autoplay blocks safely
    }
  }

  function triggerJeepFeedback(kind = 'lock') {
    try {
      if (navigator.vibrate) {
        navigator.vibrate(kind === 'arrived' ? [28, 45, 28, 45, 55] : [20, 45, 30]);
      }
    } catch {
      // Safe no-op on iOS
    }
    playJeepLockChirp(kind);
    if (jeep3d) {
      jeep3d.triggerLockAnimation();
    }
  }

  /**
   * Strips commercial POIs, bus/transit icons, highway shields, and clutter from the vector map
   * so only a crisp nocturnal architectural 3D diorama remains (extruded palazzi + legible streets).
   */
  function cleanArchitecturalMapStyle() {
    if (!map) return;
    const style = map.getStyle();
    if (!style || !Array.isArray(style.layers)) return;
    const isDark = state.theme === 'dark';

    for (const layer of style.layers) {
      const id = String(layer.id || '').toLowerCase();
      const srcLayer = String(layer['source-layer'] || '').toLowerCase();

      // Hide all commercial POIs, transit stops, housenumbers, and highway shields
      const isClutter =
        srcLayer.includes('poi') ||
        srcLayer.includes('aeroway') ||
        srcLayer.includes('housenumber') ||
        srcLayer.includes('mountain_peak') ||
        id.includes('poi') ||
        id.includes('transit') ||
        id.includes('airport') ||
        id.includes('shield') ||
        id.includes('housenumber') ||
        id.includes('oneway');

      if (isClutter) {
        try {
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        } catch {
          // Ignore unsupported layout mutation
        }
        continue;
      }

      // Attenuate secondary neighborhood/country/place labels while keeping primary road names crisp
      if (layer.type === 'symbol') {
        const isRoadName = srcLayer.includes('transportation_name') || id.includes('road') || id.includes('street') || id.includes('highway-name');
        try {
          if (isRoadName) {
            map.setPaintProperty(layer.id, 'text-color', isDark ? '#DCE4F0' : '#262E3B');
            map.setPaintProperty(layer.id, 'text-halo-color', isDark ? 'rgba(7, 9, 13, 0.92)' : 'rgba(252, 250, 246, 0.92)');
            map.setPaintProperty(layer.id, 'text-halo-width', 1.4);
          } else {
            map.setPaintProperty(layer.id, 'text-opacity', isDark ? 0.36 : 0.45);
          }
        } catch {
          // Ignore symbol layers without text-color
        }
      }

      // Enrich road asphalt contrast in dark diorama mode so warm Wrangler headlight cones glow vividly
      if (isDark && layer.type === 'line' && srcLayer === 'transportation' && !id.includes('casing')) {
        try {
          map.setPaintProperty(layer.id, 'line-color', '#1D2432');
        } catch {
          // Ignore expression-locked paint props
        }
      }
    }
  }

  /**
   * Computes the geographic tangent azimuth of the nearest rendered road segment under the Jeep
   * so the 3D Wrangler Sahara aligns parallel to the historic street!
   */
  function resolveStreetBearing(lng, lat, fallbackDeg = 72) {
    if (!map || !mapStyleReady) return fallbackDeg;
    try {
      const pt = map.project([lng, lat]);
      const bbox = [
        [pt.x - 38, pt.y - 38],
        [pt.x + 38, pt.y + 38],
      ];
      const features = map.queryRenderedFeatures(bbox);
      let bestDistSq = Infinity;
      let bestSeg = null;

      for (const f of features) {
        const sl = String(f.sourceLayer || '').toLowerCase();
        const lid = String((f.layer && f.layer.id) || '').toLowerCase();
        if (sl !== 'transportation' && !lid.includes('road') && !lid.includes('street')) continue;
        const rClass = String((f.properties && f.properties.class) || '').toLowerCase();
        if (rClass && ['path', 'footway', 'steps', 'pedestrian', 'track', 'service', 'rail', 'transit'].includes(rClass)) {
          continue;
        }
        const geom = f.geometry;
        if (!geom) continue;

        const lines = geom.type === 'LineString'
          ? [geom.coordinates]
          : geom.type === 'MultiLineString'
            ? geom.coordinates
            : [];

        for (const coords of lines) {
          for (let i = 0; i < coords.length - 1; i++) {
            const a = coords[i];
            const b = coords[i + 1];
            const pa = map.project(a);
            const pb = map.project(b);
            const dx = pb.x - pa.x;
            const dy = pb.y - pa.y;
            const lenSq = dx * dx + dy * dy;
            if (lenSq < 4) continue;
            const t = Math.max(0, Math.min(1, ((pt.x - pa.x) * dx + (pt.y - pa.y) * dy) / lenSq));
            const projX = pa.x + t * dx;
            const projY = pa.y + t * dy;
            const dSq = (pt.x - projX) ** 2 + (pt.y - projY) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestSeg = [a, b];
            }
          }
        }
      }

      if (bestSeg) {
        const rawAz = computeBearingDegrees(bestSeg[0][1], bestSeg[0][0], bestSeg[1][1], bestSeg[1][0]);
        // Pick the road direction closer to fallbackDeg so the Jeep doesn't flip 180° unexpectedly
        const altAz = (rawAz + 180) % 360;
        return Math.abs(shortestAngleDelta(rawAz, fallbackDeg)) <= Math.abs(shortestAngleDelta(altAz, fallbackDeg))
          ? rawAz
          : altAz;
      }
    } catch {
      // Fallback safely if tiles are still streaming
    }
    return fallbackDeg;
  }

  function applyMap3DLayers() {
    if (!map) return;
    const style = map.getStyle();
    if (!style || !Array.isArray(style.layers)) return;

    const isDark = state.theme === 'dark';
    cleanArchitecturalMapStyle();
    collapseCompactAttribution();

    try {
      map.setLight({
        anchor: 'viewport',
        color: isDark ? '#FFE6CE' : '#FFFDF8',
        intensity: isDark ? 0.56 : 0.38,
        position: [1.35, 215, 36],
      });
    } catch {
      // Ignore if style lacks light support
    }

    const sources = style.sources || {};
    const vectorSourceId = sources.openmaptiles
      ? 'openmaptiles'
      : Object.keys(sources).find((k) => sources[k] && sources[k].type === 'vector');

    const firstSymbolLayer = style.layers.find((l) => l.type === 'symbol');
    const beforeId = firstSymbolLayer ? firstSymbolLayer.id : undefined;

    // 1. Subtle True-Meter 64-Vertex Geodesic GNSS Accuracy Halo (± X m) on the asphalt
    if (!map.getSource('jeep-accuracy-halo')) {
      map.addSource('jeep-accuracy-halo', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!map.getLayer('jeep-accuracy-fill')) {
      map.addLayer(
        {
          id: 'jeep-accuracy-fill',
          type: 'fill',
          source: 'jeep-accuracy-halo',
          paint: {
            'fill-color': '#FF5500',
            'fill-opacity': isDark ? 0.085 : 0.08,
          },
        },
        beforeId
      );
    }

    if (!map.getLayer('jeep-accuracy-stroke')) {
      map.addLayer(
        {
          id: 'jeep-accuracy-stroke',
          type: 'line',
          source: 'jeep-accuracy-halo',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': isDark ? '#FF9A52' : '#D9480F',
            'line-width': 1.35,
            'line-dasharray': [2.4, 2.4],
            'line-opacity': isDark ? 0.62 : 0.58,
          },
        },
        beforeId
      );
    }

    // 2. Refined Dashed Pedestrian Line + Subtle Live User GPS Dot
    if (!map.getSource('jeep-walk-route')) {
      map.addSource('jeep-walk-route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!map.getLayer('jeep-walk-dash')) {
      map.addLayer(
        {
          id: 'jeep-walk-dash',
          type: 'line',
          source: 'jeep-walk-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': isDark ? '#FF7A33' : '#D9480F',
            'line-width': 2.2,
            'line-dasharray': [1.6, 2.6],
            'line-opacity': isDark ? 0.56 : 0.5,
          },
        },
        beforeId
      );
    }

    if (!map.getSource('user-live-point')) {
      map.addSource('user-live-point', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!map.getLayer('user-live-halo')) {
      map.addLayer(
        {
          id: 'user-live-halo',
          type: 'circle',
          source: 'user-live-point',
          paint: {
            'circle-radius': 11,
            'circle-color': '#38BDF8',
            'circle-opacity': 0.22,
          },
        },
        beforeId
      );
    }

    if (!map.getLayer('user-live-core')) {
      map.addLayer(
        {
          id: 'user-live-core',
          type: 'circle',
          source: 'user-live-point',
          paint: {
            'circle-radius': 4.8,
            'circle-color': '#38BDF8',
            'circle-stroke-width': 2,
            'circle-stroke-color': '#F8FAFC',
          },
        },
        beforeId
      );
    }

    // 3. Architectural 3D Extruded Historic Buildings
    if (vectorSourceId && !map.getLayer('jeep-3d-buildings')) {
      try {
        map.addLayer(
          {
            id: 'jeep-3d-buildings',
            source: vectorSourceId,
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 14,
            paint: {
              'fill-extrusion-color': isDark
                ? [
                    'interpolate',
                    ['linear'],
                    [
                      'case',
                      ['>', ['coalesce', ['get', 'render_height'], ['get', 'height'], 0], 6],
                      ['*', ['coalesce', ['get', 'render_height'], ['get', 'height'], 15], 1.15],
                      15,
                    ],
                    0,
                    '#131823',
                    16,
                    '#1C2434',
                    34,
                    '#273349',
                  ]
                : [
                    'interpolate',
                    ['linear'],
                    [
                      'case',
                      ['>', ['coalesce', ['get', 'render_height'], ['get', 'height'], 0], 6],
                      ['*', ['coalesce', ['get', 'render_height'], ['get', 'height'], 15], 1.15],
                      15,
                    ],
                    0,
                    '#DFD8CC',
                    18,
                    '#D1C8B8',
                    36,
                    '#C2B7A4',
                  ],
              'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                14,
                0,
                14.6,
                [
                  'case',
                  ['>', ['coalesce', ['get', 'render_height'], ['get', 'height'], 0], 6],
                  ['*', ['coalesce', ['get', 'render_height'], ['get', 'height'], 15], 1.15],
                  15,
                ],
              ],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
              'fill-extrusion-opacity': isDark ? 0.92 : 0.86,
              'fill-extrusion-vertical-gradient': true,
            },
          },
          beforeId
        );
      } catch {
        // Fallback gracefully if vector source has no building layer
      }
    }

    // 4. Real Three.js 3D Jeep Wrangler Sahara Custom WebGL Layer (sits on street with 3D depth)
    if (!jeep3d && window.JeepWrangler3D) {
      jeep3d = window.JeepWrangler3D.createJeep3DController();
    }
    if (jeep3d && !map.getLayer('jeep-3d-wrangler')) {
      jeep3d.setDaylight(!isDark);
      // Place 3D Wrangler Sahara above ALL 2D road/casing/median line layers and right below top symbol labels
      const curLayers = (map.getStyle() && map.getStyle().layers) || [];
      let topLabelId;
      for (let i = curLayers.length - 1; i >= 0; i--) {
        if (curLayers[i].type !== 'symbol') break;
        topLabelId = curLayers[i].id;
      }
      try {
        map.addLayer(jeep3d.layer, topLabelId);
      } catch {
        map.addLayer(jeep3d.layer);
      }
    } else if (jeep3d) {
      jeep3d.setDaylight(!isDark);
    }

    updateMapGeoJSONAnd3DPose();
  }

  function updateMapGeoJSONAnd3DPose() {
    if (!map || !mapStyleReady) return;

    const current = state.records[0];
    const haloSrc = map.getSource('jeep-accuracy-halo');
    const routeSrc = map.getSource('jeep-walk-route');
    const userSrc = map.getSource('user-live-point');

    if (userSrc) {
      userSrc.setData(
        state.userCoords
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Point',
                    coordinates: [state.userCoords.lng, state.userCoords.lat],
                  },
                  properties: {},
                },
              ],
            }
          : { type: 'FeatureCollection', features: [] }
      );
    }

    if (!current) {
      if (haloSrc) haloSrc.setData({ type: 'FeatureCollection', features: [] });
      if (routeSrc) routeSrc.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const activeSpot = state.isRefining && state.refineDraftCoords
      ? state.refineDraftCoords
      : current;
    const radiusMeters = state.isRefining ? 3 : Math.max(3, Number(current.accuracy) || 8);

    if (haloSrc) {
      haloSrc.setData({
        type: 'FeatureCollection',
        features: [buildGeodesicCircleGeoJSON(activeSpot.lat, activeSpot.lng, radiusMeters, 64)],
      });
    }

    if (routeSrc) {
      routeSrc.setData(
        state.userCoords
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'LineString',
                    coordinates: [
                      [state.userCoords.lng, state.userCoords.lat],
                      [activeSpot.lng, activeSpot.lat],
                    ],
                  },
                  properties: {},
                },
              ],
            }
          : { type: 'FeatureCollection', features: [] }
      );
    }

    const fallbackHeading = typeof current.heading === 'number' ? current.heading : 72;
    const streetBearing = resolveStreetBearing(activeSpot.lng, activeSpot.lat, fallbackHeading);
    state.jeepBearing = streetBearing;

    if (jeep3d) {
      jeep3d.setPose({
        lng: activeSpot.lng,
        lat: activeSpot.lat,
        bearingDeg: streetBearing,
      });
    }
  }

  function initMap() {
    if (!window.maplibregl) return;

    const styleUrl = navigator.onLine === false
      ? buildOfflineFallbackStyle(state.theme)
      : MAP_STYLE_URLS[state.theme];

    map = new maplibregl.Map({
      container: 'map',
      style: styleUrl,
      center: [11.332742, 44.493861],
      zoom: 17.65,
      pitch: 58,
      bearing: -148,
      maxPitch: 74,
      antialias: true,
      attributionControl: false,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    requestAnimationFrame(collapseCompactAttribution);

    map.on('styleimagemissing', (ev) => {
      if (!ev || !ev.id || map.hasImage(ev.id)) return;
      map.addImage(ev.id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) });
    });

    map.on('style.load', () => {
      mapStyleReady = true;
      applyMap3DLayers();
    });

    map.on('styledata', () => {
      if (map.isStyleLoaded()) {
        mapStyleReady = true;
        applyMap3DLayers();
      }
    });

    map.on('load', () => {
      mapStyleReady = true;
      applyMap3DLayers();
      collapseCompactAttribution();
      renderMapState(!hasFlownInitial);
    });

    map.on('idle', () => {
      collapseCompactAttribution();
      // Re-align 3D Wrangler Sahara to exact street geometry once vector road tiles finish decoding
      if (state.records[0]) {
        updateMapGeoJSONAnd3DPose();
      }
    });

    map.on('error', (ev) => {
      if (!mapStyleReady && ev && ev.error && !map._usedOfflineFallback) {
        map._usedOfflineFallback = true;
        map.setStyle(buildOfflineFallbackStyle(state.theme));
      }
    });

    map.on('click', (ev) => {
      const current = state.records[0];
      if (!current) return;

      // Manual street refinement mode: tapping moves the 3D Jeep Wrangler Sahara immediately!
      if (state.isRefining) {
        const lat = Math.round(ev.lngLat.lat * 1e6) / 1e6;
        const lng = Math.round(ev.lngLat.lng * 1e6) / 1e6;
        state.refineDraftCoords = { lat, lng };
        $('refineCoordsPreview').textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        updateMapGeoJSONAnd3DPose();
        return;
      }

      // Tapping directly on or near the 3D Jeep Wrangler orbits close-up & flashes hazards!
      const jeepScreenPt = map.project([current.lng, current.lat]);
      const pxDist = Math.hypot(ev.point.x - jeepScreenPt.x, ev.point.y - jeepScreenPt.y);
      if (pxDist <= 46) {
        flyToJeep(true);
        triggerJeepFeedback('lock');
      }
    });
  }

  function flyToJeep(closeUp = false) {
    if (!map) return;
    const current = state.records[0];
    if (!current) return;

    state.isCloseUpOrbit = Boolean(closeUp);
    $('btnOrbitJeep').classList.toggle('is-closeup', state.isCloseUpOrbit);

    if (closeUp) {
      // Studio 3/4 street-level hero orbit down the open street corridor facing the 7-slot orange grille surrounds, silver headlight bezels, warm headlight cones & painted orange flares
      const heroBearing = (state.jeepBearing + 158) % 360;
      const focusPt = offsetLngLatMeters(current.lat, current.lng, 2.8, state.jeepBearing);
      map.flyTo({
        center: [focusPt.lng, focusPt.lat],
        zoom: 19.75,
        pitch: 64,
        bearing: heroBearing,
        padding: { top: 24, bottom: 96, left: 0, right: 0 },
        duration: 1150,
        essential: true,
      });
      hasFlownInitial = true;
      return;
    }

    // Default architectural 3D Diorama framing: historic palazzi + street + glowing 3D Jeep Wrangler Sahara
    const dioramaBearing = (state.jeepBearing + 152) % 360;
    map.flyTo({
      center: [current.lng, current.lat],
      zoom: 17.95,
      pitch: 58,
      bearing: dioramaBearing,
      padding: { top: 30, bottom: 92, left: 0, right: 0 },
      duration: hasFlownInitial ? 1050 : 1250,
      essential: true,
    });
    hasFlownInitial = true;
  }

  function renderMapState(panToSpot = false) {
    if (!map || !window.maplibregl) return;
    updateMapGeoJSONAnd3DPose();
    if (panToSpot && state.records[0]) {
      map.resize();
      flyToJeep(false);
    }
  }

  function loadGeoCache() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.GEOCACHE) || '{}');
    } catch {
      return {};
    }
  }

  function saveGeoCache(cache) {
    try {
      const keys = Object.keys(cache);
      if (keys.length > 80) {
        delete cache[keys[0]];
      }
      localStorage.setItem(STORAGE_KEYS.GEOCACHE, JSON.stringify(cache));
    } catch {
      // Ignore storage quota errors
    }
  }

  async function reverseGeocodeItalian(lat, lng) {
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const cache = loadGeoCache();
    if (cache[key]) return cache[key];

    const waitMs = Math.max(0, 1150 - (Date.now() - state.lastGeoAt));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    state.lastGeoAt = Date.now();

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=it`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return '';
      const data = await res.json();
      const addr = data.address || {};
      const street = addr.road || addr.pedestrian || addr.square || addr.footway || addr.neighbourhood || '';
      const num = addr.house_number ? ` ${addr.house_number}` : '';
      const area = addr.Quarter || addr.suburb || addr.city_district || addr.town || addr.city || '';
      const formatted = [street ? `${street}${num}` : '', area].filter(Boolean).join(', ') || (data.name || '');
      if (formatted) {
        cache[key] = formatted;
        saveGeoCache(cache);
      }
      return formatted;
    } catch {
      return '';
    }
  }

  function getFirebaseCollectionUrl() {
    if (!state.config.dbUrl || !state.config.roomKey) return '';
    return `${state.config.dbUrl}/stanze/${encodeURIComponent(state.config.roomKey)}/parcheggi.json`;
  }

  function getFirebaseRecordUrl(recordId) {
    if (!state.config.dbUrl || !state.config.roomKey || !recordId) return '';
    return `${state.config.dbUrl}/stanze/${encodeURIComponent(state.config.roomKey)}/parcheggi/${encodeURIComponent(recordId)}.json`;
  }

  async function syncFromFirebase(panMap = false) {
    if (state.mode !== 'firebase') return;
    const url = getFirebaseCollectionUrl();
    if (!url) return;

    $('syncStatusPill').textContent = 'Sincronizzo…';
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const rawMap = await res.json();
      const list = [];
      if (rawMap && typeof rawMap === 'object') {
        for (const [id, item] of Object.entries(rawMap)) {
          const norm = normalizeParkingRecord(id, item);
          if (norm) list.push(norm);
        }
      }

      list.sort((a, b) => b.ts - a.ts);
      state.records = list.slice(0, 20);
      localStorage.setItem(STORAGE_KEYS.LAST_CACHE, JSON.stringify(state.records));

      const nowStr = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      $('syncStatusPill').textContent = `Live · ${nowStr}`;

      renderUI(panMap);

      const toDelete = computePruneIds(list, 25, 20);
      if (toDelete.length > 0) {
        Promise.allSettled(
          toDelete.map((oldId) => fetch(getFirebaseRecordUrl(oldId), { method: 'DELETE' }))
        );
      }

      const top = state.records[0];
      if (top) {
        const patchBody = {};
        if (top.source === 'bluetooth' && !top.refined && top.modo !== 'affinato' && !top.snapChecked) {
          const snapRes = await snapSpotToRoad(top.lat, top.lng, top.accuracy, top);
          top.snapChecked = snapRes.snapChecked;
          if (snapRes.snapped) {
            top.rawLat = snapRes.rawLat;
            top.rawLng = snapRes.rawLng;
            top.lat = snapRes.lat;
            top.lng = snapRes.lng;
            top.snappedMeters = snapRes.snappedMeters;
            Object.assign(patchBody, {
              lat: top.lat,
              lng: top.lng,
              rawLat: top.rawLat,
              rawLng: top.rawLng,
              snappedMeters: top.snappedMeters,
              snapChecked: true,
            });
          } else if (snapRes.snapChecked) {
            patchBody.snapChecked = true;
          }
        }

        if (!top.address) {
          const resolved = await reverseGeocodeItalian(top.lat, top.lng);
          if (resolved) {
            top.address = resolved;
            patchBody.address = resolved;
          }
        }

        if (Object.keys(patchBody).length > 0) {
          localStorage.setItem(STORAGE_KEYS.LAST_CACHE, JSON.stringify(state.records));
          renderUI(false);
          fetch(getFirebaseRecordUrl(top.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchBody),
          }).catch(() => {});
        }
      }
    } catch {
      $('syncStatusPill').textContent = 'Offline · cache locale';
      const cached = localStorage.getItem(STORAGE_KEYS.LAST_CACHE);
      if (cached && state.records.length === 0) {
        try {
          state.records = JSON.parse(cached);
          renderUI(panMap);
        } catch {
          // Ignore malformed cache
        }
      }
      showToast('Firebase offline: mostro ultima posizione salvata.');
    }
  }

  function showPostSaveWhisper(accuracyMeters) {
    const pill = $('transientHudPill');
    if (!pill) return;
    clearTimeout(showPostSaveWhisper._timer);
    state.transientMode = 'saved';
    $('transientHudText').textContent = `Salvato (±${Math.max(3, Math.round(accuracyMeters || 5))}m) · Aggiungi nota/ora`;
    $('transientProgressWrap').classList.add('hidden');
    pill.classList.remove('hidden');

    showPostSaveWhisper._timer = setTimeout(() => {
      if (state.transientMode === 'saved') {
        pill.classList.add('hidden');
        state.transientMode = null;
      }
    }, 4200);
  }

  async function saveNewParkingSpot({
    lat,
    lng,
    accuracy = null,
    source = 'manual',
    by = state.profile,
    note = '',
    refined = false,
    modo = '',
  }) {
    const normLat = parseCoordinate(lat, 'lat');
    const normLng = parseCoordinate(lng, 'lng');
    if (normLat === null || normLng === null) {
      showToast('Coordinate GPS non valide.');
      return;
    }

    const parsedAcc = parseAccuracy(accuracy) ?? (refined || modo === 'affinato' ? 3 : 8);
    const effectiveModo = refined || modo === 'affinato' ? 'affinato' : modo || source;

    $('btnParkHere').disabled = true;

    const snapRes = await snapSpotToRoad(normLat, normLng, parsedAcc, {
      refined: refined || effectiveModo === 'affinato',
      modo: effectiveModo,
    });

    const finalLat = snapRes.lat;
    const finalLng = snapRes.lng;
    const rawLat = snapRes.rawLat;
    const rawLng = snapRes.rawLng;
    const snappedMeters = snapRes.snappedMeters || 0;
    const resolvedBearing = resolveStreetBearing(finalLng, finalLat, state.jeepBearing || 72);

    if (state.mode === 'firebase') {
      try {
        const payload = {
          lat: finalLat,
          lng: finalLng,
          rawLat,
          rawLng,
          accuracy: parsedAcc,
          snappedMeters,
          snapChecked: Boolean(snapRes.snapChecked),
          modo: effectiveModo,
          refined: Boolean(refined || effectiveModo === 'affinato'),
          heading: Math.round(resolvedBearing),
          by,
          source,
          ts: { '.sv': 'timestamp' },
          clientTs: Date.now(),
          address: '',
          note,
        };
        const res = await fetch(getFirebaseCollectionUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await syncFromFirebase(true);
        triggerJeepFeedback('lock');
        showPostSaveWhisper(parsedAcc);
      } catch {
        showToast('Errore salvataggio Firebase. Verifica URL e chiave.');
      } finally {
        $('btnParkHere').disabled = false;
      }
      return;
    }

    const newRecord = normalizeParkingRecord(`demo-${Date.now()}`, {
      lat: finalLat,
      lng: finalLng,
      rawLat,
      rawLng,
      accuracy: parsedAcc,
      snappedMeters,
      snapChecked: Boolean(snapRes.snapChecked),
      modo: effectiveModo,
      refined: Boolean(refined || effectiveModo === 'affinato'),
      heading: Math.round(resolvedBearing),
      by,
      source,
      ts: Date.now(),
      address: snapRes.roadName || `Via ${finalLat.toFixed(4)}, ${finalLng.toFixed(4)}`,
      note,
    });
    state.records = [newRecord, ...state.records].slice(0, 20);
    persistDemoRecords();
    $('btnParkHere').disabled = false;
    renderUI(true);
    triggerJeepFeedback('lock');
    showPostSaveWhisper(parsedAcc);

    reverseGeocodeItalian(finalLat, finalLng).then((resolved) => {
      if (resolved && state.records[0] && state.records[0].id === newRecord.id) {
        state.records[0].address = resolved;
        persistDemoRecords();
        renderUI(false);
      }
    });
  }

  async function patchCurrentSpot(patchFields) {
    const current = state.records[0];
    if (!current) return;

    Object.assign(current, patchFields);
    if (state.mode === 'firebase') {
      try {
        const res = await fetch(getFirebaseRecordUrl(current.id), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchFields),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        localStorage.setItem(STORAGE_KEYS.LAST_CACHE, JSON.stringify(state.records));
        renderUI(false);
        showToast('Dettagli aggiornati!');
      } catch {
        showToast('Impossibile aggiornare su Firebase.');
      }
    } else {
      persistDemoRecords();
      renderUI(false);
      showToast('Dettagli salvati!');
    }
  }

  function persistDemoRecords() {
    try {
      localStorage.setItem(STORAGE_KEYS.DEMO_DATA, JSON.stringify(state.records));
    } catch {
      // Ignore storage quota errors
    }
  }

  // =========================================================================
  // Slide-Up Sheets & Minimalist UI Rendering
  // =========================================================================
  function openSpotSheet() {
    const current = state.records[0];
    if (!current) {
      showToast('Tocca P per salvare prima il parcheggio.');
      return;
    }

    $('inputNote').value = current.note || '';
    $('inputRemindReason').value = current.remindReason || '';
    if (current.remindAt) {
      const localIso = new Date(current.remindAt - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
      $('inputRemindAt').value = localIso;
    } else {
      $('inputRemindAt').value = '';
    }

    state.activeSheet = 'spot';
    $('menuSheet').classList.add('hidden');
    $('sheetScrim').classList.remove('hidden');
    $('spotDetailSheet').classList.remove('hidden');
  }

  function showMenuSubview(subviewName = null) {
    state.menuSubview = subviewName;
    const isRoot = !subviewName;
    $('menuViewRoot').classList.toggle('hidden', !isRoot);
    $('btnMenuBack').classList.toggle('hidden', isRoot);

    const titles = {
      History: 'Storico parcheggi',
      Share: 'Link per Alice',
      Bluetooth: 'Automazione Bluetooth',
      Settings: 'Database Firebase',
    };
    $('menuSheetTitle').textContent = isRoot ? 'Jeep Wrangler Sahara' : titles[subviewName] || 'Menu';

    ['History', 'Share', 'Bluetooth', 'Settings'].forEach((name) => {
      const el = $(`menuView${name}`);
      if (el) el.classList.toggle('hidden', name !== subviewName);
    });
  }

  function openMenuSheet(initialSubview = null) {
    showMenuSubview(initialSubview);
    state.activeSheet = 'menu';
    $('spotDetailSheet').classList.add('hidden');
    $('sheetScrim').classList.remove('hidden');
    $('menuSheet').classList.remove('hidden');
  }

  function closeAllSheets() {
    state.activeSheet = null;
    $('spotDetailSheet').classList.add('hidden');
    $('menuSheet').classList.add('hidden');
    $('sheetScrim').classList.add('hidden');
  }

  function updateProfileUI() {
    const isAlice = state.profile === 'Alice';
    const btn = $('btnProfileSwitch');
    btn.setAttribute('data-driver', state.profile);
    $('profileLetter').textContent = isAlice ? 'A' : 'F';
    btn.setAttribute(
      'aria-label',
      isAlice
        ? 'Profilo attivo Alice: tocca per passare a Federico'
        : 'Profilo attivo Federico: tocca per passare ad Alice'
    );
  }

  function applyAudioUI() {
    $('menuAudioValue').textContent = state.soundEnabled ? 'ON' : 'OFF';
  }

  function applyTheme(theme) {
    const prevTheme = state.theme;
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    $('menuThemeValue').textContent = state.theme === 'dark' ? 'Notte' : 'Giorno';
    $('metaThemeColor').setAttribute('content', state.theme === 'dark' ? '#07090D' : '#ECE7DD');

    if (jeep3d) {
      jeep3d.setDaylight(state.theme === 'light');
    }

    if (map && prevTheme !== state.theme) {
      mapStyleReady = false;
      const nextStyle = navigator.onLine === false
        ? buildOfflineFallbackStyle(state.theme)
        : MAP_STYLE_URLS[state.theme];
      map.setStyle(nextStyle, { diff: false });
    }
  }

  function renderCapsuleMetaLine(current) {
    const metaEl = $('spotMetaLine');
    metaEl.textContent = '';

    if (!current) {
      metaEl.textContent = `${state.profile} · Tocca P per salvare`;
      return;
    }

    let walkPart = formatRelativeTime(current.ts).split('·')[0].trim();
    if (state.userCoords) {
      const meters = haversineMeters(state.userCoords.lat, state.userCoords.lng, current.lat, current.lng);
      const mins = computeWalkingMinutes(meters);
      walkPart = `${mins} min`;
      $('menuUserDistLabel').textContent = `${Math.round(meters)} m`;
    } else {
      $('menuUserDistLabel').textContent = 'Attiva';
    }

    metaEl.appendChild(document.createTextNode(`${current.by} · ${walkPart}`));

    if (current.remindAt) {
      const rem = formatReminderStatus(current.remindAt);
      metaEl.appendChild(document.createTextNode(' · '));
      const remSpan = document.createElement('span');
      remSpan.className = `meta-rem-${rem.level}`;
      remSpan.textContent = `\u23F0 ${rem.hhmm}`;
      metaEl.appendChild(remSpan);
    }

    if (current.note) {
      metaEl.appendChild(document.createTextNode(' · \uD83D\uDCDD'));
    }
  }

  function renderReminderBanner() {
    const banner = $('reminderBanner');
    const current = state.records[0];
    renderCapsuleMetaLine(current);

    if (!current || !current.remindAt) {
      banner.classList.add('hidden');
      return;
    }

    const status = formatReminderStatus(current.remindAt);
    banner.classList.remove('hidden', 'is-safe', 'is-warn', 'is-urgent');
    banner.classList.add(`is-${status.level}`);
    $('reminderCountdown').textContent = status.countdown;
    const reason = current.remindReason || 'Promemoria spostamento';
    $('reminderReasonText').textContent = `${reason} · ${status.deadline}`;
  }

  function renderHistoryList() {
    const listEl = $('historyList');
    const previous = state.records.slice(1, 11);
    $('historyCountBadge').textContent = String(previous.length);

    if (previous.length === 0) {
      listEl.innerHTML = '<li class="history-empty">I parcheggi precedenti di Federico e Alice compariranno qui.</li>';
      return;
    }

    listEl.innerHTML = '';
    previous.forEach((rec) => {
      const li = document.createElement('li');
      li.className = 'history-item';

      const info = document.createElement('div');
      info.className = 'history-info';

      const top = document.createElement('div');
      top.className = 'history-top';
      const who = document.createElement('span');
      who.className = 'history-who';
      who.textContent = rec.by;
      const meta = document.createElement('span');
      meta.textContent = `· ${rec.source === 'bluetooth' ? 'Bluetooth' : 'Manuale'} · ${formatRelativeTime(rec.ts)}`;
      top.append(who, meta);

      const addr = document.createElement('p');
      addr.className = 'history-addr';
      addr.textContent = shortenStreetAddress(rec.address, rec.lat, rec.lng);

      info.append(top, addr);
      if (rec.note) {
        const note = document.createElement('p');
        note.className = 'history-note';
        note.textContent = rec.note;
        info.appendChild(note);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-focus-btn';
      btn.textContent = 'Vedi';
      btn.addEventListener('click', () => {
        closeAllSheets();
        if (!map) return;
        map.flyTo({
          center: [rec.lng, rec.lat],
          zoom: 17.8,
          pitch: 58,
          bearing: -20,
          duration: 950,
          essential: true,
        });
        showToast(`${rec.by} · ${shortenStreetAddress(rec.address, rec.lat, rec.lng)}`);
      });

      li.append(info, btn);
      listEl.appendChild(li);
    });
  }

  function renderShareAndBluetoothTools() {
    const hasRealConfig = state.mode === 'firebase' && state.config.dbUrl && state.config.roomKey;
    const sampleDbUrl = hasRealConfig
      ? state.config.dbUrl
      : 'https://jeep-fede-alice-default-rtdb.europe-west1.firebasedatabase.app';
    const sampleKey = hasRealConfig ? state.config.roomKey : 'jeep-sahara-esempio1234';

    const baseAppUrl = `${window.location.origin}${window.location.pathname}`;
    const token = encodeMagicConfig(
      hasRealConfig ? state.config : { dbUrl: sampleDbUrl, roomKey: sampleKey },
      'Alice'
    );
    $('magicLinkOutput').value = `${baseAppUrl}#cfg=${token}`;

    const postEndpoint = `${sampleDbUrl}/stanze/${encodeURIComponent(sampleKey)}/parcheggi.json`;
    $('btEndpointOutput').value = postEndpoint;

    const isIos = state.btOsTab === 'ios';
    $('btnBtAlice').classList.toggle('is-active', isIos);
    $('btnBtFederico').classList.toggle('is-active', !isIos);
    $('btStepsIos').classList.toggle('hidden', !isIos);
    $('btStepsAndroid').classList.toggle('hidden', isIos);

    if (isIos) {
      $('btPayloadOutput').value = JSON.stringify(
        {
          lat: '[Latitudine Posizione Attuale]',
          lng: '[Longitudine Posizione Attuale]',
          acc: '[Precisione Posizione Attuale]',
          by: 'Alice',
          source: 'bluetooth',
          ts: { '.sv': 'timestamp' },
        },
        null,
        2
      );
    } else {
      $('btPayloadOutput').value = JSON.stringify(
        {
          lat: '[last_loc_lat]',
          lng: '[last_loc_long]',
          acc: '[last_loc_accuracy_horizontal]',
          by: 'Federico',
          source: 'bluetooth',
          ts: { '.sv': 'timestamp' },
        },
        null,
        2
      );
    }

    $('settingsDbUrl').value = state.config.dbUrl || '';
    $('settingsRoomKey').value = state.config.roomKey || generateRandomRoomKey();
  }

  function renderUI(panMap = false) {
    updateProfileUI();
    applyAudioUI();

    const isDemo = state.mode === 'demo';
    $('demoStatusDot').classList.toggle('hidden', !isDemo);
    $('menuFirebaseState').textContent = isDemo ? 'Demo' : 'Attivo';
    if (isDemo) {
      $('syncStatusPill').textContent = 'Demo 3D attiva';
    }

    const current = state.records[0];
    if (!current) {
      $('spotAddressHeading').textContent = 'Nessun parcheggio salvato';
      $('detailSheetTitle').textContent = 'Jeep Wrangler Sahara';
      $('detailTelemetryLine').textContent = 'Tocca P nella capsula per registrare la sosta';
      renderReminderBanner();
      renderHistoryList();
      renderShareAndBluetoothTools();
      return;
    }

    const shortStreet = shortenStreetAddress(current.address, current.lat, current.lng);
    $('spotAddressHeading').textContent = shortStreet;
    $('detailSheetTitle').textContent = current.address || shortStreet;
    $('detailTelemetryLine').textContent =
      `Lasciata da ${current.by} (${formatRelativeTime(current.ts)}) · ${formatGnssTelemetryBadge(current)}`;

    const googleWalkUrl = `https://www.google.com/maps/dir/?api=1&destination=${current.lat},${current.lng}&travelmode=walking`;
    const appleWalkUrl = `https://maps.apple.com/?daddr=${current.lat},${current.lng}&dirflg=w`;

    $('btnNavigatePrimary').href = isAppleMobileDevice() ? appleWalkUrl : googleWalkUrl;
    $('btnNavigateApple').href = appleWalkUrl;

    renderReminderBanner();
    renderHistoryList();
    renderShareAndBluetoothTools();
    renderMapState(panMap);
  }

  function activateDemoMode(resetRecords = false) {
    state.mode = 'demo';
    let stored = null;
    if (!resetRecords) {
      try {
        stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.DEMO_DATA) || 'null');
      } catch {
        stored = null;
      }
    }
    state.records = Array.isArray(stored) && stored.length > 0 ? stored : buildDemoRecords();
    persistDemoRecords();

    // Realistic pedestrian origin in Piazza San Francesco / Malpighi (~195m / 3 min walk along Via Sant'Isaia)
    if (!state.userCoords) {
      state.userCoords = { lat: 44.49462, lng: 11.33495 };
    }
    renderUI(true);
  }

  function setRefineMode(enabled) {
    const current = state.records[0];
    if (enabled && !current) {
      showToast('Salva prima un parcheggio.');
      return;
    }
    closeAllSheets();
    state.isRefining = enabled;
    $('refineBar').classList.toggle('hidden', !enabled);
    if (enabled && current) {
      state.refineDraftCoords = { lat: current.lat, lng: current.lng };
      $('refineCoordsPreview').textContent = 'Tocca il punto esatto sulla via';
      if (map) {
        map.flyTo({
          center: [current.lng, current.lat],
          zoom: 18.35,
          pitch: 42,
          duration: 750,
          essential: true,
        });
      }
    } else {
      state.refineDraftCoords = null;
    }
    renderMapState(false);
  }

  function requestLiveUserLocation(andCenter = false) {
    if (!navigator.geolocation) {
      showToast('Geolocalizzazione non supportata.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.userCoords = {
          lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
          lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
        };
        renderUI(false);
        if (andCenter && map) {
          closeAllSheets();
          map.flyTo({
            center: [state.userCoords.lng, state.userCoords.lat],
            zoom: 17.4,
            pitch: 54,
            duration: 850,
            essential: true,
          });
        }
      },
      () => {
        if (andCenter) {
          closeAllSheets();
          if (state.mode === 'demo' && state.userCoords && map) {
            map.flyTo({
              center: [state.userCoords.lng, state.userCoords.lat],
              zoom: 17.4,
              pitch: 54,
              duration: 850,
              essential: true,
            });
            showToast('Posizione Demo attiva (Piazza Malpighi).');
          } else {
            showToast('Consenti il GPS per calcolare i minuti a piedi.');
          }
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 20000 }
    );
  }

  // =========================================================================
  // Clean AMOLED Precision Finding ("Radar Bussola" — Pure Icon Controls)
  // =========================================================================
  function buildRadarDialTicks() {
    const group = $('radarDialTicks');
    if (!group || group.childNodes.length > 0) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (let deg = 0; deg < 360; deg += 5) {
      const isCardinal = deg % 90 === 0;
      const isMajor = deg % 30 === 0;
      const rad = ((deg - 90) * Math.PI) / 180;
      const rOuter = 144;
      const rInner = isCardinal ? 131 : isMajor ? 135 : 139.5;
      const x1 = 160 + rInner * Math.cos(rad);
      const y1 = 160 + rInner * Math.sin(rad);
      const x2 = 160 + rOuter * Math.cos(rad);
      const y2 = 160 + rOuter * Math.sin(rad);

      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', x1.toFixed(2));
      line.setAttribute('y1', y1.toFixed(2));
      line.setAttribute('x2', x2.toFixed(2));
      line.setAttribute('y2', y2.toFixed(2));
      line.setAttribute(
        'stroke',
        deg === 0
          ? '#FF5500'
          : isCardinal
            ? 'rgba(248, 250, 252, 0.78)'
            : isMajor
              ? 'rgba(248, 250, 252, 0.42)'
              : 'rgba(248, 250, 252, 0.16)'
      );
      line.setAttribute('stroke-width', isCardinal ? '2.2' : isMajor ? '1.4' : '1');
      line.setAttribute('stroke-linecap', 'round');
      group.appendChild(line);
    }
  }

  function isIosCompassPermissionRequired() {
    return (
      isAppleMobileDevice() &&
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission === 'function'
    );
  }

  function setRadarSimDrawerOpen(open) {
    state.radarSimDrawerOpen = Boolean(open);
    $('radarSimBox').classList.toggle('hidden', !state.radarSimDrawerOpen);
    $('btnToggleRadarSim').setAttribute('aria-expanded', String(state.radarSimDrawerOpen));
  }

  function handleDeviceOrientation(ev) {
    let heading = null;
    if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
      heading = ev.webkitCompassHeading;
    } else if (ev.alpha !== null && typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
      heading = (360 - ev.alpha) % 360;
    }

    if (heading === null) return;
    state.radarUsingHardware = true;
    state.deviceHeading = ((heading % 360) + 360) % 360;
    setRadarSimDrawerOpen(false);
    $('btnToggleRadarSim').classList.add('hidden');
  }

  function attachCompassListeners() {
    if ('ondeviceorientationabsolute' in window) {
      window.addEventListener('deviceorientationabsolute', handleDeviceOrientation, true);
    }
    window.addEventListener('deviceorientation', handleDeviceOrientation, true);
  }

  function detachCompassListeners() {
    if ('ondeviceorientationabsolute' in window) {
      window.removeEventListener('deviceorientationabsolute', handleDeviceOrientation, true);
    }
    window.removeEventListener('deviceorientation', handleDeviceOrientation, true);
  }

  async function requestIosCompassPermission() {
    if (!isIosCompassPermissionRequired()) return;
    try {
      const response = await window.DeviceOrientationEvent.requestPermission();
      if (response === 'granted') {
        state.iosPermissionGranted = true;
        $('btnRadarIosPerm').classList.add('hidden');
        attachCompassListeners();
      } else {
        showToast('Permesso bussola negato.');
      }
    } catch {
      showToast('Tocca di nuovo per autorizzare la bussola.');
    }
  }

  function renderRadarFrame(timestamp) {
    if (!state.radarOpen) return;

    const current = state.records[0];
    if (!current) return;

    const origin = state.userCoords || { lat: 44.49368, lng: 11.33522 };
    const realDist = haversineMeters(origin.lat, origin.lng, current.lat, current.lng);
    const targetAzimuth = computeBearingDegrees(origin.lat, origin.lng, current.lat, current.lng);

    const effectiveDistance = state.radarUsingHardware
      ? realDist
      : state.simDistance !== null
        ? state.simDistance
        : realDist;

    const microSway = state.radarUsingHardware ? 0 : Math.sin((timestamp || 0) / 850) * 1.05;
    const rawHeading = state.radarUsingHardware
      ? state.deviceHeading
      : (state.simHeading + microSway + 360) % 360;

    const headingStep = shortestAngleDelta(state.displayHeading % 360, rawHeading);
    state.displayHeading += headingStep * 0.22;

    const relAngle = shortestAngleDelta(rawHeading, targetAzimuth);
    const arrowStep = shortestAngleDelta(state.displayArrowAngle % 360, relAngle);
    state.displayArrowAngle += arrowStep * 0.24;

    const guidance = describeRadarGuidance(relAngle, effectiveDistance, targetAzimuth);
    const overlay = $('radarOverlay');
    overlay.setAttribute('data-proximity', guidance.proximity);
    overlay.classList.toggle('is-aligned', guidance.isAligned);

    $('radarCompassDial').setAttribute(
      'transform',
      `rotate(${(-state.displayHeading).toFixed(2)} 160 160)`
    );
    $('radarTargetPip').setAttribute(
      'transform',
      `rotate(${targetAzimuth.toFixed(2)} 160 160)`
    );

    const isHere = guidance.proximity === 'here';
    $('radarArrowGroup').classList.toggle('hidden', isHere);
    $('radarHereBadge').classList.toggle('hidden', !isHere);
    if (!isHere) {
      $('radarArrowGroup').setAttribute(
        'transform',
        `rotate(${state.displayArrowAngle.toFixed(2)} 160 160)`
      );
    }

    $('radarDistanceValue').textContent = guidance.distanceLabel;
    $('radarDirectionText').textContent = guidance.directionText;
    $('radarStepsText').textContent = isHere
      ? 'Sei davanti alla Jeep'
      : `~${guidance.steps} passi · ${guidance.minutes} min`;
    $('radarAccuracyText').textContent = `±${Math.max(3, Math.round(current.accuracy || 7))} m`;
    $('radarSpotAddress').textContent = shortenStreetAddress(current.address, current.lat, current.lng);

    if (isHere && !state.radarArrivedLatched) {
      state.radarArrivedLatched = true;
      triggerJeepFeedback('arrived');
    } else if (!isHere && effectiveDistance > 13) {
      state.radarArrivedLatched = false;
    }

    state.radarRafId = window.requestAnimationFrame(renderRadarFrame);
  }

  function openRadarOverlay() {
    const current = state.records[0];
    if (!current) {
      showToast('Salva prima la posizione della Jeep.');
      return;
    }

    closeAllSheets();
    buildRadarDialTicks();
    state.radarOpen = true;
    state.radarArrivedLatched = false;

    const origin = state.userCoords || { lat: 44.49368, lng: 11.33522 };
    const initialDist = Math.round(haversineMeters(origin.lat, origin.lng, current.lat, current.lng));
    const initialAzimuth = computeBearingDegrees(origin.lat, origin.lng, current.lat, current.lng);

    const startHeading = Math.round((initialAzimuth - 16 + 360) % 360);
    state.simHeading = startHeading;
    state.displayHeading = startHeading;
    state.displayArrowAngle = 16;
    state.simDistance = Math.min(350, Math.max(4, initialDist));

    $('simHeadingRange').value = String(startHeading);
    $('simHeadingOut').textContent = `${String(startHeading).padStart(3, '0')}°`;
    $('simDistanceRange').max = String(Math.max(250, Math.min(600, initialDist + 60)));
    $('simDistanceRange').value = String(state.simDistance);
    $('simDistanceOut').textContent = `${state.simDistance} m`;

    // Conceal simulator drawer by default for a 100% native AirTag / Watch Ultra look!
    setRadarSimDrawerOpen(false);
    $('btnToggleRadarSim').classList.toggle('hidden', state.radarUsingHardware);

    const needsIosBtn = isIosCompassPermissionRequired() && !state.iosPermissionGranted;
    $('btnRadarIosPerm').classList.toggle('hidden', !needsIosBtn);
    if (!needsIosBtn) {
      attachCompassListeners();
    }

    if (navigator.geolocation && state.radarWatchId === null) {
      try {
        state.radarWatchId = navigator.geolocation.watchPosition(
          (pos) => {
            state.userCoords = {
              lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
              lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
            };
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
        );
      } catch {
        // Ignore watchPosition errors in restricted contexts
      }
    }

    $('radarOverlay').classList.remove('hidden');
    cancelAnimationFrame(state.radarRafId);
    state.radarRafId = window.requestAnimationFrame(renderRadarFrame);
  }

  function closeRadarOverlay() {
    if (!state.radarOpen) return;
    state.radarOpen = false;
    cancelAnimationFrame(state.radarRafId);
    detachCompassListeners();
    if (state.radarWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(state.radarWatchId);
      state.radarWatchId = null;
    }
    $('radarOverlay').classList.add('hidden');
  }

  function bindEvents() {
    // 1. Top-Left Single-Letter Profile Orb (F <-> A)
    $('btnProfileSwitch').addEventListener('click', () => {
      state.profile = state.profile === 'Federico' ? 'Alice' : 'Federico';
      localStorage.setItem(STORAGE_KEYS.PROFILE, state.profile);
      state.btOsTab = state.profile === 'Alice' ? 'ios' : 'android';
      renderUI(false);
      showToast(`Profilo: ${state.profile}`, 1600);
    });

    // 2. Top-Right Menu Orb & Bottom Capsule Spot Detail Trigger
    $('btnOpenMenu').addEventListener('click', () => {
      if (state.activeSheet === 'menu') {
        closeAllSheets();
      } else {
        openMenuSheet(null);
      }
    });

    $('btnOpenSpotSheet').addEventListener('click', openSpotSheet);
    $('btnCloseSpotSheet').addEventListener('click', closeAllSheets);
    $('btnCloseMenu').addEventListener('click', closeAllSheets);
    $('sheetScrim').addEventListener('click', closeAllSheets);

    $('btnMenuBack').addEventListener('click', () => {
      showMenuSubview(null);
    });

    document.querySelectorAll('[data-openview]').forEach((row) => {
      row.addEventListener('click', () => {
        showMenuSubview(row.getAttribute('data-openview'));
      });
    });

    // 3. Right-Edge 40x40 Micro-Orbs (3D Wrangler Orbit Toggle & Radar Bussola)
    $('btnOrbitJeep').addEventListener('click', () => {
      flyToJeep(!state.isCloseUpOrbit);
    });

    $('btnOpenRadar').addEventListener('click', openRadarOverlay);
    $('btnCloseRadar').addEventListener('click', closeRadarOverlay);
    $('btnRadarIosPerm').addEventListener('click', requestIosCompassPermission);

    $('btnRadarChirp').addEventListener('click', () => {
      if (!state.soundEnabled) {
        state.soundEnabled = true;
        localStorage.setItem(STORAGE_KEYS.AUDIO, 'on');
        applyAudioUI();
      }
      triggerJeepFeedback('lock');
    });

    $('btnToggleRadarSim').addEventListener('click', () => {
      setRadarSimDrawerOpen(!state.radarSimDrawerOpen);
    });

    $('simHeadingRange').addEventListener('input', (ev) => {
      state.simHeading = Number(ev.target.value) || 0;
      $('simHeadingOut').textContent = `${String(Math.round(state.simHeading)).padStart(3, '0')}°`;
    });

    $('simDistanceRange').addEventListener('input', (ev) => {
      state.simDistance = Number(ev.target.value);
      $('simDistanceOut').textContent = `${Math.round(state.simDistance)} m`;
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (state.radarOpen) closeRadarOverlay();
        else if (state.activeSheet) closeAllSheets();
        else if (state.isRefining) setRefineMode(false);
      }
    });

    // 4. Transient Whisper Pill (tap post-save pill to immediately add note/reminder!)
    $('transientHudPill').addEventListener('click', () => {
      if (state.transientMode === 'saved') {
        $('transientHudPill').classList.add('hidden');
        state.transientMode = null;
        openSpotSheet();
      }
    });

    // 5. Menu Quick Actions (Refine, Locate GPS, Theme, Audio, Firebase)
    $('btnMenuRefine').addEventListener('click', () => {
      setRefineMode(true);
    });

    $('btnMenuLocateMe').addEventListener('click', () => {
      requestLiveUserLocation(true);
    });

    $('btnThemeToggle').addEventListener('click', () => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(STORAGE_KEYS.THEME, next);
      applyTheme(next);
    });

    $('btnAudioToggle').addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      localStorage.setItem(STORAGE_KEYS.AUDIO, state.soundEnabled ? 'on' : 'off');
      applyAudioUI();
      if (state.soundEnabled) triggerJeepFeedback('lock');
    });

    $('btnCancelRefine').addEventListener('click', () => {
      setRefineMode(false);
    });

    $('btnSaveRefine').addEventListener('click', async () => {
      if (!state.refineDraftCoords) {
        setRefineMode(false);
        return;
      }
      const { lat, lng } = state.refineDraftCoords;
      const newHeading = Math.round(resolveStreetBearing(lng, lat, state.jeepBearing || 72));
      setRefineMode(false);
      const resolved = await reverseGeocodeItalian(lat, lng);
      await patchCurrentSpot({
        lat,
        lng,
        rawLat: lat,
        rawLng: lng,
        accuracy: 3,
        snappedMeters: 0,
        snapChecked: true,
        modo: 'affinato',
        refined: true,
        heading: newHeading,
        ...(resolved ? { address: resolved } : {}),
      });
      renderMapState(true);
      triggerJeepFeedback('lock');
    });

    // 6. Multi-Sample GNSS Burst Lock + Capsule P Button
    function setGnssHudVisible(visible, text = 'Aggancio GPS L1/L5…', progress = 0.15) {
      const pill = $('transientHudPill');
      if (!pill) return;
      clearTimeout(showPostSaveWhisper._timer);
      if (visible) {
        state.transientMode = 'gnss';
        $('transientHudText').textContent = text;
        $('transientProgressWrap').classList.remove('hidden');
        const clamped = Math.max(0.08, Math.min(1, progress));
        $('gnssProgressFill').style.transform = `scaleX(${clamped.toFixed(3)})`;
        pill.classList.remove('hidden');
      } else if (state.transientMode === 'gnss') {
        pill.classList.add('hidden');
        state.transientMode = null;
      }
    }

    function acquireGnssBurst({ maxWaitMs = 5500, geolocationImpl = navigator.geolocation } = {}) {
      return new Promise((resolve, reject) => {
        if (!geolocationImpl || typeof geolocationImpl.watchPosition !== 'function') {
          reject(new Error('NO_GEOLOCATION'));
          return;
        }

        const samples = [];
        const startedAt = Date.now();
        let settled = false;
        let watchId = null;
        let tickTimer = null;
        let endTimer = null;

        const finish = (err) => {
          if (settled) return;
          settled = true;
          if (watchId !== null) {
            try {
              geolocationImpl.clearWatch(watchId);
            } catch {
              // Ignore clearWatch errors
            }
          }
          if (tickTimer) clearInterval(tickTimer);
          if (endTimer) clearTimeout(endTimer);

          if (samples.length > 0) {
            const fused = fuseGnssSamples(samples);
            setGnssHudVisible(true, `Fix GPS ±${fused.initialAccuracy}m → ±${fused.accuracy}m`, 1);
            setTimeout(() => setGnssHudVisible(false), 260);
            resolve(fused);
          } else {
            setGnssHudVisible(false);
            reject(err || new Error('TIMEOUT_NO_FIX'));
          }
        };

        setGnssHudVisible(true, 'Aggancio satelliti L1/L5…', 0.12);

        tickTimer = setInterval(() => {
          if (settled) return;
          const elapsed = Date.now() - startedAt;
          const ratio = Math.min(0.95, elapsed / maxWaitMs);
          if (samples.length > 0) {
            const liveFused = fuseGnssSamples(samples);
            setGnssHudVisible(
              true,
              `GPS L1/L5 · ±${liveFused.initialAccuracy}m → ±${liveFused.accuracy}m`,
              Math.max(ratio, 0.25)
            );
          } else {
            setGnssHudVisible(true, 'Aggancio satelliti L1/L5…', Math.max(0.12, ratio));
          }
        }, 160);

        endTimer = setTimeout(() => finish(null), maxWaitMs);

        watchId = geolocationImpl.watchPosition(
          (pos) => {
            if (settled || !pos || !pos.coords) return;
            const acc = parseAccuracy(pos.coords.accuracy) ?? 18;
            samples.push({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: acc,
              ts: pos.timestamp || Date.now(),
            });

            const liveFused = fuseGnssSamples(samples);
            const elapsed = Date.now() - startedAt;
            setGnssHudVisible(
              true,
              `GPS L1/L5 · ±${liveFused.initialAccuracy}m → ±${liveFused.accuracy}m`,
              Math.min(0.96, Math.max(elapsed / maxWaitMs, samples.length * 0.26))
            );

            if (samples.length >= 3) {
              const s1 = samples[samples.length - 3];
              const s2 = samples[samples.length - 2];
              const s3 = samples[samples.length - 1];
              const allTight = s1.accuracy <= 6 && s2.accuracy <= 6 && s3.accuracy <= 6;
              const coherent =
                haversineMeters(s1.lat, s1.lng, s2.lat, s2.lng) <= 8 &&
                haversineMeters(s2.lat, s2.lng, s3.lat, s3.lng) <= 8;
              if (allTight && coherent) {
                finish(null);
              }
            }
          },
          (err) => {
            if (samples.length === 0 && err && err.code === 1) {
              finish(err);
            }
          },
          { enableHighAccuracy: true, maximumAge: 0, timeout: maxWaitMs }
        );
      });
    }

    state._acquireGnssBurst = acquireGnssBurst;

    $('btnParkHere').addEventListener('click', async () => {
      if (!navigator.geolocation && state.mode !== 'demo') {
        showToast('GPS non disponibile.');
        return;
      }
      $('btnParkHere').disabled = true;

      try {
        const fused = await acquireGnssBurst({ maxWaitMs: 5500 });
        state.userCoords = { lat: fused.lat, lng: fused.lng };
        await saveNewParkingSpot({
          lat: fused.lat,
          lng: fused.lng,
          accuracy: fused.accuracy,
          source: 'manual',
          by: state.profile,
        });
      } catch {
        setGnssHudVisible(false);
        if (state.mode === 'demo' && map) {
          const c = map.getCenter();
          const demoSamples = [
            { lat: c.lat + 0.00018, lng: c.lng - 0.00016, accuracy: 22 },
            { lat: c.lat + 0.00003, lng: c.lng - 0.00002, accuracy: 9 },
            { lat: c.lat + 0.00055, lng: c.lng + 0.00048, accuracy: 34 },
            { lat: c.lat + 0.00001, lng: c.lng + 0.00001, accuracy: 5.2 },
            { lat: c.lat, lng: c.lng, accuracy: 4.5 },
          ];
          const fusedDemo = fuseGnssSamples(demoSamples);
          await saveNewParkingSpot({
            lat: fusedDemo.lat,
            lng: fusedDemo.lng,
            accuracy: fusedDemo.accuracy,
            source: 'manual',
            by: state.profile,
          });
        } else {
          $('btnParkHere').disabled = false;
          showToast('Attiva il permesso GPS o affina il punto dal menu.');
        }
      }
    });

    // 7. Spot Detail Sheet Form (Note, Reminder & .ics Alarm)
    document.querySelectorAll('[data-reason]').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('inputRemindReason').value = chip.getAttribute('data-reason') || '';
      });
    });

    document.querySelectorAll('[data-quicktime]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const mode = chip.getAttribute('data-quicktime');
        if (mode === 'clear') {
          $('inputRemindAt').value = '';
          return;
        }
        const target = new Date();
        if (mode === '1h') target.setHours(target.getHours() + 1);
        if (mode === '2h') target.setHours(target.getHours() + 2);
        if (mode === 'tomorrow8') {
          target.setDate(target.getDate() + 1);
          target.setHours(8, 0, 0, 0);
        }
        const localIso = new Date(target.getTime() - target.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16);
        $('inputRemindAt').value = localIso;
      });
    });

    $('noteReminderForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const note = $('inputNote').value.trim();
      const remindVal = $('inputRemindAt').value;
      const remindReason = $('inputRemindReason').value.trim();
      const remindAt = remindVal ? new Date(remindVal).getTime() : null;

      closeAllSheets();
      await patchCurrentSpot({
        note,
        remindAt: Number.isFinite(remindAt) ? remindAt : null,
        remindReason: remindAt ? remindReason : '',
      });
    });

    $('btnDownloadIcs').addEventListener('click', () => {
      const current = state.records[0];
      if (!current || !current.remindAt) return;
      const ics = generateIcsContent(current);
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'spostare-jeep-wrangler-sahara.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('Sveglia calendario (.ics) pronta!');
    });

    $('btnClearReminder').addEventListener('click', () => {
      patchCurrentSpot({ remindAt: null, remindReason: '' });
    });

    // 8. Share Magic Link, Bluetooth Configurator & Firebase Settings
    $('btnCopyMagicLink').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('magicLinkOutput').value);
        showToast('Link per Alice copiato!');
      } catch {
        $('magicLinkOutput').select();
      }
    });

    $('btnNativeShareAlice').addEventListener('click', async () => {
      const url = $('magicLinkOutput').value;
      if (navigator.share) {
        try {
          await navigator.share({
            title: "Dov'è la Jeep? · Collegamento per Alice",
            text: 'Ciao Alice! Apri questo link su Safari e aggiungilo alla schermata Home per vedere sempre dove abbiamo parcheggiato la Jeep Wrangler Sahara arancione:',
            url,
          });
          return;
        } catch {
          // Fallback to clipboard
        }
      }
      await navigator.clipboard.writeText(url).catch(() => {});
      showToast('Link copiato! Incollalo su WhatsApp ad Alice.');
    });

    ['btnBtAlice', 'btnBtFederico'].forEach((id) => {
      $(id).addEventListener('click', () => {
        state.btOsTab = $(id).getAttribute('data-btos');
        renderShareAndBluetoothTools();
      });
    });

    document.querySelectorAll('[data-copytarget]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = $(btn.getAttribute('data-copytarget'));
        if (!target) return;
        try {
          await navigator.clipboard.writeText(target.value);
          showToast('Copiato negli appunti!');
        } catch {
          target.select();
        }
      });
    });

    $('btnSimulateBluetooth').addEventListener('click', async () => {
      const isIos = state.btOsTab === 'ios';
      const base = state.records[0] || { lat: 44.49442, lng: 11.33695 };
      const jitterLat = (base.lat + (Math.random() - 0.5) * 0.0014).toFixed(6);
      const jitterLng = (base.lng + (Math.random() - 0.5) * 0.0014).toFixed(6);
      const simulatedRawLat = isIos ? jitterLat.replace('.', ',') : jitterLat;
      const simulatedRawLng = isIos ? jitterLng.replace('.', ',') : jitterLng;
      const simulatedAcc = isIos ? '6,4' : 5.8;

      closeAllSheets();
      await saveNewParkingSpot({
        lat: simulatedRawLat,
        lng: simulatedRawLng,
        accuracy: simulatedAcc,
        source: 'bluetooth',
        by: isIos ? 'Alice' : 'Federico',
        note: isIos ? 'Parcheggio Bluetooth iPhone (virgola IT)' : 'Parcheggio Bluetooth Android',
      });
    });

    $('btnGenerateSettingsKey').addEventListener('click', () => {
      $('settingsRoomKey').value = generateRandomRoomKey();
    });

    $('settingsForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const dbUrl = normalizeDbUrl($('settingsDbUrl').value);
      const roomKey = sanitizeRoomKey($('settingsRoomKey').value);
      if (!dbUrl || (!dbUrl.includes('firebasedatabase.app') && !dbUrl.includes('firebaseio.com'))) {
        showToast('Inserisci un URL Firebase Realtime Database valido.');
        return;
      }
      if (roomKey.length < 12) {
        showToast('La chiave segreta deve avere almeno 12 caratteri.');
        return;
      }
      state.config = { dbUrl, roomKey };
      state.mode = 'firebase';
      localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(state.config));
      closeAllSheets();
      renderUI(true);
      syncFromFirebase(true);
      showToast('Firebase collegato! Condividi il link con Alice.');
    });

    $('btnSwitchToDemo').addEventListener('click', () => {
      closeAllSheets();
      activateDemoMode(true);
      showToast('Demo 3D ripristinata.');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.mode === 'firebase') {
        syncFromFirebase(false);
      }
    });
  }

  function bootstrap() {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME);
    applyTheme(savedTheme === 'light' ? 'light' : 'dark');
    applyAudioUI();

    initMap();
    bindEvents();

    // 1. Magic Link (#cfg=...) 1-click setup for Alice's iPhone
    const hash = window.location.hash || '';
    if (hash.startsWith('#cfg=')) {
      const decoded = decodeMagicConfig(hash.slice(5));
      if (decoded) {
        state.config = { dbUrl: decoded.dbUrl, roomKey: decoded.roomKey };
        state.profile = decoded.profile;
        state.btOsTab = decoded.profile === 'Alice' ? 'ios' : 'android';
        state.mode = 'firebase';
        localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(state.config));
        localStorage.setItem(STORAGE_KEYS.PROFILE, state.profile);
        history.replaceState(null, '', window.location.pathname + window.location.search);
        showToast(`Ciao ${state.profile}! Jeep Wrangler Sahara collegata.`);
      }
    }

    const params = new URLSearchParams(window.location.search);
    const forceDemo = params.get('demo') === '1';

    if (!forceDemo && state.mode !== 'firebase') {
      try {
        const savedCfg = JSON.parse(localStorage.getItem(STORAGE_KEYS.CONFIG) || 'null');
        if (savedCfg && savedCfg.dbUrl && savedCfg.roomKey && savedCfg.roomKey.length >= 12) {
          state.config = savedCfg;
          state.mode = 'firebase';
        }
      } catch {
        // Ignore malformed local config
      }
    }

    if (forceDemo || state.mode !== 'firebase') {
      activateDemoMode(false);
    } else {
      const cached = localStorage.getItem(STORAGE_KEYS.LAST_CACHE);
      if (cached) {
        try {
          state.records = JSON.parse(cached);
        } catch {
          state.records = [];
        }
      }
      renderUI(true);
      syncFromFirebase(true);
      requestLiveUserLocation(false);
    }

    const shortcutAction = params.get('action');
    if (shortcutAction === 'park') {
      setTimeout(() => $('btnParkHere').click(), 350);
    } else if (shortcutAction === 'radar') {
      setTimeout(() => openRadarOverlay(), 280);
    } else if (shortcutAction === 'navigate' && state.records[0]) {
      const top = state.records[0];
      window.location.href = isAppleMobileDevice()
        ? `https://maps.apple.com/?daddr=${top.lat},${top.lng}&dirflg=w`
        : `https://www.google.com/maps/dir/?api=1&destination=${top.lat},${top.lng}&travelmode=walking`;
    }

    state.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && state.mode === 'firebase') {
        syncFromFirebase(false);
      }
    }, 30000);

    state.countdownTimer = setInterval(() => {
      renderReminderBanner();
    }, 20000);

    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // Expose testable API for automated verification
  window.JeepTracker = {
    parseCoordinate,
    parseAccuracy,
    normalizeParkingRecord,
    fuseGnssSamples,
    computeMaxSnapMeters,
    snapSpotToRoad,
    buildGeodesicCircleGeoJSON,
    acquireGnssBurst: (opts) => state._acquireGnssBurst(opts),
    computePruneIds,
    encodeMagicConfig,
    decodeMagicConfig,
    generateIcsContent,
    computeBearingDegrees,
    shortestAngleDelta,
    describeRadarGuidance,
    activateDemoMode,
    flyToJeep,
    openSpotSheet,
    openMenuSheet,
    closeAllSheets,
    openRadarOverlay,
    closeRadarOverlay,
    triggerJeepFeedback,
    getMap: () => map,
    getJeep3D: () => jeep3d,
    getState: () => state,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();

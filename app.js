(() => {
  'use strict';

  const STORAGE_KEYS = {
    CONFIG: 'jeep_wrangler_cfg_v1',
    PROFILE: 'jeep_wrangler_profile_v1',
    THEME: 'jeep_wrangler_theme_v1',
    DEMO_DATA: 'jeep_wrangler_demo_records_v1',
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

    // If comma is used as decimal separator (e.g. "44,494887" on Italian iOS)
    if (cleaned.includes(',') && !cleaned.includes('.')) {
      cleaned = cleaned.replace(',', '.');
    } else if (cleaned.includes(',') && cleaned.includes('.')) {
      // Handle rare locale thousand+decimal combinations safely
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
    if (!rawBy) return 'Bluetooth Auto';
    const s = String(rawBy).trim();
    if (!s) return 'Bluetooth Auto';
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

    // Reject Null Island (0, 0) uninitialized GPS fix
    if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return null;

    const by = normalizeDriverName(raw.by ?? raw.user ?? raw.utente ?? raw.chi);
    const rawSource = String(raw.source ?? raw.origine ?? '').toLowerCase();
    const source = rawSource.includes('bt') || rawSource.includes('blue') || rawSource.includes('auto')
      ? 'bluetooth'
      : 'manual';

    const ts = parseTimestamp(raw.ts ?? raw.timestamp ?? raw.createdAt ?? raw.clientTs ?? raw.ora, id);
    const remindAt = raw.remindAt ? parseTimestamp(raw.remindAt) : null;

    return {
      id: String(id),
      lat,
      lng,
      by,
      source,
      ts,
      address: typeof raw.address === 'string' ? raw.address.trim().slice(0, 160) : '',
      note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 180) : '',
      remindAt: remindAt && Number.isFinite(remindAt) ? remindAt : null,
      remindReason: typeof raw.remindReason === 'string' ? raw.remindReason.trim().slice(0, 80) : '',
      refined: Boolean(raw.refined),
    };
  }

  /**
   * Given sorted newest-first records, returns IDs to prune if total count exceeds 25 (keeps newest 20).
   */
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
    return `jeep-wrangler-${suffix}`;
  }

  function encodeMagicConfig(config, targetProfile = 'Alice') {
    const payload = JSON.stringify({
      u: config.dbUrl,
      k: config.roomKey,
      p: targetProfile,
    });
    const bytes = new TextEncoder().encode(payload);
    let binary = '';
    bytes.forEach((b) => { binary += String.fromCharCode(b); });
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

  function formatWalkingEstimate(straightLineMeters) {
    if (!Number.isFinite(straightLineMeters)) return '';
    // Historic-center alley tortuosity factor (~1.28x straight line, ~76 m/min walking pace)
    const walkMeters = Math.round(straightLineMeters * 1.28);
    const minutes = Math.max(1, Math.round(walkMeters / 76));
    const distLabel = straightLineMeters < 1000
      ? `${Math.round(straightLineMeters)} m`
      : `${(straightLineMeters / 1000).toFixed(1).replace('.', ',')} km`;
    return `${distLabel} in linea d'aria · ~${minutes} min a piedi`;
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
    const dayTime = targetDate.toLocaleDateString('it-IT', {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

    if (diff <= 0) {
      const overdueMin = Math.floor(Math.abs(diff) / 60000);
      return {
        level: 'urgent',
        countdown: overdueMin < 60 ? `SCADUTO da ${overdueMin}m!` : 'ORARIO SCADUTO!',
        deadline: `Era entro ${dayTime}`,
      };
    }

    const totalMins = Math.ceil(diff / 60000);
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    const countdown = hours > 0 ? `Spostare tra ${hours}h ${mins}m` : `Spostare tra ${mins} min`;

    if (diff <= 3600 * 1000) {
      return { level: 'urgent', countdown, deadline: `Entro ${dayTime}` };
    }
    if (diff <= 3 * 3600 * 1000) {
      return { level: 'warn', countdown, deadline: `Entro ${dayTime}` };
    }
    return { level: 'safe', countdown, deadline: `Entro ${dayTime}` };
  }

  function formatIcsDateUTC(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function generateIcsContent(spot) {
    const endMs = spot.remindAt;
    const startMs = endMs - 30 * 60 * 1000;
    const summary = `Spostare Jeep Wrangler${spot.remindReason ? ' · ' + spot.remindReason : ''}`;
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
      'PRODID:-//JeepWranglerTracker//FedericoAlice//IT',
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
      'DESCRIPTION:Promemoria spostamento Jeep Wrangler arancione',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
  }

  function buildDemoRecords(now = Date.now()) {
    return [
      {
        id: 'demo-spot-current',
        lat: 44.49442,
        lng: 11.33695,
        by: 'Federico',
        source: 'bluetooth',
        ts: now - 8 * 3600 * 1000 - 18 * 60 * 1000,
        address: 'Via Sant\'Isaia 27, Centro Storico',
        note: 'Dietro Basilica San Francesco, vicino all\'edicola verde · strisce residenti',
        remindAt: now + 98 * 60 * 1000,
        remindReason: 'Lavaggio strade lato civici dispari',
        refined: true,
      },
      {
        id: 'demo-spot-2',
        lat: 44.49618,
        lng: 11.34012,
        by: 'Alice',
        source: 'bluetooth',
        ts: now - 26 * 3600 * 1000,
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
        by: 'Federico',
        source: 'manual',
        ts: now - 51 * 3600 * 1000,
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
        by: 'Alice',
        source: 'bluetooth',
        ts: now - 79 * 3600 * 1000,
        address: 'Via del Pratello 41, Centro Storico',
        note: 'Prima del varco pedonale serale',
        remindAt: null,
        remindReason: '',
        refined: false,
      },
    ];
  }

  // Application State
  const state = {
    mode: 'unconfigured', // 'unconfigured' | 'demo' | 'firebase'
    config: { dbUrl: '', roomKey: '' },
    profile: localStorage.getItem(STORAGE_KEYS.PROFILE) === 'Alice' ? 'Alice' : 'Federico',
    theme: 'light',
    records: [],
    userCoords: null,
    isRefining: false,
    refineDraftCoords: null,
    btOsTab: 'ios',
    activeTab: 'History',
    lastGeoAt: 0,
    pollTimer: null,
    countdownTimer: null,
  };

  // Leaflet Map Instances
  let map = null;
  let jeepMarker = null;
  let userMarker = null;
  let walkLine = null;
  let historyPreviewMarker = null;

  // DOM Lookup Helper
  const $ = (id) => document.getElementById(id);

  function showToast(message, durationMs = 3200) {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.classList.add('hidden');
    }, durationMs);
  }

  function createJeepMarkerSvg(isRefining = false) {
    const ringColor = isRefining ? '#FBBF24' : '#FFFFFF';
    return `
      <div class="jeep-pin-marker ${isRefining ? 'is-refining' : ''}">
        <span class="jeep-pin-pulse"></span>
        <svg viewBox="0 0 64 72" width="56" height="64" aria-hidden="true">
          <path d="M32 70 C32 70 56 46.5 56 28 C56 13.6 45.2 4 32 4 C18.8 4 8 13.6 8 28 C8 46.5 32 70 32 70 Z"
            fill="#E85D04" stroke="${ringColor}" stroke-width="3.2"/>
          <!-- Wrangler Windshield + Grille inside Pin -->
          <path d="M20 15 L44 15 L46 24 L18 24 Z" fill="#161311"/>
          <path d="M22 17 L42 17 L43.5 22.5 L20.5 22.5 Z" fill="#FFF7ED" fill-opacity="0.88"/>
          <rect x="16" y="24" width="32" height="15" rx="4" fill="#FF7A1A" stroke="#161311" stroke-width="1.8"/>
          <circle cx="20.5" cy="31.5" r="3.2" fill="#FFF7ED" stroke="#161311" stroke-width="1.3"/>
          <circle cx="43.5" cy="31.5" r="3.2" fill="#FFF7ED" stroke="#161311" stroke-width="1.3"/>
          <g fill="#161311">
            <rect x="25.2" y="27" width="1.5" height="9" rx="0.7"/>
            <rect x="27.3" y="27" width="1.5" height="9" rx="0.7"/>
            <rect x="29.4" y="27" width="1.5" height="9" rx="0.7"/>
            <rect x="31.3" y="27" width="1.5" height="9" rx="0.7"/>
            <rect x="33.4" y="27" width="1.5" height="9" rx="0.7"/>
            <rect x="35.5" y="27" width="1.5" height="9" rx="0.7"/>
            <rect x="37.6" y="27" width="1.5" height="9" rx="0.7"/>
          </g>
          <rect x="14" y="38.5" width="36" height="5" rx="2" fill="#161311"/>
        </svg>
      </div>
    `;
  }

  function initMap() {
    if (!window.L) return;
    const initialCenter = [44.49442, 11.33695];
    map = L.map('map', {
      zoomControl: false,
      attributionControl: true,
    }).setView(initialCenter, 17);

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    map.on('click', (ev) => {
      if (!state.isRefining || !jeepMarker) return;
      const lat = Math.round(ev.latlng.lat * 1e6) / 1e6;
      const lng = Math.round(ev.latlng.lng * 1e6) / 1e6;
      state.refineDraftCoords = { lat, lng };
      jeepMarker.setLatLng([lat, lng]);
      $('refineCoordsPreview').textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    });
  }

  function renderMapState(panToSpot = false) {
    if (!map || !window.L) return;
    const current = state.records[0];
    if (!current) return;

    const coords = state.isRefining && state.refineDraftCoords
      ? [state.refineDraftCoords.lat, state.refineDraftCoords.lng]
      : [current.lat, current.lng];

    const icon = L.divIcon({
      className: 'jeep-pin-wrapper',
      html: createJeepMarkerSvg(state.isRefining),
      iconSize: [56, 64],
      iconAnchor: [28, 62],
    });

    if (!jeepMarker) {
      jeepMarker = L.marker(coords, {
        icon,
        draggable: state.isRefining,
      }).addTo(map);

      jeepMarker.on('drag', (e) => {
        const pos = e.target.getLatLng();
        const lat = Math.round(pos.lat * 1e6) / 1e6;
        const lng = Math.round(pos.lng * 1e6) / 1e6;
        state.refineDraftCoords = { lat, lng };
        $('refineCoordsPreview').textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      });
    } else {
      jeepMarker.setLatLng(coords);
      jeepMarker.setIcon(icon);
      if (jeepMarker.dragging) {
        if (state.isRefining) jeepMarker.dragging.enable();
        else jeepMarker.dragging.disable();
      }
    }

    // Render User Dot + Walking Dashed Path
    if (state.userCoords) {
      const uPos = [state.userCoords.lat, state.userCoords.lng];
      if (!userMarker) {
        const uIcon = L.divIcon({
          className: 'user-dot-wrapper',
          html: '<div class="user-live-dot" title="La tua posizione"></div>',
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });
        userMarker = L.marker(uPos, { icon: uIcon }).addTo(map);
      } else {
        userMarker.setLatLng(uPos);
      }

      if (!walkLine) {
        walkLine = L.polyline([uPos, coords], {
          color: '#E85D04',
          weight: 3.5,
          dashArray: '7, 8',
          opacity: 0.85,
        }).addTo(map);
      } else {
        walkLine.setLatLngs([uPos, coords]);
      }
    }

    if (panToSpot) {
      map.invalidateSize();
      if (state.userCoords && !state.isRefining) {
        const dist = haversineMeters(state.userCoords.lat, state.userCoords.lng, coords[0], coords[1]);
        if (dist < 1800) {
          map.fitBounds(
            [
              [state.userCoords.lat, state.userCoords.lng],
              coords,
            ],
            {
              paddingTopLeft: [64, 96],
              paddingBottomRight: [124, 56],
              maxZoom: 17,
            }
          );
          return;
        }
      }
      map.setView(coords, 17);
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

    $('syncStatusPill').textContent = 'Sincronizzo...';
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

      // Auto-prune records older than 20 when total exceeds 25
      const toDelete = computePruneIds(list, 25, 20);
      if (toDelete.length > 0) {
        Promise.allSettled(
          toDelete.map((oldId) => fetch(getFirebaseRecordUrl(oldId), { method: 'DELETE' }))
        );
      }

      // Auto-resolve street address for Bluetooth-saved current spot if missing
      const top = state.records[0];
      if (top && !top.address) {
        const resolved = await reverseGeocodeItalian(top.lat, top.lng);
        if (resolved) {
          top.address = resolved;
          renderUI(false);
          fetch(getFirebaseRecordUrl(top.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ address: resolved }),
          }).catch(() => {});
        }
      }
    } catch (err) {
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
      showToast('Connessione Firebase non raggiungibile: uso gli ultimi dati salvati.');
    }
  }

  async function saveNewParkingSpot({ lat, lng, source = 'manual', by = state.profile, note = '' }) {
    const normLat = parseCoordinate(lat, 'lat');
    const normLng = parseCoordinate(lng, 'lng');
    if (normLat === null || normLng === null) {
      showToast('Coordinate GPS non valide.');
      return;
    }

    $('btnParkHere').disabled = true;

    if (state.mode === 'firebase') {
      try {
        const payload = {
          lat: normLat,
          lng: normLng,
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
        showToast(`Jeep salvata da ${by}!`);
      } catch {
        showToast('Errore nel salvataggio su Firebase. Controlla URL e chiave.');
      } finally {
        $('btnParkHere').disabled = false;
      }
      return;
    }

    // Demo / Local Mode: save immediately, then resolve street address asynchronously
    if (state.mode === 'unconfigured') {
      activateDemoMode(false);
    }
    const newRecord = normalizeParkingRecord(`demo-${Date.now()}`, {
      lat: normLat,
      lng: normLng,
      by,
      source,
      ts: Date.now(),
      address: `Coordinate ${normLat.toFixed(5)}, ${normLng.toFixed(5)}`,
      note,
    });
    state.records = [newRecord, ...state.records].slice(0, 20);
    persistDemoRecords();
    $('btnParkHere').disabled = false;
    renderUI(true);
    showToast(`Posizione Jeep aggiornata da ${by}!`);

    reverseGeocodeItalian(normLat, normLng).then((resolved) => {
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
        showToast('Aggiornato per Federico e Alice!');
      } catch {
        showToast('Impossibile salvare la modifica su Firebase.');
      }
    } else {
      persistDemoRecords();
      renderUI(false);
      showToast('Modifica salvata nella Demo!');
    }
  }

  function persistDemoRecords() {
    try {
      localStorage.setItem(STORAGE_KEYS.DEMO_DATA, JSON.stringify(state.records));
    } catch {
      // Ignore quota errors
    }
  }

  function updateProfileUI() {
    const isAlice = state.profile === 'Alice';
    $('btnProfileFederico').classList.toggle('is-active', !isAlice);
    $('btnProfileFederico').setAttribute('aria-pressed', String(!isAlice));
    $('btnProfileAlice').classList.toggle('is-active', isAlice);
    $('btnProfileAlice').setAttribute('aria-pressed', String(isAlice));
    $('btnParkHereLabel').textContent = `Ho parcheggiato qui (${state.profile})`;
  }

  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    $('iconMoon').classList.toggle('hidden', state.theme === 'dark');
    $('iconSun').classList.toggle('hidden', state.theme !== 'dark');
    $('metaThemeColor').setAttribute('content', state.theme === 'dark' ? '#1C1917' : '#C2410C');
  }

  function renderReminderBanner() {
    const banner = $('reminderBanner');
    const current = state.records[0];
    if (!current || !current.remindAt) {
      banner.classList.add('hidden');
      return;
    }

    const status = formatReminderStatus(current.remindAt);
    banner.classList.remove('hidden', 'is-safe', 'is-warn', 'is-urgent');
    banner.classList.add(`is-${status.level}`);
    $('reminderCountdown').textContent = status.countdown;
    $('reminderDeadlineText').textContent = status.deadline;
    $('reminderReasonText').textContent = current.remindReason || 'Promemoria spostamento Jeep Wrangler';
  }

  function renderHistoryList() {
    const listEl = $('historyList');
    const previous = state.records.slice(1, 11);
    $('historyCountBadge').textContent = `${previous.length} ${previous.length === 1 ? 'sosta' : 'soste'}`;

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
      addr.textContent = rec.address || `${rec.lat.toFixed(5)}, ${rec.lng.toFixed(5)}`;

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
      btn.textContent = 'Mappa';
      btn.addEventListener('click', () => {
        if (!map || !window.L) return;
        if (historyPreviewMarker) map.removeLayer(historyPreviewMarker);
        historyPreviewMarker = L.circleMarker([rec.lat, rec.lng], {
          radius: 10,
          color: '#161311',
          weight: 2,
          fillColor: '#FBBF24',
          fillOpacity: 0.9,
        })
          .addTo(map)
          .bindPopup(`<strong>${rec.by}</strong><br>${rec.address || 'Sosta precedente'}`)
          .openPopup();
        map.setView([rec.lat, rec.lng], 17);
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
    const sampleKey = hasRealConfig ? state.config.roomKey : 'jeep-wrangler-esempio1234';

    const baseAppUrl = `${window.location.origin}${window.location.pathname}`;
    if (hasRealConfig) {
      const token = encodeMagicConfig(state.config, 'Alice');
      $('magicLinkOutput').value = `${baseAppUrl}#cfg=${token}`;
    } else {
      const demoToken = encodeMagicConfig({ dbUrl: sampleDbUrl, roomKey: sampleKey }, 'Alice');
      $('magicLinkOutput').value = `${baseAppUrl}#cfg=${demoToken}`;
    }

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
          by: 'Federico',
          source: 'bluetooth',
          ts: { '.sv': 'timestamp' },
        },
        null,
        2
      );
    }

    $('settingsDbUrl').value = state.config.dbUrl || '';
    $('settingsRoomKey').value = state.config.roomKey || '';
  }

  function renderUI(panMap = false) {
    updateProfileUI();

    const isUnconfigured = state.mode === 'unconfigured';
    $('welcomeCard').classList.toggle('hidden', !isUnconfigured);
    $('activeConsole').classList.toggle('hidden', isUnconfigured);
    $('demoBanner').classList.toggle('hidden', state.mode !== 'demo');

    if (isUnconfigured) {
      $('syncStatusPill').textContent = 'Da configurare';
      return;
    }

    if (state.mode === 'demo') {
      $('syncStatusPill').textContent = 'Demo attiva';
    }

    const current = state.records[0];
    if (!current) {
      $('spotDriverText').textContent = 'Nessun parcheggio salvato';
      $('spotSourceBadge').textContent = 'In attesa';
      $('spotTimeText').textContent = 'Ora';
      $('spotAddressHeading').textContent = 'Tocca "Ho parcheggiato qui" per iniziare';
      $('walkingDistanceText').textContent = 'Pronta per il primo salvataggio';
      $('spotCoordsText').textContent = '';
      $('spotNoteText').textContent = 'Aggiungi una nota o punto di riferimento';
      $('spotNoteText').classList.add('is-placeholder');
      $('reminderBanner').classList.add('hidden');
      renderHistoryList();
      renderShareAndBluetoothTools();
      return;
    }

    $('spotDriverText').textContent = `Lasciata da ${current.by}`;
    $('spotSourceBadge').textContent = current.source === 'bluetooth' ? 'Bluetooth' : 'Manuale';
    $('spotTimeText').textContent = formatRelativeTime(current.ts);
    $('spotTimeText').setAttribute('datetime', new Date(current.ts).toISOString());

    $('spotAddressHeading').textContent = current.address || `Coordinate ${current.lat.toFixed(5)}, ${current.lng.toFixed(5)}`;
    $('spotCoordsText').textContent = `${current.lat.toFixed(5)}, ${current.lng.toFixed(5)}`;

    if (state.userCoords) {
      const meters = haversineMeters(state.userCoords.lat, state.userCoords.lng, current.lat, current.lng);
      $('walkingDistanceText').textContent = formatWalkingEstimate(meters);
    } else {
      $('walkingDistanceText').textContent = 'Tocca "Io" in mappa per distanza e minuti a piedi';
    }

    if (current.note) {
      $('spotNoteText').textContent = current.note;
      $('spotNoteText').classList.remove('is-placeholder');
    } else {
      $('spotNoteText').textContent = 'Nessuna nota — tocca Modifica per aggiungere via o riferimento';
      $('spotNoteText').classList.add('is-placeholder');
    }

    // Walking navigation links (Google Maps + Apple Maps)
    $('btnNavigateGoogle').href = `https://www.google.com/maps/dir/?api=1&destination=${current.lat},${current.lng}&travelmode=walking`;
    $('btnNavigateApple').href = `https://maps.apple.com/?daddr=${current.lat},${current.lng}&dirflg=w`;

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

    // Provide a realistic nearby pedestrian origin in Piazza Malpighi (~240 m away) so walking ETA & pin framing shine in Demo
    if (!state.userCoords) {
      state.userCoords = { lat: 44.49328, lng: 11.33508 };
    }
    renderUI(true);
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    ['History', 'Share', 'Bluetooth', 'Settings'].forEach((name) => {
      const btn = $(`tab${name}`);
      const panel = $(`panel${name}`);
      const active = name === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      panel.classList.toggle('hidden', !active);
    });
  }

  function openNoteEditor() {
    const current = state.records[0];
    if (!current) {
      showToast('Salva prima un parcheggio per aggiungere una nota.');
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
    $('noteEditorPanel').classList.remove('hidden');
    $('inputNote').focus();
  }

  function setRefineMode(enabled) {
    const current = state.records[0];
    if (enabled && !current) {
      showToast('Nessun pin Jeep da affinare.');
      return;
    }
    state.isRefining = enabled;
    $('btnToggleRefine').classList.toggle('is-active', enabled);
    $('refineBar').classList.toggle('hidden', !enabled);
    if (enabled && current) {
      state.refineDraftCoords = { lat: current.lat, lng: current.lng };
      $('refineCoordsPreview').textContent = `${current.lat.toFixed(5)}, ${current.lng.toFixed(5)}`;
      map.setView([current.lat, current.lng], 18);
    } else {
      state.refineDraftCoords = null;
    }
    renderMapState(false);
  }

  function requestLiveUserLocation(andCenter = false) {
    if (!navigator.geolocation) {
      showToast('Geolocalizzazione non supportata dal browser.');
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
          map.setView([state.userCoords.lat, state.userCoords.lng], 17);
        }
      },
      () => {
        if (andCenter) {
          showToast('Attiva il permesso GPS per vedere la tua distanza esatta.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 20000 }
    );
  }

  function bindEvents() {
    // Profile toggle
    ['Federico', 'Alice'].forEach((name) => {
      $(`btnProfile${name}`).addEventListener('click', () => {
        state.profile = name;
        localStorage.setItem(STORAGE_KEYS.PROFILE, name);
        state.btOsTab = name === 'Alice' ? 'ios' : 'android';
        renderUI(false);
        showToast(`Profilo attivo: ${name}`);
      });
    });

    // Theme toggle
    $('btnThemeToggle').addEventListener('click', () => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(STORAGE_KEYS.THEME, next);
      applyTheme(next);
    });

    // Manual refresh
    $('btnRefresh').addEventListener('click', () => {
      if (state.mode === 'firebase') {
        syncFromFirebase(true);
      } else if (state.mode === 'demo') {
        renderUI(true);
        showToast('Dati Demo aggiornati.');
      }
    });

    // Onboarding Demo + Quick Firebase Form
    $('btnStartDemo').addEventListener('click', () => {
      activateDemoMode(true);
      showToast('Modalità Demo attiva: esplora mappa, promemoria e Bluetooth!');
    });

    $('btnDemoConfigure').addEventListener('click', () => {
      switchTab('Settings');
      $('settingsDbUrl').focus();
    });

    $('btnGenerateWelcomeKey').addEventListener('click', () => {
      $('welcomeRoomKey').value = generateRandomRoomKey();
    });

    $('btnGenerateSettingsKey').addEventListener('click', () => {
      $('settingsRoomKey').value = generateRandomRoomKey();
    });

    const handleFirebaseConnect = (dbInput, keyInput) => {
      const dbUrl = normalizeDbUrl(dbInput);
      const roomKey = sanitizeRoomKey(keyInput);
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
      renderUI(true);
      syncFromFirebase(true);
      showToast('Firebase collegato! Puoi condividere il link con Alice.');
    };

    $('quickSetupForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      handleFirebaseConnect($('welcomeDbUrl').value, $('welcomeRoomKey').value);
    });

    $('settingsForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      handleFirebaseConnect($('settingsDbUrl').value, $('settingsRoomKey').value);
    });

    $('btnSwitchToDemo').addEventListener('click', () => {
      activateDemoMode(false);
      showToast('Passato ai dati Demo locali.');
    });

    // Map Floating Buttons
    $('btnCenterJeep').addEventListener('click', () => {
      const current = state.records[0];
      if (current && map) {
        map.setView([current.lat, current.lng], 18);
      }
    });

    $('btnLocateMe').addEventListener('click', () => {
      requestLiveUserLocation(true);
    });

    $('btnToggleRefine').addEventListener('click', () => {
      setRefineMode(!state.isRefining);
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
      setRefineMode(false);
      const resolved = await reverseGeocodeItalian(lat, lng);
      await patchCurrentSpot({
        lat,
        lng,
        refined: true,
        ...(resolved ? { address: resolved } : {}),
      });
      renderMapState(true);
    });

    // Park Here CTA
    $('btnParkHere').addEventListener('click', () => {
      if (!navigator.geolocation) {
        showToast('GPS non disponibile su questo dispositivo.');
        return;
      }
      $('btnParkHere').disabled = true;
      $('syncStatusPill').textContent = 'Lettura GPS...';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          state.userCoords = {
            lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
            lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
          };
          saveNewParkingSpot({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            source: 'manual',
            by: state.profile,
          });
        },
        () => {
          $('btnParkHere').disabled = false;
          if (state.mode === 'demo' && map) {
            const c = map.getCenter();
            saveNewParkingSpot({
              lat: c.lat,
              lng: c.lng,
              source: 'manual',
              by: state.profile,
            });
          } else {
            showToast('Permesso GPS negato: consenti la posizione o trascina il pin.');
          }
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
      );
    });

    // Note & Reminder Editor
    $('btnOpenNoteEditor').addEventListener('click', openNoteEditor);
    $('btnQuickReminder').addEventListener('click', openNoteEditor);
    $('btnCancelNoteEditor').addEventListener('click', () => {
      $('noteEditorPanel').classList.add('hidden');
    });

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

      $('noteEditorPanel').classList.add('hidden');
      await patchCurrentSpot({
        note,
        remindAt: Number.isFinite(remindAt) ? remindAt : null,
        remindReason: remindAt ? remindReason : '',
      });
    });

    // Calendar .ics download & Clear Reminder
    $('btnDownloadIcs').addEventListener('click', () => {
      const current = state.records[0];
      if (!current || !current.remindAt) return;
      const ics = generateIcsContent(current);
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'spostare-jeep-wrangler.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('Promemoria calendario (.ics) pronto!');
    });

    $('btnClearReminder').addEventListener('click', () => {
      patchCurrentSpot({ remindAt: null, remindReason: '' });
    });

    // Sub-navigation Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    // Share Magic Link for Alice
    $('btnCopyMagicLink').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('magicLinkOutput').value);
        showToast('Collegamento per Alice copiato! Incollalo su WhatsApp.');
      } catch {
        $('magicLinkOutput').select();
        showToast('Seleziona e copia il collegamento.');
      }
    });

    $('btnNativeShareAlice').addEventListener('click', async () => {
      const url = $('magicLinkOutput').value;
      if (navigator.share) {
        try {
          await navigator.share({
            title: "Dov'è la Jeep? · Collegamento per Alice",
            text: 'Ciao Alice! Apri questo link su Safari e aggiungilo alla schermata Home per vedere sempre dove abbiamo parcheggiato la Jeep Wrangler arancione:',
            url,
          });
          return;
        } catch {
          // Fallback to clipboard
        }
      }
      await navigator.clipboard.writeText(url).catch(() => {});
      showToast('Link copiato! Incollalo nella chat WhatsApp con Alice.');
    });

    // Bluetooth Configurator OS Switcher + Copy Buttons + Simulation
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
      // Deliberately test comma-separated decimal strings if Alice/iOS is selected!
      const isIos = state.btOsTab === 'ios';
      const base = state.records[0] || { lat: 44.49442, lng: 11.33695 };
      const jitterLat = (base.lat + (Math.random() - 0.5) * 0.0018).toFixed(6);
      const jitterLng = (base.lng + (Math.random() - 0.5) * 0.0018).toFixed(6);
      const simulatedRawLat = isIos ? jitterLat.replace('.', ',') : jitterLat;
      const simulatedRawLng = isIos ? jitterLng.replace('.', ',') : jitterLng;

      await saveNewParkingSpot({
        lat: simulatedRawLat,
        lng: simulatedRawLng,
        source: 'bluetooth',
        by: isIos ? 'Alice' : 'Federico',
        note: isIos ? 'Salvato da simulazione Comandi Rapidi iPhone (virgola IT)' : 'Salvato da simulazione MacroDroid Android',
      });
    });

    // Auto-sync when waking the phone screen
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.mode === 'firebase') {
        syncFromFirebase(false);
      }
    });
  }

  function bootstrap() {
    // Theme initialization
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      applyTheme(savedTheme);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      applyTheme('dark');
    } else {
      applyTheme('light');
    }

    initMap();
    bindEvents();

    // 1. Check Magic Link hash (#cfg=...) for 1-click setup on Alice's iPhone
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
        showToast(`Ciao ${state.profile}! Collegamento alla Jeep Wrangler attivato.`);
      }
    }

    // 2. Check URL query params (?demo=1 or PWA shortcuts ?action=park / ?action=navigate)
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

    if (forceDemo) {
      activateDemoMode(false);
    } else if (state.mode === 'firebase') {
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
    } else {
      // Check if user previously activated Demo in this browser
      const priorDemo = localStorage.getItem(STORAGE_KEYS.DEMO_DATA);
      if (priorDemo) {
        activateDemoMode(false);
      } else {
        $('welcomeRoomKey').value = generateRandomRoomKey();
        renderUI(false);
      }
    }

    // Handle Home Screen shortcut actions
    const shortcutAction = params.get('action');
    if (shortcutAction === 'park') {
      setTimeout(() => $('btnParkHere').click(), 350);
    } else if (shortcutAction === 'navigate' && state.records[0]) {
      const top = state.records[0];
      window.location.href = `https://www.google.com/maps/dir/?api=1&destination=${top.lat},${top.lng}&travelmode=walking`;
    }

    // Background polling every 30s for Firebase & 20s countdown refresh
    state.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && state.mode === 'firebase') {
        syncFromFirebase(false);
      }
    }, 30000);

    state.countdownTimer = setInterval(() => {
      renderReminderBanner();
    }, 20000);

    // Register Service Worker for offline shell & installability
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // Expose testable API for automated verification
  window.JeepTracker = {
    parseCoordinate,
    normalizeParkingRecord,
    computePruneIds,
    encodeMagicConfig,
    decodeMagicConfig,
    generateIcsContent,
    activateDemoMode,
    getState: () => state,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();

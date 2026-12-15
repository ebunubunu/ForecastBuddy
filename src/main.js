import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { weatherIcon, conditionText } from './icons.js';

const BERLIN = { name: 'Berlin', admin: 'Germany', lat: 52.52437, lon: 13.41053 };
const LS = { place: 'fb.place', favorites: 'fb.favorites', cache: 'fb.cache' };

const state = {
  place: load(LS.place, BERLIN),
  favorites: load(LS.favorites, []),
  data: null,
  updatedAt: null,
  selectedDay: null, // index into daily array (1..14)
  radar: { frames: [], idx: 0, playing: false, timer: null, map: null, rainLayer: null, satLayer: null, marker: null },
};

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; }
  catch { return fallback; }
}
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full/blocked */ } }

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (v) => (v == null || Number.isNaN(v) ? '–' : `${Math.round(v)}`);
const fmtTime = (iso) => (iso ? iso.slice(11, 16) : '–');

/* ---------------- data ---------------- */

async function fetchWeather(place) {
  const p = new URLSearchParams({
    latitude: place.lat, longitude: place.lon,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,weather_code,precipitation_probability,precipitation,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,sunshine_duration,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max',
    timezone: 'auto', forecast_days: '16',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  return res.json();
}

async function searchPlaces(q) {
  const p = new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' });
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${p}`);
  if (!res.ok) throw new Error(`Geocoding ${res.status}`);
  const d = await res.json();
  return (d.results ?? []).map((r) => ({
    name: r.name,
    admin: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude, lon: r.longitude,
  }));
}

async function fetchRadarFrames() {
  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
  if (!res.ok) throw new Error(`RainViewer ${res.status}`);
  const d = await res.json();
  const frames = [...(d.radar?.past ?? []), ...(d.radar?.nowcast ?? [])];
  return { host: d.host, frames };
}

/* ---------------- helpers on the payload ---------------- */

function hourlyIndexAt(data, isoHour) {
  return data.hourly.time.indexOf(isoHour);
}

// Aggregate one day-part (list of hourly indices) into temp/code/rain/wind.
function dayPart(data, indices) {
  const h = data.hourly;
  const temps = indices.map((i) => h.temperature_2m[i]).filter((v) => v != null);
  const codes = indices.map((i) => h.weather_code[i]).filter((v) => v != null);
  const worst = codes.length ? Math.max(...codes.map(severity)) : 0;
  const code = codes.find((c) => severity(c) === worst) ?? 3;
  return {
    temp: temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null,
    code,
    isDay: indices.some((i) => h.is_day[i] === 1),
    rainMm: indices.reduce((a, i) => a + (h.precipitation[i] ?? 0), 0),
    rainProb: Math.max(0, ...indices.map((i) => h.precipitation_probability[i] ?? 0)),
    wind: Math.max(0, ...indices.map((i) => h.wind_speed_10m[i] ?? 0)),
  };
}
function severity(code) {
  if ([95, 96, 99].includes(code)) return 6;
  if ([65, 67, 75, 82, 86].includes(code)) return 5;
  if ([61, 63, 66, 71, 73, 80, 81, 85].includes(code)) return 4;
  if ([51, 53, 55, 56, 57, 77].includes(code)) return 3;
  if ([45, 48].includes(code)) return 2;
  return code; // 0..3
}

// Morning 06-12, Afternoon 12-18, Evening 18-24, Night 00-06 (following night).
function dayParts(data, dayIdx) {
  const date = data.daily.time[dayIdx];
  const next = data.daily.time[dayIdx + 1];
  const range = (d, from, to) => {
    const out = [];
    for (let hh = from; hh < to; hh++) {
      const i = hourlyIndexAt(data, `${d}T${String(hh).padStart(2, '0')}:00`);
      if (i >= 0) out.push(i);
    }
    return out;
  };
  return [
    ['Morning', dayPart(data, range(date, 6, 12))],
    ['Afternoon', dayPart(data, range(date, 12, 18))],
    ['Evening', dayPart(data, range(date, 18, 24))],
    ['Night', dayPart(data, next ? range(next, 0, 6) : [])],
  ];
}

function dayLength(sunrise, sunset) {
  if (!sunrise || !sunset) return '–';
  const mins = Math.round((new Date(sunset) - new Date(sunrise)) / 60000);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}
const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg ?? 0) % 360) / 45) % 8];

/* ---------------- rendering ---------------- */

const app = $('#app');

function skeleton() {
  app.innerHTML = `
  <main class="page">
    <section class="panel">
      <div class="panel-top">
        <div class="place-wrap">
          <button id="placeChip" class="place-chip" aria-haspopup="true" aria-expanded="false">
            <span class="pin">◎</span><span id="placeName"></span><span class="chev">▾</span>
          </button>
          <div id="placeMenu" class="place-menu" hidden></div>
        </div>
        <div class="panel-actions">
          <span id="updated" class="updated"></span>
          <button id="refresh" class="icon-btn" title="Refresh" aria-label="Refresh">↻</button>
        </div>
      </div>
      <div id="hero"></div>
    </section>
    <section id="hourly" class="strip-section"></section>
    <section id="daily" class="strip-section"></section>
    <section id="dayDetail"></section>
    <section class="radar-section">
      <div id="map"></div>
      <div class="radar-controls">
        <button id="radarPlay" class="play-btn" aria-label="Play radar animation">▶</button>
        <input id="radarSlider" type="range" min="0" max="0" step="1" value="0" aria-label="Radar time" />
        <span id="radarTime" class="radar-time">–</span>
      </div>
    </section>
    <footer class="attribution">
      Weather &amp; geocoding: <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0) ·
      Radar: <a href="https://www.rainviewer.com" target="_blank" rel="noreferrer">RainViewer</a> ·
      Satellite: <a href="https://www.eumetsat.int" target="_blank" rel="noreferrer">EUMETSAT</a> ·
      Map: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors © <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a>
    </footer>
  </main>`;
  $('#placeChip').addEventListener('click', togglePlaceMenu);
  $('#refresh').addEventListener('click', () => refresh(true));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.place-wrap')) closePlaceMenu();
  });
}

function renderPlace() {
  $('#placeName').textContent = state.place.name;
}

function renderWeather() {
  const d = state.data;
  if (!d) return;
  const c = d.current, daily = d.daily;
  $('#updated').textContent = state.updatedAt
    ? new Date(state.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

  $('#hero').innerHTML = `
    <div class="hero-main">
      <div class="hero-temp">${r0(c.temperature_2m)}°</div>
      <div class="hero-icon">${weatherIcon(c.weather_code, c.is_day === 1)}</div>
      <div class="hero-meta">
        <div class="hero-cond">${conditionText(c.weather_code)}</div>
        <div>Feels like ${r0(c.apparent_temperature)}°</div>
        <div>H ${r0(daily.temperature_2m_max[0])}° · L ${r0(daily.temperature_2m_min[0])}°</div>
      </div>
    </div>
    <div class="sun-row">
      <span>☀ ↑ ${fmtTime(daily.sunrise[0])}</span>
      <span>☀ ↓ ${fmtTime(daily.sunset[0])}</span>
      <span>Day ${dayLength(daily.sunrise[0], daily.sunset[0])}</span>
    </div>
    <div class="tiles">
      <div class="tile"><span class="tile-label">Wind</span><span class="tile-value">${r0(c.wind_speed_10m)} km/h ${compass(c.wind_direction_10m)}</span><span class="tile-sub">Gusts ${r0(c.wind_gusts_10m)}</span></div>
      <div class="tile"><span class="tile-label">Humidity</span><span class="tile-value">${r0(c.relative_humidity_2m)}%</span><span class="tile-sub">Clouds ${r0(c.cloud_cover)}%</span></div>
      <div class="tile"><span class="tile-label">Rain today</span><span class="tile-value">${(daily.precipitation_sum[0] ?? 0).toFixed(1)} mm</span><span class="tile-sub">${r0(daily.precipitation_probability_max[0])}% chance</span></div>
      <div class="tile"><span class="tile-label">Pressure</span><span class="tile-value">${r0(c.pressure_msl)} hPa</span><span class="tile-sub">Sun ${((daily.sunshine_duration[0] ?? 0) / 3600).toFixed(1)} h</span></div>
    </div>`;

  // Hourly: next 24 hours from the current hour.
  const nowHour = c.time.slice(0, 13) + ':00';
  let start = hourlyIndexAt(d, nowHour);
  if (start < 0) start = 0;
  const hours = [];
  for (let i = start; i < Math.min(start + 24, d.hourly.time.length); i++) {
    hours.push(`
      <div class="hour-card">
        <span class="hour-time">${i === start ? 'Now' : fmtTime(d.hourly.time[i])}</span>
        ${weatherIcon(d.hourly.weather_code[i], d.hourly.is_day[i] === 1)}
        <span class="hour-temp">${r0(d.hourly.temperature_2m[i])}°</span>
        <span class="hour-rain">${d.hourly.precipitation_probability[i] != null ? d.hourly.precipitation_probability[i] + '%' : ''}</span>
      </div>`);
  }
  $('#hourly').innerHTML = `<div class="strip">${hours.join('')}</div>`;

  // Daily: 14 days starting tomorrow.
  const days = [];
  for (let i = 1; i <= 14 && i < daily.time.length; i++) {
    const date = new Date(daily.time[i] + 'T12:00:00');
    const wd = date.toLocaleDateString('en-GB', { weekday: 'short' });
    const dm = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric' });
    days.push(`
      <button class="day-card ${state.selectedDay === i ? 'selected' : ''}" data-day="${i}">
        <span class="day-wd">${wd}</span>
        <span class="day-date">${dm}</span>
        ${weatherIcon(daily.weather_code[i], true)}
        <span class="day-temps"><b>${r0(daily.temperature_2m_max[i])}°</b> <span class="day-min">${r0(daily.temperature_2m_min[i])}°</span></span>
        <span class="day-extra">☀ ${((daily.sunshine_duration[i] ?? 0) / 3600).toFixed(0)}h</span>
        <span class="day-extra">💧 ${(daily.precipitation_sum[i] ?? 0).toFixed(1)}mm</span>
        <span class="day-extra">↝ ${r0(daily.wind_speed_10m_max[i])} km/h</span>
      </button>`);
  }
  $('#daily').innerHTML = `<div class="strip">${days.join('')}</div>`;
  document.querySelectorAll('.day-card').forEach((el) =>
    el.addEventListener('click', () => {
      const i = Number(el.dataset.day);
      state.selectedDay = state.selectedDay === i ? null : i;
      renderWeather();
      if (state.selectedDay) $('#dayDetail').scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }));

  renderDayDetail();
}

function renderDayDetail() {
  const box = $('#dayDetail');
  if (!state.selectedDay || !state.data) { box.innerHTML = ''; return; }
  const parts = dayParts(state.data, state.selectedDay);
  box.innerHTML = `<div class="day-parts">${parts.map(([label, p]) => `
    <div class="day-part">
      <span class="part-label">${label}</span>
      ${weatherIcon(p.code, p.isDay)}
      <span class="part-temp">${r0(p.temp)}°</span>
      <span class="part-extra">💧 ${p.rainMm.toFixed(1)}mm · ${r0(p.rainProb)}%</span>
      <span class="part-extra">↝ ${r0(p.wind)} km/h</span>
    </div>`).join('')}</div>`;
}

/* ---------------- place selection ---------------- */

function togglePlaceMenu() {
  const menu = $('#placeMenu');
  if (menu.hidden) { renderPlaceMenu(); menu.hidden = false; $('#placeChip').setAttribute('aria-expanded', 'true'); }
  else closePlaceMenu();
}
function closePlaceMenu() {
  const menu = $('#placeMenu');
  if (menu) menu.hidden = true;
  $('#placeChip')?.setAttribute('aria-expanded', 'false');
}

function renderPlaceMenu(results = null, status = '') {
  const menu = $('#placeMenu');
  const favs = state.favorites.map((f, i) => `
    <div class="menu-row">
      <button class="menu-item" data-fav="${i}">★ ${esc(f.name)}<span class="menu-sub">${esc(f.admin ?? '')}</span></button>
      <button class="menu-remove" data-remove="${i}" aria-label="Remove ${esc(f.name)}">×</button>
    </div>`).join('');
  const hits = (results ?? []).map((r, i) => `
    <div class="menu-row">
      <button class="menu-item" data-hit="${i}">${esc(r.name)}<span class="menu-sub">${esc(r.admin)}</span></button>
      <button class="menu-add" data-add="${i}" aria-label="Save ${esc(r.name)} as favorite">☆</button>
    </div>`).join('');
  menu.innerHTML = `
    <button class="menu-item" id="menuGps">◎ Current location</button>
    <button class="menu-item" id="menuBerlin">Berlin<span class="menu-sub">Germany · default</span></button>
    ${favs}
    <input id="placeSearch" type="search" placeholder="Search place…" autocomplete="off" />
    ${status ? `<div class="menu-status">${esc(status)}</div>` : ''}
    ${hits}`;
  $('#menuGps').addEventListener('click', useGps);
  $('#menuBerlin').addEventListener('click', () => selectPlace(BERLIN));
  menu.querySelectorAll('[data-fav]').forEach((el) =>
    el.addEventListener('click', () => selectPlace(state.favorites[Number(el.dataset.fav)])));
  menu.querySelectorAll('[data-remove]').forEach((el) =>
    el.addEventListener('click', () => {
      state.favorites.splice(Number(el.dataset.remove), 1);
      save(LS.favorites, state.favorites);
      renderPlaceMenu(results);
    }));
  menu.querySelectorAll('[data-hit]').forEach((el) =>
    el.addEventListener('click', () => selectPlace(results[Number(el.dataset.hit)])));
  menu.querySelectorAll('[data-add]').forEach((el) =>
    el.addEventListener('click', () => {
      const r = results[Number(el.dataset.add)];
      if (!state.favorites.some((f) => Math.abs(f.lat - r.lat) < 0.01 && Math.abs(f.lon - r.lon) < 0.01)) {
        state.favorites.push(r);
        save(LS.favorites, state.favorites);
      }
      renderPlaceMenu(results, `${r.name} saved`);
    }));
  let debounce;
  $('#placeSearch').addEventListener('input', (e) => {
    clearTimeout(debounce);
    const q = e.target.value.trim();
    if (q.length < 2) return;
    debounce = setTimeout(async () => {
      try {
        const found = await searchPlaces(q);
        const keep = $('#placeSearch')?.value;
        renderPlaceMenu(found, found.length ? '' : 'No places found');
        const input = $('#placeSearch');
        if (input) { input.value = keep ?? q; input.focus(); }
      } catch { renderPlaceMenu([], 'Search failed (offline?)'); }
    }, 350);
  });
}

async function useGps() {
  renderPlaceMenu(null, 'Locating…');
  try {
    let lat, lon;
    if (Capacitor.isNativePlatform()) {
      const perm = await Geolocation.requestPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') throw new Error('denied');
      const pos = await Geolocation.getCurrentPosition({ timeout: 15000 });
      ({ latitude: lat, longitude: lon } = pos.coords);
    } else {
      const pos = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000 }));
      ({ latitude: lat, longitude: lon } = pos.coords);
    }
    selectPlace({ name: 'Current location', admin: '', lat, lon });
  } catch {
    renderPlaceMenu(null, 'Location unavailable or permission denied');
  }
}

function selectPlace(place) {
  state.place = place;
  state.selectedDay = null;
  save(LS.place, place);
  closePlaceMenu();
  renderPlace();
  centerRadar();
  refresh(true);
}

/* ---------------- radar ---------------- */

function initRadar() {
  const map = L.map('map', {
    zoomControl: false, attributionControl: false,
    scrollWheelZoom: false, zoomSnap: 0.5, minZoom: 4, maxZoom: 10,
  });
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd', maxZoom: 19,
  }).addTo(map);
  state.radar.map = map;
  state.radar.marker = L.circleMarker([state.place.lat, state.place.lon], {
    radius: 6, color: '#fff', weight: 2, fillColor: '#4da3ff', fillOpacity: 1,
  }).addTo(map);
  centerRadar();
  $('#radarPlay').addEventListener('click', toggleRadarPlay);
  $('#radarSlider').addEventListener('input', (e) => {
    stopRadar();
    showRadarFrame(Number(e.target.value));
  });
  loadRadar();
}

function centerRadar() {
  const { map, marker } = state.radar;
  if (!map) return;
  // Wide zoom: selected place centered, weather systems visible from far away
  // (from Berlin this reaches the North Sea coast on a phone screen).
  map.setView([state.place.lat, state.place.lon], 5.5);
  marker?.setLatLng([state.place.lat, state.place.lon]);
}

async function loadRadar() {
  try {
    const { host, frames } = await fetchRadarFrames();
    if (!frames.length) return;
    state.radar.host = host;
    state.radar.frames = frames;
    const slider = $('#radarSlider');
    slider.max = String(frames.length - 1);
    showRadarFrame(frames.length - 1);
  } catch {
    $('#radarTime').textContent = 'radar offline';
  }
}

function showRadarFrame(idx) {
  const r = state.radar;
  if (!r.frames.length || !r.map) return;
  r.idx = Math.max(0, Math.min(idx, r.frames.length - 1));
  const frame = r.frames[r.idx];
  const rainUrl = `${r.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
  if (r.rainLayer) r.rainLayer.setUrl(rainUrl);
  else r.rainLayer = L.tileLayer(rainUrl, { opacity: 0.8, zIndex: 5 }).addTo(r.map);

  // EUMETSAT Meteosat IR cloud layer, time-matched to the radar frame.
  const t = new Date(Math.floor(frame.time / 900) * 900 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  if (!r.satLayer) {
    r.satLayer = L.tileLayer.wms('https://view.eumetsat.int/geoserver/wms', {
      layers: 'msg_fes:ir108', format: 'image/png', transparent: true,
      opacity: 0.5, zIndex: 4, className: 'sat-layer', time: t,
    }).addTo(r.map);
  } else {
    r.satLayer.setParams({ time: t });
  }
  $('#radarSlider').value = String(r.idx);
  $('#radarTime').textContent =
    new Date(frame.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function toggleRadarPlay() {
  if (state.radar.playing) stopRadar();
  else {
    if (!state.radar.frames.length) return;
    state.radar.playing = true;
    $('#radarPlay').textContent = '❚❚';
    if (state.radar.idx >= state.radar.frames.length - 1) showRadarFrame(0);
    state.radar.timer = setInterval(() => {
      if (state.radar.idx >= state.radar.frames.length - 1) { stopRadar(); return; }
      showRadarFrame(state.radar.idx + 1);
    }, 650);
  }
}
function stopRadar() {
  state.radar.playing = false;
  clearInterval(state.radar.timer);
  const btn = $('#radarPlay');
  if (btn) btn.textContent = '▶';
}

/* ---------------- lifecycle ---------------- */

async function refresh(force = false) {
  const btn = $('#refresh');
  btn?.classList.add('spinning');
  try {
    state.data = await fetchWeather(state.place);
    state.updatedAt = Date.now();
    save(LS.cache, { place: state.place, data: state.data, updatedAt: state.updatedAt });
    renderWeather();
    if (force) loadRadar();
  } catch {
    if (!state.data) {
      $('#hero').innerHTML = `<div class="error">Could not load weather data.<br>Check your connection and tap ↻.</div>`;
    }
  } finally {
    btn?.classList.remove('spinning');
  }
}

function init() {
  skeleton();
  renderPlace();
  initRadar();
  // Show cached data instantly, refresh in the background when stale.
  const cache = load(LS.cache, null);
  if (cache?.data && Math.abs(cache.place.lat - state.place.lat) < 0.01) {
    state.data = cache.data;
    state.updatedAt = cache.updatedAt;
    renderWeather();
  }
  if (!state.data || Date.now() - (state.updatedAt ?? 0) > 20 * 60 * 1000) refresh();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - (state.updatedAt ?? 0) > 20 * 60 * 1000) refresh();
  });
}

init();

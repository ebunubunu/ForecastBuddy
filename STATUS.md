# ForecastBuddy — project status

Built locally on 2026-12-15 as a clean standalone rebuild of the "Wetter Berlin"
web app (same UX, English UI, new name and icon). Nothing has been pushed to
GitHub; no repository and no signing key exist yet. Decisions taken
2026-12-15: the repo will be **public** (APK for everyone, via Releases), and
Muse generates the signing key, stores it as Actions secrets and hands the
owner a backup to keep.

**Text-only repo:** the project is pushed through an interface that can only
transfer UTF-8 text files, so the repo contains no binaries. The icon master
is `assets/icon.png.b64` (Base64, 1024x1024); `scripts/generate-assets.py`
(Python + Pillow) regenerates every PNG (web/README icon, launcher icons in
5 densities incl. round + adaptive foreground, all splash screens) and runs
in CI before the web build. `gradle-wrapper.jar` is likewise generated in CI
(`gradle wrapper --gradle-version <version from gradle-wrapper.properties>`);
`gradlew`/`gradlew.bat` are text and stay in the repo. All generated files
are listed in `.gitignore`.

## What exists

- Capacitor 9 + Vite web app (`src/main.js`, `src/style.css`, `src/icons.js`),
  Android project in `android/`, package `io.github.ebunubunu.forecastbuddy`.
- Features: current weather hero (temperature, animated symbol, condition,
  feels-like, H/L), sunrise/sunset/day length, detail tiles, 24 h hourly strip,
  14-day strip starting tomorrow with tap-to-expand
  morning/afternoon/evening/night, rectangular rain radar (RainViewer) with
  EUMETSAT satellite cloud layer on a CARTO/OpenStreetMap dark basemap, wide
  zoom, thin timeline with play button. Berlin default, GPS on tap, searchable
  favourites persisted in localStorage, cached forecast shown instantly.
- Icon: the chosen laughing-cloud artwork in all Android densities, adaptive
  icon (navy background `#141554`), round icon, splash screens, README and
  web favicon. Motif unchanged, only scaled/masked.
- Data only from licence-clean sources, fetched directly by the app:
  Open-Meteo (forecast + geocoding), RainViewer radar, EUMETSAT WMS satellite,
  CARTO/OSM basemap tiles (live-loaded, not cached/redistributed). System font,
  no Google Fonts, no WetterOnline, no Esri, no Muse SDK.
- `.github/workflows/build-apk.yml`: builds a release APK on push to `main`,
  on `v*` tags and manually; signs when the four secrets are set, uploads the
  APK as artifact and attaches it to a GitHub Release on tags.
- README (English) with features, sideloading/update instructions, data
  licences, non-affiliation note and roadmap; MIT `LICENSE`; `.gitignore`
  excludes keystores, build output and databases.

## Verified

- `npm install` and `npm run build` succeed; `npx cap sync android` succeeds
  and copies the web build into the Android project.
- Open-Meteo, RainViewer and EUMETSAT WMS endpoints reachable and returning the
  expected shapes (checked 2026-12-15; the shared build-machine IP then hit
  Open-Meteo's free daily limit, HTTP 429 — that is a property of this
  machine's IP, not of the app).
- Workflow YAML parses; icon files present in all densities.
- Text-only conversion verified 2026-12-15: all 29 generated PNGs deleted
  and recreated by `scripts/generate-assets.py` from `assets/icon.png.b64`,
  every file a valid PNG with the original dimensions; `npm run build`
  still succeeds and ships the regenerated icon. Repo file list
  (`repo-files.txt`, itself not committed): 43 UTF-8 text files, ~364 KB
  total, no secrets or personal data (only secret *names* in the workflow).
- DOM test of the production bundle (jsdom, synthetic Open-Meteo-shaped
  payload because of the 429 above): hero, 4 tiles, 24 hour cards, 14 day
  cards starting tomorrow, day-part expand/collapse
  (Morning/Afternoon/Evening/Night), place menu and Leaflet radar panes all
  render with zero console errors. No screenshot — no usable headless
  browser on this machine.

## Not verified / open

- **Android APK build**: no Java/Android SDK on this machine, so Gradle was
  never run. First real build happens in GitHub Actions (or Android Studio).
  compileSdk/targetSdk 37, Java 21 — the workflow installs the SDK packages.
- **On-device behaviour**: radar/satellite tile performance, GPS permission
  flow and launcher-icon appearance on the Poco F5 are untested.
- RainViewer currently returns past frames only (no nowcast frames, empty
  satellite list), so the radar animation shows roughly the last two hours;
  the cloud layer comes from EUMETSAT instead and is time-matched to the
  radar frame. If RainViewer nowcast returns, it is picked up automatically.
- Open-Meteo default model blend is used (best_match). Pure DWD ICON
  (`icon_seamless`) only provides ~7 days, which would break the 14-day
  strip; ICON is part of the blend for Germany.
- Screenshots for the README are still placeholders.

## Next steps

1. Create the public GitHub repo `ebunubunu/ForecastBuddy` and push the
   text files listed in `repo-files.txt` (generated locally, not in repo).
2. Muse generates the signing keystore once, sets the Actions secrets
   `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`, and
   gives the owner the keystore + password as a private backup; the local
   copy is deleted afterwards.
3. Push a first tag (e.g. `v0.1.0`) to trigger the signed release build,
   download the APK, sideload it on the phone and check icon, GPS, radar.
4. Add real screenshots to `docs/` and reference them in the README.
5. Later features (roadmap): GPX radar overlay, trail conditions, route
   elevation temperatures, rain nowcast, warnings, widget.

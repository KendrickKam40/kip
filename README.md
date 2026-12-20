# Kip for the web

The web version of Kip, for an Android phone (or any browser). It reads and writes the same iCloud log as the
Kip iPhone app, through Apple's CloudKit JS, and looks and works like the iPhone app.

Live at **https://kendrickkam40.github.io/kip/** once deployed (below). On the Samsung: open it in Chrome,
then menu > **Add to Home screen** (or **Install app**). It then opens full screen like an app and works offline
from its last copy of the log.

## Files

| File | What it is |
|---|---|
| `index.html` | The page: sign-in screen, app shell |
| `config.js` | **The only file to edit**: iCloud container, API token, environment, `VERSION`, `CHANGES` |
| `engine.js` | Port of `Core/Engine.swift`, `Format.swift`, `Prior.swift`, `Backup.swift` (forecast, self-tuning, sessions, summaries, backup format) |
| `model.js` | Port of `App/AppModel.swift`: every write action, undo, Kip's notes, flags, `applyRemote` with the clash rules |
| `sync.js` | iCloud sync (port of `KipSync`): record layout, incremental fetch, offline queue, conflicts |
| `app.js` | Screens and sheets (Home, feeding, Week, Day, Edit, Add, Patterns, Weight, Settings, status details) |
| `styles.css` | Colours from `Theme.swift` (light and dark), layout |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app and offline cache |
| `fonts/nunito.woff2` | Rounded font for Android (SIL Open Font License, `fonts/OFL.txt`); iPhones use SF Pro Rounded |
| `test/` | Sync tests with a mock CloudKit database, the repaired sample export |
| `tools/` | Screenshot walk-through, browser end-to-end iCloud test, forecast cross-check, icon maker |

## One-time setup

### 1. CloudKit API token (in the Apple developer account that owns the iPhone app)

1. Go to <https://icloud.developer.apple.com> > CloudKit Console > container **iCloud.app.kipbabylog.kip**.
2. Pick the environment the iPhone app uses: **Development** if Kip is installed on her iPhone from Xcode,
   **Production** if from TestFlight or the App Store.
   For Production, first deploy the schema: Schema > **Deploy Schema Changes** (the `Entry`, `Weight` and
   `Timers` record types, created by the iPhone app in Development).
3. Settings > **Tokens & Keys** > **API Tokens** > New API token:
   - Name: `Kip web`
   - Sign-in callback: **postMessage**
   - Allowed origins: `https://kendrickkam40.github.io` (add `http://localhost:8000` too if you want to test locally)
4. Copy the token into `config.js` as `API_TOKEN`, and set `ENVIRONMENT` to `'development'` or `'production'`
   to match step 2.

The token is not a secret in the usual sense (it only lets a signed-in Apple ID reach their own data in this
container, from the allowed origin), so it is fine in a public GitHub Pages repo.

### 2. The shared log

The web app signs in with **his** Apple ID and opens the log **she** shares from her iPhone
(Kip > Settings > Share with family). It uses the participant's shared database and the `KipLog` zone.

- If he already accepted the invitation on his old iPhone, nothing more to do: signing in on the web finds it.
- If not, she taps **Invite or manage** on her iPhone and sends him the link (Messages, email). He can paste the
  link into the web app (Settings > iCloud > *Open invitation*), or open it on any Apple device or at icloud.com
  while signed in with his Apple ID.
- The invitation must be to the Apple ID (email or phone) he signs in with on the web.

### 3. Deploy to GitHub Pages

```bash
# in an empty folder, signed in to GitHub as kendrickkam40
git init -b main
cp -R /path/to/kipweb/. .    # includes .gitignore, which keeps her real log (test/real-export.json) and the
                             # screenshots out of the repo: a Pages repo on a free account is public
git add . && git status      # check that no export or screenshot is listed
git commit -m "Kip web 1.0.0"
gh repo create kendrickkam40/kip --public --source . --push
gh api -X POST repos/kendrickkam40/kip/pages -f "source[branch]=main" -f "source[path]=/"
```

(or on github.com: repo **Settings > Pages > Deploy from a branch > main / (root)**). The site appears at
`https://kendrickkam40.github.io/kip/` within a minute or two. Every path in the app is relative, so it works
under `/kip/`.

## Keeping the web app in step with the iPhone app

1. When the iPhone app changes, port the change: behaviour in `engine.js` / `model.js` / `sync.js` (they follow
   the Swift files function by function, with the same names), screens in `app.js`.
2. Add an entry at the top of `CHANGES` in `config.js` saying which iOS change it mirrors, and bump `VERSION`.
3. Commit and push. Phones pick up the new version the next time Kip is opened: `index.html` and `config.js`
   are fetched network-first, and the service worker's cache is named after `VERSION`, so old files are dropped.

Never change the iCloud record layout on one side only (record types, `json` and `modified` fields, key names in
the JSON). Both apps must agree on it.

## How sync works (same as the iPhone app)

- Zone `KipLog`. Records: `Entry` (name = entry id), `Weight` (name = `w-` + id), `Timers` (name = `timers`).
- Field `json` (Bytes): the UTF-8 JSON of the Swift struct, same key names. Field `modified` (Date/Time): when
  that device made the change.
- Changes made here are queued in the browser (they survive going offline and reloading) and sent ~0.4 s later.
  Fetches are incremental (sync token) on open, when the app comes back to the screen, on focus, and every 30 s.
- A clash on the same record: the newer `modified` wins. Two feeds started on both phones at once: the one that
  started first wins on both, and the other phone says "A feed was already running from the other phone".
  Duplicate sleeps with the same start keep the smallest id.
- Settings (birthday, minimums) stay on each phone, as on the iPhone.

## Testing

```bash
TZ=Australia/Sydney node --test test/sync.test.js     # sync layer against a mock CloudKit database
python3 -m http.server 8765 &                         # then, with python playwright and Chrome:
python3 tools/shots.py                                # screenshots of every screen, light and dark, with layout checks
python3 tools/e2e_cloud.py                            # browser end-to-end with a fake CloudKit JS
TZ=Australia/Sydney python3 tools/forecast_check.py test/real-export.json <ms>   # forecast cross-check
```

**Try without iCloud** on the sign-in screen runs a demo that keeps its log in the browser only (Settings >
*Use iCloud instead* leaves it). Handy for trying the app or importing a backup.

## Not on the web

Live Activities and Lock Screen widgets, the feed-window notification, the automatic backup folder, and
inviting people (done on the iPhone). Export backup downloads (or shares) a `kip-backup-YYYY-MM-DD.json` in the
same format the iPhone app imports.

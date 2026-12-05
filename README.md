# Wilds Set Search

An offline armor set search for Monster Hunter Wilds, in English and Latin
American Spanish. You pick the skills you want, and it lists armor sets with
the decorations already filled in. It runs in the browser and installs as an
app on Android and Windows.

**Open it:** <https://vidanj.github.io/WildsSetSearch/>

**Status: beta.** Everything below works. Before version 1.0 I'm still
checking the results against other set builders and in the game, and
reviewing the Spanish text. Game data: version 1.041.

## What it does

- **Search:** pick skills by name in English or Spanish (accents optional),
  with their levels. Set the weapon from the list or by hand (slots and
  skills). Choose which talismans to use (none, craftable, your own or both),
  which decorations (all, only yours, or none), an armor rarity range, and
  pieces to limit a part to or to leave out.
- **Results:** the sets found (up to 500 per search), with defense, free
  slots and talisman at a glance. Sort by defense, any resistance, rarity,
  free slots or extra skills. Sorting by resistance, rarity or extra skills
  orders only the sets found, because the search skips pieces that another
  piece beats on the chosen skills, slots and defense. Each set's details
  show every skill level, set and group bonuses, and which decoration goes
  in which slot. "Add more skills" lists the skills you could still add to
  the same search.
- **My gear:** your appraised talismans, and how many of each decoration you
  own. A decoration is marked "Enough for max" once you own enough copies to
  max its skills, so you can stop counting it.
- **Saved:** keep searches and sets, rename them, and open them again later.
- **Offline:** after you agree to save an offline copy (about 1.2 MB), the
  app works with no connection.
- Before showing a set, the app checks it again with a second, simpler
  calculation that shares no code with the search.

## Install it

**Android (Chrome)**

1. Open <https://vidanj.github.io/WildsSetSearch/>.
2. When the app asks, choose **Save for offline use**.
3. Choose **Install app**: in that message, in Settings, or in Chrome's
   menu. Google Play may check the app first, which can take a minute.
   Then **Wilds SS** appears with your other apps.

**Windows (Edge or Chrome)**

1. Open <https://vidanj.github.io/WildsSetSearch/>.
2. When the app asks, choose **Save for offline use**.
3. Choose **Install app** in Settings, or the install icon at the right of
   the address bar. The app opens in its own window and appears in the Start
   menu as **Wilds Set Search**.

**Other browsers:** the app works in a browser tab. Firefox can keep the
offline copy too; the app's Install app button doesn't appear there.

When a new version is ready, the app says so; choose **Reload** to use it.

## Your data

There's no account, and nothing you enter leaves your device: your
talismans, decoration counts, saved searches and saved sets stay in this
browser. Clearing the site's data in the browser deletes them.

To keep a copy or move to another device, use **Settings → Backup**:
**Export backup** saves a file, and **Import backup** reads one back. The
app reminds you when you have changes that aren't in a backup yet.

## Supported browsers

Chrome and Edge 98 or later, on Android and Windows. Older browsers get a
message asking to update. Recent Firefox works in a tab. I haven't tested
Safari.

## Develop

You need Python 3.12+ (dev server and data pipeline) and Node 22+ (tests
and tools). There is nothing to install: the project has no third-party
dependencies.

```sh
python tools/serve.py --open                     # http://127.0.0.1:8000/WildsSetSearch/
node --test                                      # app core and solver tests
python -m unittest discover -s pipeline/tests    # data pipeline tests
node tools/bench.js                              # solver timings on reference searches
node tools/check-build.js <file.json>            # compare other builders' sets with ours
```

The service worker serves the app from its cache. While you edit, tick
DevTools → Application → Service workers → "Bypass for network".

After you change anything under `app/`, run `node tools/precache.js` to
refresh the service worker's file list. If you forget, the tests fail.

## Game data

The app ships its own copy of the game data in `app/data/<game version>/`.
The data pipeline in `pipeline/` generates it (Python standard library only):

```sh
python -m pipeline.build              # rebuild from the pinned sources (cached after the first run)
python -m pipeline.build --offline    # same, without any network access
```

Each build also writes a report to `pipeline/reports/<game version>.md`.
The report lists every record the pipeline dropped and why, and the result
of the cross-check against Kiranico. Never edit the generated files by hand:
fix the pipeline or `pipeline/overrides/<game version>.json` and rebuild.

## Credits

- **Game data:** [mhdb-wilds-data](https://github.com/LartTyler/mhdb-wilds-data)
  by LartTyler (GPL-3.0), the data behind the
  [Monster Hunter Wilds Database](https://docs.wilds.mhdb.io). It is built with
  REMSG_Converter by dtlnor, ree-pak-gui by eigeen and MHWS-Editor by
  Synthlight.
- **Cross-check:** [Kiranico](https://mhwilds.kiranico.com), used to verify
  names, slots, skills and defense.
- Monster Hunter Wilds, its game text and its game data are © CAPCOM.

## License

Copyright (C) 2026 Vid Anj

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version.

This program is distributed in the hope that it will be useful, but WITHOUT
ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

You should have received a copy of the GNU General Public License along with
this program (see [LICENSE](LICENSE)). If not, see
<https://www.gnu.org/licenses/>.

This is an unofficial fan project. It isn't affiliated with or endorsed by
Capcom.

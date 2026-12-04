# Wilds Set Search

An offline armor set search for Monster Hunter Wilds, in English and Latin
American Spanish. You pick the skills you want, and it lists armor sets with
the decorations already filled in. It installs as an offline web app (PWA) on
Windows and Android.

**Status: early development.** The app shell installs and works offline, but
the set search isn't built yet.

## Run it locally

You need Python 3.12+ (dev server and data pipeline) and Node 22+ (tests
only). There is nothing to install: the project has no third-party
dependencies.

```sh
python tools/serve.py --open                     # http://127.0.0.1:8000/WildsSetSearch/
node --test                                      # app core tests
python -m unittest discover -s pipeline/tests    # data pipeline tests
```

The service worker serves the app from its cache. While you edit, tick
DevTools → Application → Service workers → "Bypass for network".

After you change anything under `app/`, run `node tools/precache.js` to
refresh the service worker's file list. If you forget, the tests fail.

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

Monster Hunter Wilds, its game text and its game data are © CAPCOM. This is an
unofficial fan project. It isn't affiliated with or endorsed by Capcom.

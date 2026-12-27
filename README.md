# Brick Studio

[**AGPL-3.0-or-later**](NOTICE) · [Full licence text](LICENSE)

Write programs for LEGO MINDSTORMS EV3 in blocks or Python. Compile and
run them on a connected EV3, or practice offline. The
[website](https://aacchhee.github.io/brickstudio/) also includes interactive
building guides. The [classroom guide](classroom/README.md) covers the web
editor and [Brick Studio](STUDIO.md) covers Windows, Android and VS Code.

See [checking the cables](classroom/README.md#check-the-actual-cables) for physical port scans, simulation and Run. The guide reader uses the released robot directories from EV3 Models. It lists unfinished and proprietary designs on a separate page.

## Build from source

Use Python 3.10 or newer, Node.js and Quarto 1.9.35. From the repository root:

```sh
git clone --branch v1.1.1 --depth 1 https://github.com/aacchhee/ev3-models.git .deps/ev3-models
python -m pip install -r requirements.txt .
npm --prefix studio ci --ignore-scripts --no-audit
npm --prefix classroom ci --ignore-scripts --no-audit
npm --prefix studio run build
python classroom/build.py
```

The site is in `build/quarto/_site`. The desktop and Android builds share
the editor bundle in `studio/dist/native-editor`. With an existing model
checkout, set `EV3_MODELS_SOURCE` to its path to use it for a local build.

```sh
python -m unittest discover -s tests
node studio/node_modules/playwright/cli.js install chromium
npm --prefix studio test
node classroom/test.cjs
```

The workflows under [Actions](https://github.com/aacchhee/brickstudio/actions)
verify the site and apps. [Publish Brick Studio](https://github.com/aacchhee/brickstudio/actions/workflows/publish.yml)
deploys a tested revision to GitHub Pages. A version tag builds and tests both
native apps before attaching them to the GitHub release.

## Licences and source

Brick Studio's own code is licensed under [AGPL-3.0-or-later](NOTICE).
The EV3 library and Christoph Gaukel’s [ev3_dc](ev3-dc-notice.txt) remain
under [GPL-3.0-or-later](GPL-3.0.txt). See section 13 of both licences.
Keep the source link pointing to the exact version served, including any
changes and build instructions. See [drawing credits and licences](https://github.com/aacchhee/ev3-models/blob/main/DRAWINGS.md).

The project
uses [EV3 Library](https://github.com/aacchhee/ev3-libs) for compilation
and hardware integration and [EV3 Models](https://github.com/aacchhee/ev3-models)
for building guide source.

[Record measurements and save CSV](classroom/README.md#record-measurements)
from the connected EV3. Bench validation is still pending.

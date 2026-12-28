"""Build the installed fallback and the Pages update feed from the same web sources."""
import base64
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

from ev3libs.build_resources import stage_web_backend
from studio.execution import PLAN_VERSION

ROOT = Path(__file__).resolve().parents[1]
FEED = ROOT / 'build/app-v1'
RUNTIME = ('pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm', 'pyodide-lock.json', 'python_stdlib.zip')


def contract():
    # The source revision identifies what was compiled. Only the two interfaces
    # determine whether an installed shell can use this release.
    library = (ROOT / 'requirements.txt').read_text().splitlines()[0].rsplit('@', 1)[1]
    return dict(bridge=1, execution=PLAN_VERSION, library=library)


def compiler_archive(path):
    """Reproducible bytes keep an unchanged compiler out of incremental updates."""
    generated = ROOT / 'android/generated'
    if not (generated / 'studio/api.py').is_file():
        raise RuntimeError('Stage the local Python sources first')

    class Archive(ZipFile):
        def writestr(self, name, data):
            super().writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)

    with Archive(path, 'w') as archive:
        for source in sorted(generated.rglob('*.py')):
            archive.writestr(source.relative_to(generated).as_posix(), source.read_text(encoding='utf8'))
        archive.writestr('studio-runtime.json', json.dumps(contract()))
        return stage_web_backend(archive)


def guide_index(editor, revision):
    # The app ships the reader and a small inventory, never the pictures.
    # Pages serves exactly the same inventory, with a tiny change indicator.
    folder = editor.parent / 'editor'
    reader = (folder / 'build.html').read_text(encoding='utf8')
    pictures = {}
    for path in sorted((folder / 'illustrations').rglob('*')):
        if path.is_file() and path.suffix in ('.webp', '.png'):
            data = path.read_bytes()
            pictures[path.relative_to(folder).as_posix()] = [sha256(data).hexdigest(), len(data)]
    index = dict(reader=sha256(reader.encode()).hexdigest(), readerBytes=len(reader.encode()), pictures=pictures)
    data = json.dumps(index, separators=(',', ':')).encode()
    info = dict(id=sha256(data).hexdigest(), revision=revision, size=len(data))
    (FEED / (info['id'] + '.json')).write_bytes(data)
    (FEED / 'guides.json').write_text(json.dumps(info), encoding='ascii')
    # Load this local script only on first use of Build guides.
    book = dict(**info, **index, html=reader)
    (editor / 'book.js').write_text('window.studioBook=' + json.dumps(book, ensure_ascii=False) + ';',
                                    encoding='utf8', newline='\n')


def stage():
    editor = ROOT / 'studio/dist/native-editor'
    if FEED.exists():
        shutil.rmtree(FEED)
    FEED.mkdir(parents=True)
    runtime = ROOT / 'classroom/node_modules/pyodide'
    if not (runtime / 'pyodide.js').is_file():
        raise RuntimeError('Run npm --prefix classroom ci before building the apps')
    compiler_archive(FEED / 'compiler.zip')
    assets = {'compiler.zip': (FEED / 'compiler.zip').read_bytes()}
    (FEED / 'compiler.zip').unlink()
    for name in RUNTIME:
        assets[name] = (runtime / name).read_bytes()
    for path in sorted(editor.rglob('*')):
        if path.is_file() and (path.name == 'index.html' or path.suffix in ('.js', '.css')):
            assets[path.relative_to(editor).as_posix()] = path.read_bytes().replace(b'\r\n', b'\n')
            path.unlink()
    files = {}
    for name, data in assets.items():
        digest = sha256(data).hexdigest()
        files[name] = [digest, len(data)]
        (FEED / (digest + '.bin')).write_bytes(data)
    # Source time is stable across retries, unlike build time. An exported source
    # tree can still build a fallback but cannot publish a newer revision.
    try:
        revision = int(subprocess.check_output(
            ['git', 'log', '-1', '--format=%ct'], cwd=ROOT, stderr=subprocess.DEVNULL))
    except (OSError, ValueError, subprocess.CalledProcessError):
        revision = 0
    guide_index(editor, revision)
    manifest = dict(**contract(), revision=revision, files=files)
    (FEED / 'manifest.json').write_text(json.dumps(manifest), encoding='utf8')
    # Classic scripts can read the installed seed from a locked-down file WebView.
    # A file:// fetch or a service worker would require privileges we don't need.
    with (editor / 'seed.js').open('w', encoding='ascii') as script:
        script.write('window.studioSeed=')
        json.dump(dict(manifest=manifest, data={key: base64.b64encode(value).decode('ascii')
                                              for key, value in assets.items()}), script)
        script.write(';\n')
    for name in ('index.html', 'shell.js', 'engine.js', 'updates.js'):
        shutil.copyfile(ROOT / 'studio/shell' / name, editor / name)


if __name__ == '__main__':
    stage()

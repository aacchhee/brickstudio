"""Read the installed editor from each of the downloaded distributions."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from PyInstaller.archive.readers import CArchiveReader

files = ('index.html', 'shell.js', 'engine.js', 'updates.js', 'seed.js')
previous = {
    'BrickStudio-Windows.zip': 'b11ec1665a40f9c2edbb76ab018fb9587a27c7de17ff518373ffc592718960da',
    'BrickStudio-Android.apk': 'ef3c0dc44e56bf5393fef10408d5bf4c386235e7c5eb8a3146f7617035974a7b',
}


def extract(folder):
    for name in previous:
        digest = sha256((folder / name).read_bytes()).hexdigest()
        print(digest, folder / name)
        if folder.name == 'previous' and digest != previous[name]:
            raise ValueError(f'Unexpected previous build of {name}')
    windows, android = folder / 'windows', folder / 'android'
    windows.mkdir()
    android.mkdir()
    with ZipFile(folder / 'BrickStudio-Windows.zip') as archive:
        if archive.namelist() != ['BrickStudio.exe']:
            raise ValueError('Expected one executable')
        exe = archive.extract('BrickStudio.exe', folder)
    bundle = CArchiveReader(exe)
    paths = {path.replace('\\', '/'): path for path in bundle.toc}
    with ZipFile(folder / 'BrickStudio-Android.apk') as archive:
        for name in files:
            (windows / name).write_bytes(bundle.extract(paths['studio/dist/native-editor/' + name]))
            (android / name).write_bytes(archive.read('assets/' + name))


if __name__ == '__main__':
    extract(Path('current'))
    if Path('previous/BrickStudio-Android.apk').exists():
        extract(Path('previous'))

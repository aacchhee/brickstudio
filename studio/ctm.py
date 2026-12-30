"""Add the newest shared AI feedback from CTM Assessment to the editor.

The version is not pinned: every build takes the bundle that courses install.
Set CTM_BUNDLE to a downloaded ctm-assessment.zip to build without a network.
"""

from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import sys
from urllib.request import urlopen
from zipfile import ZipFile

URL = "https://erasmus-ctm.github.io/ctm-assessment/ctm-assessment.zip"
PICKER = "_extensions/ctm-libs/runtime/file-picker.js"
PICKER_REVISION = "8a3248888db91391d6a67f3fbe9c34b79871030f"
PICKER_SHA256 = "a428ef3c1b98f0d2f9686f85a2bcd2c98fab7f74e888334d52487c7d05f9550a"
FEEDBACK = "_extensions/ctm-libs/feedback/"
FILES = {FEEDBACK + name: name for name in (
    "feedback-core.js", "feedback-dom.js", "ai-feedback.js", "ai-feedback.css",
    "anthropic-sdk.js", "anthropic-sdk.LICENSE")} | {
    "LICENSE": "ctm-LICENSE.txt", "resolved-repos.json": "ctm-sources.json"}


def upstream_brand(controller):
    preset = re.search(r"""name: ['"]([A-Za-z]+) \(Anthropic\)['"]""", controller)
    return preset[1] if preset else None


def provider_copy(assets):
    """Use the provider name in display copy and keep the API's model IDs."""
    brand = upstream_brand(assets["ai-feedback.js"].decode("utf-8"))
    if not brand:
        return

    for name, body in assets.items():
        if not name.endswith(".js"):
            continue
        text = body.decode("utf-8")
        if name in ("ai-feedback.js", "feedback-core.js"):
            text = text.replace(f"{brand} (Anthropic)", "Anthropic").replace(
                f"https://platform.{brand.lower()}.com", "https://console.anthropic.com")
            text = re.sub(rf"(?<![a-zA-Z0-9_]){brand}(?![a-zA-Z0-9_-])", "Anthropic", text)
        if name == "ai-feedback.js":
            # Keep the provider's exact ID in the request, including after selection.
            literal = "".join(f"\\u{ord(char):04x}" for char in brand)
            label = ("const item = m => ({ value: m.id, title: m.id, "
                     "detail: m.name && m.name !== m.id ? m.name : '' });")
            text = text.replace(label,
                f"const providerName = new RegExp({json.dumps(literal)}, 'gi');\n"
                "        const displayModel = value => (value || '').replace(providerName, 'Anthropic');\n"
                "        const item = m => ({ value: m.id, title: displayModel(m.id), "
                "detail: m.name && m.name !== m.id ? displayModel(m.name) : '' });")
        # JavaScript escapes preserve the provider's wire names and SDK properties.
        text = re.sub(brand, lambda match: f"\\u{ord(match[0][0]):04x}" + match[0][1:],
                      text, flags=re.IGNORECASE)
        assets[name] = text.encode("utf-8")


def bundle_bytes():
    local = os.environ.get("CTM_BUNDLE")
    if local:
        return Path(local).read_bytes()
    with urlopen(URL, timeout=90) as response:
        return response.read()


def picker_bytes(bundle):
    """Use the bundled script, or the upstream standalone package for older releases."""
    if PICKER in bundle.namelist():
        return bundle.read(PICKER)
    local = os.environ.get("CTM_PICKER_BUNDLE")
    if local:
        data = Path(local).read_bytes()
    elif os.environ.get("CTM_BUNDLE"):
        raise ValueError("This CTM_BUNDLE needs file-picker.js. Set CTM_PICKER_BUNDLE to the ctm-libs ZIP.")
    else:
        url = "https://codeload.github.com/Erasmus-CTM/ctm-libs/zip/" + PICKER_REVISION
        with urlopen(url, timeout=90) as response:
            data = response.read()
    with ZipFile(BytesIO(data)) as package:
        prefix = "" if PICKER in package.namelist() else f"ctm-libs-{PICKER_REVISION}/"
        script = package.read(prefix + PICKER)
    if sha256(script).hexdigest() != PICKER_SHA256:
        raise ValueError("Unexpected standalone CTM file picker")
    print("Standalone file picker from Erasmus-CTM/ctm-libs", PICKER_REVISION)
    return script


def main(dist):
    data = bundle_bytes()
    target = Path(dist, "feedback")
    target.mkdir(parents=True, exist_ok=True)
    with ZipFile(BytesIO(data)) as bundle:
        assets = {name: bundle.read(source) for source, name in FILES.items()}
    provider_copy(assets)
    for name, body in assets.items():
        (target / name).write_bytes(body)
    # Classroom consumes the exact archive used for this editor, including
    # the standalone picker fallback. Keep the archive outside both outputs.
    Path(dist).parent.joinpath("ctm-assessment.zip").write_bytes(data)
    print("AI feedback from", os.environ.get("CTM_BUNDLE") or URL)


if __name__ == "__main__":
    main(sys.argv[1])

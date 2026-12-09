"""Install integrity-checked browser runtime and create a load-unpacked extension ZIP."""
from pathlib import Path
import base64, hashlib, io, sys, tarfile, urllib.request, zipfile

root = Path(__file__).resolve().parents[1]
src = root / "extension"
vendor = src / "vendor"
vendor.mkdir(exist_ok=True)
url = "https://registry.npmjs.org/@huggingface/transformers/-/transformers-3.8.1.tgz"
raw = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else urllib.request.urlopen(url, timeout=90).read()
digest = "tsTk4zVjImqdqjS8/AOZg2yNLd1z9S5v+7oUPpXaasDRwEDhB+xnglK1k5cad26lL5/ZIaeREgWWy0bs9y9pPA=="
if hashlib.sha512(raw).digest() != base64.b64decode(digest):
    raise ValueError("Runtime checksum mismatch")
with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
    for name in ["LICENSE", "dist/transformers.min.js", "dist/ort-wasm-simd-threaded.jsep.mjs", "dist/ort-wasm-simd-threaded.jsep.wasm"]:
        (vendor / Path(name).name).write_bytes(archive.extractfile("package/" + name).read())
with zipfile.ZipFile(root / "CaptionRelay-Chrome.zip", "w", zipfile.ZIP_DEFLATED) as out:
    for f in sorted(src.rglob("*")):
        if f.is_file(): out.write(f, f.relative_to(src))

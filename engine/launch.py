"""Select a compatible Windows Python, install once, and start the local engine."""
import hashlib
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REQUIREMENTS = HERE / "requirements.txt"


def interpreter():
    if (3, 10) <= sys.version_info[:2] <= (3, 13) and struct.calcsize("P") == 8:
        return Path(sys.executable)
    candidates = []
    for version in ("3.13", "3.12", "3.11", "3.10"):
        if shutil.which("py"):
            candidates.append(["py", "-" + version])
        path = Path(os.environ["LOCALAPPDATA"]) / "Programs" / "Python" / ("Python" + version.replace(".", "")) / "python.exe"
        if path.is_file():
            candidates.append([str(path)])
    if shutil.which("python"):
        candidates.append(["python"])
    probe = ("import struct,sys; print(sys.executable); "
             "sys.exit(0 if (3,10) <= sys.version_info[:2] <= (3,13) and struct.calcsize('P')==8 else 1)")
    for command in candidates:
        check = subprocess.run([*command, "-c", probe], capture_output=True, text=True)
        if check.returncode == 0:
            return Path(check.stdout.strip())
    raise RuntimeError("Install 64-bit Python 3.13, 3.12, or 3.11 from python.org, then run Start-Captions.cmd again.")


def main():
    root = Path(os.environ["LOCALAPPDATA"]) / "CaptionRelay"
    root.mkdir(parents=True, exist_ok=True)
    import msvcrt
    with (root / "engine.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            print("Caption Relay is already starting or running. Open it from your media tab.", flush=True)
            return 0
        return start_engine(root)


def start_engine(root):
    venv = root / "venv"
    python = venv / "Scripts" / "python.exe"
    if not python.is_file():
        launcher = interpreter()
        print("Creating a private Python environment...", flush=True)
        subprocess.run([str(launcher), "-m", "venv", str(venv)], check=True)
    stamp = venv / "caption-requirements.sha256"
    signature = hashlib.sha256(REQUIREMENTS.read_bytes()).hexdigest()
    if not stamp.exists() or stamp.read_text(encoding="ascii").strip() != signature:
        print("Installing the speech and translation libraries...", flush=True)
        subprocess.run([str(python), "-m", "pip", "install", "--disable-pip-version-check",
                        "--only-binary=:all:", "-r", str(REQUIREMENTS)], check=True)
        stamp.write_text(signature, encoding="ascii")
    env = dict(os.environ, HF_HOME=str(root / "models"))
    return subprocess.call([str(python), str(HERE / "server.py")], env=env)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f"\nSetup stopped. {error}", file=sys.stderr)
        sys.exit(1)

"""Build the two downloads next to the static Listen page."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent


def package(archive, source, folder, files):
    with ZipFile(root / archive, "w", compression=ZIP_DEFLATED) as output:
        for filename in files:
            entry = ZipInfo(f"{folder}/{filename}")
            entry.create_system = 3
            entry.external_attr = (0o100755 if filename.endswith(".command") else 0o100644) << 16
            output.writestr(entry, (root / source / filename).read_bytes(), compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    package("listen-youtube.zip", "extension", "Listen YouTube",
            ("manifest.json", "bridge.js", "worker.js"))
    package("listen-mac.zip", "mac", "Listen Broadcast",
            ("Install.command", "Info.plist", "ListenBroadcast.swift"))

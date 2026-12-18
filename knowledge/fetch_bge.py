"""Opt-in download of the two public BGE files, with a pinned digest."""
from hashlib import sha256
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

PROJECT = Path(__file__).resolve().parent.parent
DEFAULT_DIR = PROJECT / "runtime" / "kbmodels"
BASE = "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master/"
FILES = {
    "onnx/model_quantized.onnx": "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc",
    "tokenizer.json": "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26",
}


def fetch(target_dir: Path):
    target_dir.mkdir(parents=True, exist_ok=True)
    for remote, expected in FILES.items():
        dest = target_dir / Path(remote).name
        if dest.exists():
            if sha256(dest.read_bytes()).hexdigest() != expected:
                raise ValueError(f"现有文件校验失败，已保留原文件。请改用空目录。{dest}")
            print("已校验", dest.name)
            continue
        with urlopen(BASE + remote, timeout=90) as response:
            payload = response.read(32 * 1024 * 1024)
        if sha256(payload).hexdigest() != expected:
            raise ValueError(f"下载校验失败，未写入文件。{dest.name}")
        with NamedTemporaryFile(dir=target_dir, delete=False) as tmp:
            tmp.write(payload)
        Path(tmp.name).replace(dest)
        print("已下载并校验", dest.name)


if __name__ == "__main__":
    fetch(Path(os.getenv("CIVIC_KB_DIR", DEFAULT_DIR)).resolve())

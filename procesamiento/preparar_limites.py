"""Descarga y comprueba la edición ADM2 usada para el piloto."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen
import os

ROOT = Path(os.environ.get("COBERTURA_WORKDIR", Path(__file__).parent / "trabajo")).resolve()
URL = (
    "https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/main/"
    "releaseData/gbOpen/PAN/ADM2/geoBoundaries-PAN-ADM2.geojson"
)
EXPECTED_SHA256 = "6e2a4f8bee99da875e95089878244409b69e8139e2203e396d8e5125696dbd7f"
BLOCK = 1024 * 1024


def digest(path):
    checksum = sha256()
    with path.open("rb") as incoming:
        while data := incoming.read(BLOCK):
            checksum.update(data)
    return checksum.hexdigest()


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    output = ROOT / "adm2.json"
    if output.exists() and digest(output) == EXPECTED_SHA256:
        print(f"Límites verificados: {output}")
        return

    temporary = None
    try:
        checksum = sha256()
        with urlopen(URL, timeout=45) as response, NamedTemporaryFile(dir=ROOT, delete=False) as target:
            temporary = Path(target.name)
            while data := response.read(BLOCK):
                checksum.update(data)
                target.write(data)
        if checksum.hexdigest() != EXPECTED_SHA256:
            raise ValueError(
                "La edición publicada de geoBoundaries cambió. "
                "Usa la edición original PAN-ADM2-35544464 para reproducir el piloto."
            )
        temporary.replace(output)
        print(f"Límites verificados: {output}")
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    main()

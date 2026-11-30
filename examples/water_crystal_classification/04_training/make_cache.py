from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
from tqdm import tqdm

SRC = Path("data/images/5K")
DST = Path("data/images/5K_1344x896")
SIZE = (1344, 896)

def convert(src):
    dst = DST / (src.stem + ".jpg")
    img = Image.open(src)
    portrait = img.height > img.width
    if not dst.exists():
        img.draft("RGB", SIZE)
        img.convert("RGB").resize(SIZE, Image.LANCZOS).save(dst, quality=95)
    return portrait

if __name__ == "__main__":
    DST.mkdir(exist_ok=True)
    files = sorted(p for p in SRC.iterdir() if p.suffix.lower() in {".jpg", ".jpeg"})
    with ProcessPoolExecutor() as pool:
        portrait = list(tqdm(pool.map(convert, files, chunksize=16), total=len(files)))
    print("images written:", len(list(DST.glob("*.jpg"))))
    print("portrait images:", sum(portrait))
    
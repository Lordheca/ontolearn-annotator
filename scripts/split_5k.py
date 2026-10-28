"""Split the 5K high-res dataset into annotated zips of PER_ZIP images.

Each zip: the images at its root + labels.csv (image_name;label) with the rows of those
images only. Images are shuffled with a fixed seed so every zip mixes the classes.
JPEGs are stored without compression (ZIP_STORED). A zip is written as .partial and
renamed when complete, so a re-run skips finished zips.
Usage: python3 split_5k.py <client_demo_dir> <first_part> <last_part>
"""
import csv, os, random, sys, zipfile

PER_ZIP, SEED = 250, 42
demo, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
src = os.path.join(demo, "5K_EPP_High_Res")
out = os.path.join(demo, "5K_EPP_High_Res_zips")
os.makedirs(out, exist_ok=True)

with open(os.path.join(demo, "5k_epp_dataset.csv"), encoding="utf-8-sig") as f:
    rows = list(csv.reader(f, delimiter=";"))[1:]
label_of = {name.lower(): label for name, label in rows}

images = sorted(f for f in os.listdir(src) if not f.startswith(".") and f.lower().endswith((".jpg", ".jpeg")))
random.Random(SEED).shuffle(images)
parts = [images[i:i + PER_ZIP] for i in range(0, len(images), PER_ZIP)]
total = len(parts)

# Manifest of the whole split (written once).
manifest = os.path.join(out, "manifest.csv")
if not os.path.exists(manifest):
    with open(manifest, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["zip", "image_name", "label"])
        for n, part in enumerate(parts, 1):
            for name in part:
                w.writerow([f"epp_5k_part_{n:02d}_of_{total}.zip", name, label_of.get(name.lower(), "")])

for n in range(first, min(last, total) + 1):
    part = parts[n - 1]
    name = f"epp_5k_part_{n:02d}_of_{total}.zip"
    final = os.path.join(out, name)
    if os.path.exists(final):
        print(f"{name}: already done"); continue
    tmp = final + ".partial"
    labels = [(img, label_of[img.lower()]) for img in part if img.lower() in label_of]
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED, allowZip64=True) as z:
        z.writestr("labels.csv", "image_name;label\n" + "".join(f"{i};{l}\n" for i, l in labels))
        for img in part:
            z.write(os.path.join(src, img), img)
    os.replace(tmp, final)
    print(f"{name}: {len(part)} images, {len(labels)} labels, {os.path.getsize(final)/1e9:.2f} GB", flush=True)
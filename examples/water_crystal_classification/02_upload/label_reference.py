"""Reference output of upload.py's label-file logic (TICKET-F1-13).

src/lib/zip-labels.ts is a port of read_label_file and match_labels; both must give the
same result on the same file. This prints what upload.py gives, as JSON, and the
"reference" test of src/lib/__tests__/zip-labels.test.ts compares it with the port:

    python3 label_reference.py <label file (.csv/.xlsx)> <folder of images> > reference.json
    ZIP_LABELS_REFERENCE=$PWD/reference.json npx vitest run src/lib/__tests__/zip-labels.test.ts

The image names are the folder's image files, sorted (both sides get the same list).
"""
import json
import os
import sys

# upload.py reads these at import time; nothing is sent anywhere.
for name in ("PLATFORM_URL", "PROJECT_ID", "API_KEY"):
    os.environ.setdefault(name, "unused")

from upload import IMAGE_EXTENSIONS, match_labels, read_label_file  # noqa: E402


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    label_file, folder = sys.argv[1], sys.argv[2]
    names = sorted(
        name for name in os.listdir(folder)
        if os.path.splitext(name)[1].lower() in IMAGE_EXTENSIONS
    )
    entries = read_label_file(label_file)
    if entries is None:
        raise SystemExit(f"{label_file}: no image_name / label columns")
    labels, problems, counts = match_labels(entries, [(name, None) for name in names])
    json.dump(
        {
            "labelFile": os.path.abspath(label_file),
            "names": names,
            "rows": len(entries),
            "labels": labels,
            "problems": problems,
            "counts": counts,
        },
        sys.stdout,
        ensure_ascii=False,
        indent=1,
    )


if __name__ == "__main__":
    main()
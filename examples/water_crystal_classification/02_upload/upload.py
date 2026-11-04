import hashlib
import json
import mimetypes
import os
import tempfile
import time
import zipfile
import csv
import re

import openpyxl
import requests
from PIL import Image

def required_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"Environment variable {name} is required")
    return value


platformUrl = required_env("PLATFORM_URL").rstrip("/")
projectId = required_env("PROJECT_ID")
apiKey = required_env("API_KEY")
headers = {"Authorization": f"Bearer {apiKey}"}

IMAGE_EXTENSIONS = {".jpg",".jpeg",".png", ".gif", ".bmp", ".webp", ".tiff"}
# Label file of an annotated zip: at the zip root, columns image_name;label
# (or the client's own headers, Img_name / Label).
LABEL_EXTENSIONS = {".csv", ".xlsx"}
NAME_HEADERS = {"image_name", "img_name"}
LABEL_HEADERS = {"label"}
# Problems are stored as entries {"code": ..., "file": ...} (TICKET-F1-14); the UI builds
# the sentence in the user's language. Codes and fields: src/lib/source-problems.ts.
# At most this many entries of one label-file list are stored, plus one MORE entry with
# the rest; the totals are in the labels summary. Per-image problems are never capped.
MAX_LISTED = 15
POLL_SECONDS = 20

def log(message):
    # flush=True: in a container the line must reach `docker compose logs` at once.
    print(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}", flush=True)

def patch_source(source_id, payload):
    response = requests.patch(
        f"{platformUrl}/api/v1/projects/{projectId}/sources/{source_id}",
        data=json.dumps(payload),
        headers=headers,
    )
    response.raise_for_status()


def send_error(source_id, message, failure_code="UNEXPECTED", detail=None):
    """Mark the Source FAILED. failure_code is NOT_A_ZIP or UNEXPECTED (the UI translates
    it, with detail in small text); message stays in English for the logs and for
    Sources stored before TICKET-F1-14."""
    log(f"Source {source_id} FAILED: {message}")
    status_info = {"message": message, "failure": problem(failure_code, detail=detail)}
    try:
        patch_source(source_id, {"status": "FAILED", "statusInfo": status_info})
    except requests.RequestException as e:
        log(f"Error: could not mark source {source_id} as FAILED: {e}")


def list_files(root):
    """Split everything extracted under root into images and skipped files.

    Returns (images, skipped). images is a list of (name, absolute_path) where name is
    the path relative to root (so files in sub-folders keep a readable name). macOS
    metadata (__MACOSX/, ._*), hidden files (.DS_Store) and Excel lock files (~$*) are ignored silently.
    """
    images, skipped = [], []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d != "__MACOSX"]
        for filename in filenames:
            # Hidden files, and the lock file Excel leaves next to an open workbook.
            if filename.startswith(".") or filename.startswith("~$"):
                continue
            absolute = os.path.join(dirpath, filename)
            name = os.path.relpath(absolute, root)
            if os.path.splitext(filename)[1].lower() in IMAGE_EXTENSIONS:
                images.append((name, absolute))
            else:
                skipped.append(name)
    return images, skipped

def normalize_code(value):
    """Turn a raw class code into its canonical text.

    Same rules as datasets/epp_dataset/prepare_labels.py (kept in sync by hand; the
    worker does not import from the dataset folder): numbers to text, spaces and
    trailing dots removed, "3.0" -> "3".
    """
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    code = re.sub(r"\s+", "", str(value)).strip(".")
    if re.fullmatch(r"\d+\.0", code):
        code = code[:-2]
    return code

def label_root(names):
    """The folder that counts as the zip root when looking for the label file.

    Compressing a folder (Windows "Compress to ZIP", macOS "Compress") leaves that
    folder as the only entry at the root of the zip. In that case its contents count
    as the root. Otherwise the root is the zip root itself ("").
    """
    tops = {name.split(os.sep, 1)[0] for name in names}
    if len(tops) == 1 and all(os.sep in name for name in names):
        return next(iter(tops))
    return ""


def split_label_files(skipped, root=""):
    """Separate the label file candidates (at the zip root, see label_root) from the other skipped files."""
    candidates = [
        name for name in skipped
        if os.path.dirname(name) == root and os.path.splitext(name)[1].lower() in LABEL_EXTENSIONS
    ]
    others = [name for name in skipped if name not in candidates]
    return candidates, others


def read_csv_rows(path):
    # utf-8-sig drops the BOM that Excel adds. Names and codes are ASCII, so text in
    # another encoding (for example Shift-JIS in an extra column) is replaced, not fatal.
    with open(path, newline="", encoding="utf-8-sig", errors="replace") as f:
        lines = f.read().splitlines()
    if not lines:
        return []
    delimiter = ";" if lines[0].count(";") >= lines[0].count(",") else ","
    return list(csv.reader(lines, delimiter=delimiter))

def read_xlsx_rows(path):
    # First sheet only. data_only reads the values of the cells, not their formulas.
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        return [list(row) for row in workbook.worksheets[0].iter_rows(values_only=True)]
    finally:
        workbook.close()


def parse_label_rows(rows):
    """Return [(image_name, code), ...], or None if the two columns are missing."""
    rows = iter(rows)
    header = [str(cell).strip().lower() if cell is not None else "" for cell in next(rows, [])]
    name_col = next((i for i, h in enumerate(header) if h in NAME_HEADERS), None)
    label_col = next((i for i, h in enumerate(header) if h in LABEL_HEADERS), None)
    if name_col is None or label_col is None:
        return None

    entries = []
    for row in rows:
        name = row[name_col] if name_col < len(row) else None
        code = normalize_code(row[label_col] if label_col < len(row) else None)
        if name is None or not str(name).strip() or not code:
            continue
        entries.append((str(name).strip(), code))
    return entries


def read_label_file(path):
    if os.path.splitext(path)[1].lower() == ".xlsx":
        return parse_label_rows(read_xlsx_rows(path))
    return parse_label_rows(read_csv_rows(path))

def problem(code, **fields):
    """One entry of statusInfo.problems. Fields that are None are left out."""
    return {"code": code, **{key: value for key, value in fields.items() if value is not None}}


def capped(entries, code):
    """Keep the first MAX_LISTED entries of a label-file list and replace the rest with
    one MORE entry. Same rule as capProblems in src/lib/source-problems.ts."""
    if len(entries) <= MAX_LISTED:
        return entries
    return entries[:MAX_LISTED] + [problem("MORE", of=code, count=len(entries) - MAX_LISTED)]

def match_labels(entries, images):
    """Match label rows to images by file name (case-insensitive, folders ignored).

    Returns (labels, problems, counts). labels maps an image name, as in `images`, to its code.
    A file name that is ambiguous on either side gets no label and is reported.
    """
    rows_by_key = {}  # file name in lower case -> the name as written and its codes
    for image_name, code in entries:
        file_name = os.path.basename(image_name.replace("\\", "/"))
        row = rows_by_key.setdefault(file_name.lower(), {"name": file_name, "codes": set()})
        row["codes"].add(code)

    names_by_key = {}
    for name, _ in images:
        names_by_key.setdefault(os.path.basename(name).lower(), []).append(name)

    labels, conflicts, same_name, not_in_zip = {}, [], [], []
    for key, row in rows_by_key.items():
        names = names_by_key.get(key, [])
        if len(row["codes"]) > 1:
            # One file name with several labels: none is applied.
            conflicts.append(problem("LABEL_CONFLICT", file=row["name"], codes=sorted(row["codes"])))
        elif len(names) > 1:
            # Several images share the file name: the label is applied to none of them.
            same_name.append(problem("LABEL_SAME_NAME", files=sorted(names)))
        elif names:
            labels[names[0]] = next(iter(row["codes"]))
        else:
            not_in_zip.append(problem("LABEL_NOT_IN_ZIP", file=row["name"]))

    # Stored without expert category.
    without_label = [
        problem("LABEL_MISSING", file=name)
        for key, names in names_by_key.items()
        if key not in rows_by_key
        for name in names
    ]

    problems = (
        capped(conflicts, "LABEL_CONFLICT")
        + capped(same_name, "LABEL_SAME_NAME")
        + capped(not_in_zip, "LABEL_NOT_IN_ZIP")
        + capped(without_label, "LABEL_MISSING")
    )
    counts = {
        "notInZip": len(not_in_zip),
        "withoutLabel": len(without_label),
        "conflicts": len(conflicts) + len(same_name),
    }
    return labels, problems, counts

def check_readable(path):
    """Raise if PIL cannot decode the file as an image. The file itself is never changed:
    the original bytes are what gets stored (the inference worker resizes on its own)."""
    with Image.open(path) as image:
        image.load()


def upload_image(source_id, name, path, expert_code=None):
    """POST one image to the platform.

    Returns (problem, expert). problem is None or a problem entry. expert is "STORED",
    "UNKNOWN_CODE", or None when no code was sent or the image was not stored."""
    content_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
    with open(path, "rb") as f:
        response = requests.post(
            f"{platformUrl}/api/v1/projects/{projectId}/sources/{source_id}/files",
            files={"file": (os.path.basename(name), f, content_type)},
            data={"expertCode": expert_code} if expert_code else None,
            headers=headers,
        )
    # labelLost is only written when the image had a label that is now lost.
    label_lost = True if expert_code else None
    if response.status_code == 409 and response.json().get("code") == "DUPLICATE":
        existing = response.json()["existing"]["name"]
        return problem("DUPLICATE", file=name, other=existing, labelLost=label_lost), None
    if response.status_code == 400:
        # The platform refused this image (too large, unsupported extension...): report
        # it and go on with the rest of the zip instead of failing the whole source.
        try:
            body = response.json()
            route_code, reason = body.get("code"), body.get("error") or response.text
        except ValueError:
            route_code, reason = None, response.text
        code = route_code if route_code in ("TOO_LARGE", "UNSUPPORTED_TYPE") else "REFUSED"
        return problem(code, file=name, detail=reason[:500], labelLost=label_lost), None
    response.raise_for_status()

    expert = response.json().get("expertCategory")
    if not expert:
        return None, None
    if expert["stored"]:
        return None, "STORED"
    return problem("UNKNOWN_CODE", file=name, classCode=expert["code"]), "UNKNOWN_CODE"


def process_source(source):
    source_id = source["id"]
    patch_source(source_id, {"status": "PROCESSING"})

    # Everything happens in a temporary directory that is removed on exit, success or
    # not: nothing is left in the worker's working directory.
    with tempfile.TemporaryDirectory() as workdir:
        zip_path = os.path.join(workdir, "source.zip")
        extract_dir = os.path.join(workdir, "source")

        # Download through the authenticated proxy (File Storage Remediation Plan, Step 4)
        download = requests.get(
            f"{platformUrl}/api/files/{source['fields'][0]['id']}", headers=headers
        )
        download.raise_for_status()
        with open(zip_path, "wb") as f:
            f.write(download.content)

        if not zipfile.is_zipfile(zip_path):
            send_error(source_id, "The file is not a zip file", "NOT_A_ZIP")
            return

        with zipfile.ZipFile(zip_path, "r") as zip_ref:
            zip_ref.extractall(extract_dir)

        images, skipped = list_files(extract_dir)
        root = label_root([name for name, _ in images] + skipped)
        label_files, skipped = split_label_files(skipped, root)
        problems = [problem("NOT_IMAGE", file=name) for name in skipped]

        labels = {}  # image name -> class code given by the expert
        label_summary = None  # filled in when one label file was read
        if len(label_files) > 1:
            problems.append(problem("LABEL_FILE_MULTIPLE", files=sorted(label_files)))
        elif label_files:
            try:
                entries = read_label_file(os.path.join(extract_dir, label_files[0]))
            except Exception as e:
                entries = None
                problems.append(
                    problem("LABEL_FILE_UNREADABLE", file=label_files[0], detail=str(e)[:500])
                )
            else:
                if entries is None:
                    problems.append(problem("LABEL_FILE_COLUMNS", file=label_files[0]))
            if entries is not None:
                labels, label_problems, counts = match_labels(entries, images)
                problems.extend(label_problems)
                label_summary = {"file": label_files[0], "rows": len(entries), **counts}

        # Dedupe inside the zip on the bytes as extracted: the original file, which is
        # also what the server checksums, so both dedupe levels agree.
        unique = {}  # checksum -> (name, path)
        for name, path in images:
            try:
                check_readable(path)
            # PIL.UnidentifiedImageError is an OSError; DecompressionBombError is not.
            except (OSError, ValueError, Image.DecompressionBombError) as e:
                # PIL's message names the temporary path; show the name inside the zip.
                detail = str(e).replace(path, name)[:500]
                problems.append(problem("UNREADABLE", file=name, detail=detail))
                continue
            with open(path, "rb") as f:
                checksum = hashlib.md5(f.read()).hexdigest()
            if checksum in unique:
                problems.append(problem("DUPLICATE_IN_ZIP", file=name, other=unique[checksum][0]))
                continue
            unique[checksum] = (name, path)

        # Dedupe against the platform happens server-side (409 DUPLICATE).
        # stored counts expert labels stored; images_stored counts DataFiles created.
        stored, unknown_code, images_stored = 0, [], 0
        for name, path in unique.values():
            image_problem, expert = upload_image(source_id, name, path, labels.get(name))
            if expert == "STORED":
                stored += 1
            elif expert == "UNKNOWN_CODE":
                unknown_code.append(image_problem)
            elif image_problem:
                # Duplicate of an image already in the project, or refused: not stored
                problems.append(image_problem)
                continue
            images_stored += 1
        # Per-image problems: never capped (the user needs every file name).
        problems.extend(unknown_code)

    status_info = {"problems": problems}
    if label_summary is not None:
        # Labels that had an image but were not stored for another reason: conflicting
        # rows, images sharing a file name, duplicate or unreadable images.
        not_applied = label_summary.pop("conflicts") + len(labels) - stored - len(unknown_code)
        label_summary.update(stored=stored, unknownCode=len(unknown_code), notApplied=not_applied)
        status_info["labels"] = label_summary
    patch_source(source_id, {"status": "COMPLETED", "statusInfo":status_info})


    # One line per source, never one per image. The problem count includes the
    # MORE entries of capped lists (one each).
    summary = f"Source {source_id} COMPLETED: {images_stored} images stored, {len(problems)} problems"
    if label_summary is not None:
        summary += (
            f"; labels from {label_summary['file']}: {label_summary['stored']} stored, "
            f"{label_summary['unknownCode']} unknown code, {label_summary['notApplied']} not applied"
        )
    log(summary)

def main():
    log(
        f"Upload worker started: project {projectId}, platform {platformUrl}, "
        f"polling every {POLL_SECONDS} s"
    )
    while True:
        try:
            response = requests.get(
                f"{platformUrl}/api/v1/projects/{projectId}/sources?status=PENDING",
                headers=headers,
            )
            response.raise_for_status()
            sources = response.json()
        except (requests.RequestException, ValueError) as e:
            log(f"Error: could not list pending sources: {e}")
            sources = []

        for source in sources:
            # Only zip uploads are processed here, on purpose: a source of any other
            # type (single image, small batch) is completed by the platform itself.
            # Zip detection by extension: TICKET-zip-detection-by-extension.md.
            if source["type"]["name"] != "zip-file":
                continue
            # The field value is the storage key of the zip (the original file name
            # is not kept by the platform).
            log(f"Processing source {source['id']} ({source['fields'][0]['value']})")
            try:
                process_source(source)
            except Exception as e:
                send_error(
                    source["id"],
                    f"Unexpected error while processing the zip: {e}",
                    detail=str(e)[:500],
                )

        time.sleep(POLL_SECONDS)

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
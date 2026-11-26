# TICKET F1-10 — Research: model prediction on an area drawn inside a crystal

| | |
|---|---|
| **Status** | Open. **Rewritten 2026-11-16** (decision 27, replaces decision 15): research only, owned by Elliot after 2026-11-20, in phases. **Phase 0 done at the visit of 2026-11-20** (answers in §3; new rule for sub-category codes in §3.1). A future feature: Elliot may start it. |
| **Created** | 2026-10-26 (rewritten 2026-11-16) |
| **Owner** | Elliot (after 2026-11-20). Miguel: phase 0 questions at the 2026-11-20 visit. |
| **Complexity** | Research. No fixed time-box until phase 0 says how many images Emoto Lab can review (§6). |
| **Depends on** | F1-01 (crops from the original image); the inference worker's DINOv3 model (*New Workflow* ticket 09, integrated 2026-11-10/11). Phase 2 depends on phase 0. |
| **Origin** | Proposal of Prof. Frederic Andres, plus a question from Emoto Lab at the 2026-10-23 visit (P3, priority Medium). **Not an Emoto Lab process**: see §1. |
| **Migration** | No. **No production code.** |

---

## 0. How to pick this up

Read §1 and §2 first: the ticket changed on 2026-11-16 and the 2026-10-26 text (decision 15) no longer applies. The vocabulary (crystal, sub-category, image-level answer) is explained in the V1 handover, section 4.

---

## 1. Background (corrected 2026-11-16)

- **Where sub-categories come from.** The sub-category part of the annotation workflow ("More crystals?" and "Sub-categories?" in the YAML) was proposed by Prof. Frederic Andres before the current team joined. There was never a requirements study with Emoto Lab: it is his initiative to speed up Emoto Lab's research.
- **Why they make sense.** Inside an irregular crystal, smaller areas can belong to different categories. One sample gives many photos, at different layers, each with different crystals (seen by Miguel at Emoto Lab). The workflow already captures this: for irregular crystals it asks for sub-categories, each one a rectangle (`select_subsection_area`) with one or more classes from `sub_crystal_classes` (every class except the two irregular parents and "No crystal"). Internal names keep "subsection"; the UI says "sub-categories" (F1-05).
- **What Emoto Lab asked (2026-10-23).** Whether they could select an area inside a crystal and get a prediction for it, with the classes that exist today. That is **classification of an area the user draws**, not detection (the model finding the areas by itself). Nobody asked for detection.
- **What the professor wants.** Use the Annotator to classify and re-classify images so the data trains the model and makes it more precise, depending less on the experts.
- **No area-level data exists.** Emoto Lab's hand-annotated photos give one category for the **whole crystal**; none marks a specific area. So there is ground truth for a crystal crop (the expert's category), but **none for sub-category areas**.
- **The model.** The inference worker runs DINOv3 ViT-L + a linear probe (scikit-learn, `.joblib`), 26 classes, input 448×672, trained on **whole images**. It has never seen crops.
- **EXIF orientation (found in F1-01).** 8 of the 5K originals carry orientation 6 or 8 (list in F1-01 §10). The Annotator shows them rotated, so their regions are in the rotated image, while PIL ignores the tag. Always `ImageOps.exif_transpose(Image.open(path))` before cropping.
- Region coordinates are pixels of the original image (F1-01).

---

## 2. The problem

Can the current model name an area that a user draws inside a crystal, well enough to help Emoto Lab? There is no ground truth for such areas, so the research must (1) measure what can be measured (crops of whole crystals), and (2) create the first sub-category data through the Annotator, validated by Emoto Lab's expert.

**Out of scope:** detection (the model finding sub-categories and their position by itself), a button in the Annotator, any production code. Detection is listed in the handover as a possible next step once sub-category data exists.

---

## 3. Phases

### Phase 0 — Validate with Emoto Lab and the professor (done at the visit of 2026-11-20)

Answers (notes by Miguel Angel Hernandez Camacho from the visit):

1. Is the need "the user draws an area inside a crystal and the model names it with the current 26 classes"?
   - **Yes.** The area is drawn in the **sub-categories step** of the workflow and the model classifies it with the existing 26 classes. It is a future feature. Example shown: test image `200191220642.png` (expected **2.4 Multiple Irregulars**), in which Katsumata-san (Emoto Lab's water-crystal expert) identified **12 sub-categories**.
2. Which classes are valid for a sub-category area?
   - Prof. Andres first stressed keeping only irregular classes as sub-categories, but the example contained a **1.2 (Hexagon), a regular class**. So **any of the 26 classes** can be a sub-category. How such a sub-category is named and coded: §3.1.
3. Who in Emoto Lab reviews the predictions, and how many images?
   - **The expert reviews the predictions.** No number of images was set.
4. Is the goal to retrain the whole-image classifier, an area classifier, or both?
   - **The model keeps the 26 classes**: no new class is created for training. A sub-category found in an image is given back to the model with its base class (a regular crystal inside a 2.4 is a 1.2 for the model), in the future.

### 3.1 New rule agreed at the visit: sub-category codes carry their parent's prefix

- A sub-category's code is the **parent's code + the class code**, and its name inherits the parent's: a Hexagon (1.2) inside a Multiple Irregulars (2.4) becomes **"2.4.1.2 Hexagon multiple irregular"**.
- **For users and the platform:** this composed category is created and **shown in the Dashboard**.
- **For the model:** it stays the base class (1.2). Nothing new is added to the model's classes.

**Open issue to settle before building it:** the composed code collides with the existing hierarchy. `2.4.1` already exists (*Multiple Simple Plates*, a child of 2.4), so `2.4.1.2` reads as a child of 2.4.1, not as "a 1.2 inside a 2.4". The same happens for every code that starts with `1.` inside a `2.4` or `1.7` parent. A separator that cannot appear in class codes would remove the ambiguity (for example `2.4/1.2` or `2.4 › 1.2`). To agree with Prof. Andres and Emoto Lab.

**This rule is platform work, not research:** it changes how sub-categories are stored or displayed and what the Dashboard counts, so it needs **its own ticket** (not covered by this research ticket, which stays without production code). The research phases below do not depend on it.

### Phase 1 — Crop of the main crystal (Elliot; can start right after 2026-11-20)

Measurable: the expert's category applies to the whole crystal.

1. In a **separate project** (not the demo project), upload ~200 images with expert category, stratified by class (rare classes: as many as exist).
2. In the Annotator, draw one area around the main crystal of each image (annotating with the current workflow is enough).
3. Export script: areas + expert category + original image (from storage); crop with a small margin, after `exif_transpose`.
4. Run the crops through the worker's preprocessing and the current DINOv3 probe → top 3. Compare with the expert category: top-1 / top-3 per class group, next to the whole-image numbers for the same images.
5. If time allows: a linear probe trained on crop features (cross-validated), to see whether crops need their own head.

Answers: does a model trained on whole images still work on a crop? If it fails here, it will fail on smaller areas.

### Phase 2 — Sub-category areas, reviewed by Emoto Lab (Elliot; after phase 0)

No ground truth: Emoto Lab's expert creates it by reviewing.

1. In the same separate project, ~20 *Multiple Irregulars* images (or the number agreed in phase 0). Draw sub-category areas in the Annotator (workflow as is).
2. The script crops them and predicts top 3 (same model as phase 1). `200191220642.png` with its 12 sub-categories identified by Katsumata-san is the first reference case.
3. Emoto Lab's expert marks each prediction right / wrong and gives the right class when wrong (a simple sheet or screenshots with the crop and the top 3; no platform change).
4. Keep the reviewed areas and classes: they are the **first real sub-category data**.

### Phase 3 — Cost

Milliseconds per prediction on the demo laptop, CPU and GPU (the worker's container runs on CPU today). Target to use it live in the Annotator: < 1 s; otherwise asynchronous.

### Write-up

One page in §7: numbers of phases 1 and 2, cost, recommendation (go / not yet / what data is needed), and a sketch of how it would appear in the Annotator ("Suggest for this area" after drawing, shown like the existing suggestions). A few visual examples (crop, true class, top 3) for an Emoto Lab visit.

---

## 4. Constraints

- Scripts and notebook under `examples/water_crystal_classification/04_area_research/`, not wired to the platform.
- Separate project for the research areas, so they do not mix with the demo data.
- Crops always from the original, after `exif_transpose`.
- Same model and preprocessing as the inference worker (DINOv3 probe), so the numbers say what the platform would do.

---

## 5. Decisions

| # | Question | Decision | Rationale |
|---|---|---|---|
| 15 | Scope (2026-10-24) | **Replaced by 27.** One-week time-box after the 2026-10-30 visit; prototype crop → classifier → top 3, compared with the real sub-categories. | Assumed Emoto Lab had a manual sub-category process to show; it does not. |
| 27 | Scope, owner and data (2026-11-16, Miguel Angel Hernandez Camacho) | (1) Research only: predictions for phase 2 come from a script and are shown to the expert; no Annotator button. (2) The 2026-11-20 visit is used to validate the need with Emoto Lab and the professor (phase 0). (3) Elliot owns it after 2026-11-20, in phases; phase 1 needs no lab input. (4) Areas are drawn in the Annotator with the current workflow, in a separate project. | No area-level data exists and the need was never validated; the Annotator already captures sub-categories, which is the professor's goal (the platform produces the training data). |

---

## 6. Deliverables

- [ ] Phase 0 answers in §3.
- [ ] Export script and prototype under `04_area_research/`.
- [ ] Phase 1 results table (crop vs whole image, per class group).
- [ ] Phase 2 review by Emoto Lab's expert, kept as data.
- [ ] Cost per prediction (CPU / GPU).
- [ ] One-page write-up with the recommendation in §7, and visual examples.

---

## 7. Findings (fill in)

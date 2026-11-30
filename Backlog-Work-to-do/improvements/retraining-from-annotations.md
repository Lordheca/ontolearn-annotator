# Retrain the model from the platform's annotations

| | |
|---|---|
| **Status** | Proposed design, not built (as of 2026-11-26). |
| **Size** | Large (design + scripts). |
| **Related** | Handover section 5; `../pending/F1-10-subcategory-prediction-research.md`; `../pending/subcategory-composed-codes.md`. |

## Goal

Annotating and re-classifying images in the platform should improve the model, so the system depends less on the experts (Prof. Frederic Andres). Two paths were discussed:

- **Continuous learning** (Emoto Lab's view): whatever images are in the system, when an annotator gives a category different from the model's, that correction should eventually reach the model.
- **One-time retrain with the 20K dataset** (no expert categories): classify it with the current model, check that every image falls in one of the 26 classes, send it to **HeadWork** (a research centre) to validate the model's classes, and use the result for a new training with more irregular-crystal images.

## Today

The flow goes one way only: 5K CSV → `04_training` scripts (frozen DINOv3 embeddings → linear probe → 5-fold cross-validation → `.joblib`) → inference worker → `ML` suggestions. Nothing exports the platform's annotations to a training set. Since the backbone is frozen, retraining only fits the probe (minutes); the expensive part is the embeddings, which can be cached.

## Proposed path

1. **Export** from the platform: images and their label in the training format (`image_name;label`). The true label is the **annotator's** (`USER`). Sub-categories go back with their **base class** (a Hexagon inside a 2.4 is a 1.2). Open question: the model classifies whole images but annotations are per crystal; for an image with several crystals, use the main crystal, leave it out, or train on crops (links to F1-10).
2. **Merge sources** with a priority rule: annotator labels first; externally validated labels (HeadWork) where there is no annotation.
3. **Evaluate the same way** (macro-F1 and top-3, same folds) before publishing a new model; only then change `MODEL_VERSION` (which reclassifies every image; old predictions are kept).

Not agreed yet: the trigger (proposal: once the 5K are annotated) and who runs it (proposal: the intern in charge). Quality votes are not used for training; they are metadata.

## Done when

- An export script produces a training CSV from a project, with the rules above.
- A retrained probe is evaluated against the current one with the same protocol, and the decision to publish it is recorded.

# Sub-categories get a composed code and name (parent + class)

| | |
|---|---|
| **Status** | Open, not designed yet (as of 2026-11-26). |
| **Origin** | Agreed with Emoto Lab and Prof. Frederic Andres at the visit of 2026-11-20 (see `F1-10-subcategory-prediction-research.md`, section 3.1). |
| **Size** | Medium: platform work (display, Dashboard counts); a migration only if the composed code is stored. |
| **Depends on** | The open issue below being settled first. |

## Problem

Inside an irregular crystal (`1.7` Singular Irregular or `2.4` Multiple Irregulars), the annotator marks sub-categories: smaller areas, each with one of the 26 classes, regular ones included. Today a sub-category is shown with its plain class (`1.2 Hexagon`), so nothing says it was found inside a `2.4`.

Agreed rule: a sub-category's code carries its parent's prefix and its name inherits the parent's. A Hexagon (`1.2`) inside a Multiple Irregulars (`2.4`) becomes **"2.4.1.2 Hexagon multiple irregular"**.

- **Users and the platform** see the composed category, and the **Dashboard** counts it.
- **The model** keeps the base class (`1.2`): no new class is added for training.

## Open issue (settle before building)

The composed code collides with existing classes. `2.4.1` already exists (*Multiple Simple Plates*, a child of `2.4`), so `2.4.1.2` reads as a child of `2.4.1`, not as "a 1.2 inside a 2.4". The same happens for every `1.x` class inside a `2.4` or a `1.7`.

Options to propose to Prof. Andres and Emoto Lab: a separator that never appears in class codes (`2.4/1.2`, `2.4 › 1.2`, `2.4[1.2]`), or a separate "inside" field instead of a composed code.

## What is known

- Sub-categories are saved as `USER` annotations nested under their crystal (`parentIndex` in the snapshot, `parentKey` = the crystal's `crystalKey`).
- The English class name is the stored value and the workflow YAML compares it; translations are display only. A composed name must therefore be **display only** too, or the YAML filters break.
- Japanese names come from `classes.csv` (`name_ja`): the composed name needs a Japanese form too (to agree with Emoto Lab).

## Decisions to take

1. Code format (open issue above).
2. Computed for display only, or stored (migration)?
3. Which screens show it: Annotator, Annotations table, preview modal, history, Dashboard.
4. How the Dashboard counts it: per composed category, per base class, or both.

## Done when

- The agreed format shows on every screen listed in decision 3, in English, French and Japanese.
- The Dashboard counts composed categories as agreed.
- The model's export (see `../improvements/retraining-from-annotations.md`) still gives the base class.
- `npx tsc --noEmit` stays at the baseline; `npm test` passes.

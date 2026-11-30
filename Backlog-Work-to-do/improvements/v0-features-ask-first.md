# V0 features not used by the crystal workflow: ask, then decide

| | |
|---|---|
| **Status** | Open. Decided at the V1 cleanup (2026-11-23): **ask their expected function first**, then keep, finish or remove them. |
| **Size** | Small to ask; the follow-up depends on the answers. |

## What they are

These came with V0 and are still in the menus, but nothing in the V1 workflow uses them:

| Feature | Where | State |
|---|---|---|
| **Playground** | Project menu → Playground; `01_playground` worker (TensorFlow) | Uploads one image and shows a prediction from the **old V0 model**. Its upload validation refuses the original photos (< 2 MB, case-sensitive extension). Not updated to DINOv3. |
| **Tasks** | Project menu → Tasks (`/projects/[slug]/tasks`) | V0 task list; the V1 annotation work happens in *Annotations*. |
| **Viewer** | `/projects/[slug]/viewer` | V0 image-segmentation viewer. |
| **FlowBuilder** | *Settings → Tasks* | A static mock of a node editor: hardcoded nodes, no load, no save (see Matéo's TODO, item 8). |
| **Headwork toggle** | *Settings → Integrations* | A "Use Headwork" switch and a `HEADWORK` destination with nothing behind them (Matéo's TODO, item 9). Files from earlier interns about Headwork exist and were not reviewed. |

## Questions (to Prof. Frederic Andres, and Emoto Lab where relevant)

1. Is the Playground meant for Emoto Lab (try one photo with the model), for the team, or not needed? If needed, it must move to the DINOv3 worker.
2. Do Tasks and the Viewer have a use that Annotations does not cover?
3. Is a node-based workflow editor still wanted? (It needs the workflow engine gaps in Matéo's TODO, P1, closed first.)
4. What should the Headwork integration do, now that the 20K dataset will be sent to HeadWork for validation? Is it the same thing?

## Done when

Each feature has a written decision (keep as is / finish / remove) and, where needed, its own ticket. Removing one means its page, menu link, components, server code, translations and tests.

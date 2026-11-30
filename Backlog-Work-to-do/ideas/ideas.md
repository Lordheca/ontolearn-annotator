# Ideas (not requested yet)

Worth keeping; none is planned. Status as of 2026-11-26.

- **Pagination with the 20K dataset.** With 5K images the Dashboard, Data and Annotations pages load in ~3–3.6 s, so there is no server pagination (the Annotations table paginates in the browser only). Measure again with the 20K; paginate any page that goes over ~6–8 s.
- **Sub-category detection.** A detector (YOLO-type) that finds the sub-category areas by itself. Not requested; only worth studying once F1-10 has produced annotated areas to train on.
- **Agreement between experts.** During a presentation, Cohen's kappa was suggested to measure how much the experts agree on quality. Voting is majority-only today, with one known expert.
- **Jump to any step when editing.** Reopening an annotation replays every step, and *Go back* undoes one step at a time; changing something early means going back step by step. No complaint so far; Emoto Lab may edit every week.

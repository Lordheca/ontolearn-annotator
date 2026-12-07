/**
 * Test accuracy of each model version, shown on the Dashboard's model card (it replaced
 * the expert/model agreement in F1-22). Add one line per model put into production.
 * epp26-v1: 0.669 is the best checkpoint (model_best.keras) on the test split
 *   (eval_model.py, removed in V1); 0.645 is the last epoch (model.keras).
 * dinov3-vitl16-448x672-v1: 0.723 is the mean top-1 accuracy of 5-fold
 *   cross-validation on the EPP 5K set (examples/water_crystal_classification/04_training/evaluate_cv.py), not the
 *   same split as epp26-v1.
 * dinov3-vitl16-448x672-ts1: the same probe with temperature scaling (T = 1.435, fitted on
 *   out-of-fold predictions); T changes confidences only, so accuracy is unchanged.
 * dinov3-vitl16-224x336-ft1: the fast model (last 4 of 24 blocks fine-tuned at 224x336,
 *   T = 1.301); 0.714 is the mean top-1 of 5-fold cross-validation (dinov3-eval/finetune.py).
 */
export const MODEL_TEST_ACCURACY: Record<string, number> = {
  "epp26-v1": 0.669,
  "dinov3-vitl16-448x672-v1": 0.723,
  "dinov3-vitl16-448x672-ts1": 0.723,
  "dinov3-vitl16-224x336-ft1": 0.714,
};
/** F1-23: the model the inference worker reports running; else the newest prediction's. */
export function activeOrNewest(active: string | null | undefined, newest: string | null): string | null {
  return active && active.trim() ? active : newest;
}

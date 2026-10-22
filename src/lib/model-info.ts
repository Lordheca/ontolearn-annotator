/**
 * Test-set accuracy of each model version (eval_model.py), shown on the Dashboard next
 * to the live agreement with the expert. Add one line per model put into production.
 * epp26-v1: 0.669 is the best checkpoint (model_best.keras); 0.645 is the last epoch (model.keras).
 */
export const MODEL_TEST_ACCURACY: Record<string, number> = {
  "epp26-v1": 0.669,
};
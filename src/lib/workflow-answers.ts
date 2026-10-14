// Rules applied to the answers of one annotated item (a crystal, a sub-section) before
// they are saved. Pure, so it can be tested without the database.

type Answer = { type: string; payload: unknown };

/** The dotted paths of a payload's leaves: { crystal: { class: "X" } } -> ["crystal.class"]. */
function leafPaths(value: unknown, prefix = ""): string[] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, child]) =>
      leafPaths(child, prefix ? `${prefix}.${key}` : key)
    );
  }
  return prefix ? [prefix] : [];
}

/**
 * When two `choice` answers of the same item write the same field, only the later one
 * is kept. A refinement step that stores into the field of the step before it (crystal
 * class, then the more specific class) therefore leaves only the most specific answer,
 * which is also what the workflow context holds. Other answers are kept in order.
 */
export function keepLatestAnswers<T extends Answer>(answers: T[]): T[] {
  const fieldOf = (answer: T) => leafPaths(answer.payload).sort().join("|");

  return answers.filter((answer, index) => {
    if (answer.type !== "choice") return true;
    const field = fieldOf(answer);
    if (!field) return true;
    return !answers
      .slice(index + 1)
      .some((later) => later.type === "choice" && fieldOf(later) === field);
  });
}
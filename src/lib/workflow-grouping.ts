export type GroupableEvent = { type: string; payload: any; parentState?: string };

export type AnnotationGroup<T extends GroupableEvent = GroupableEvent> = {
  parentState?: string;
  annotations: T[];
};

export function groupAnnotationsByContext<T extends GroupableEvent>(events: T[]): AnnotationGroup<T>[] {
  const groups: AnnotationGroup<T>[] = [];
  let currentGroup: AnnotationGroup<T> | null = null;

  for (const event of events) {
    if (event.type === "yes_no") {
      continue;
    }

    if (event.type === "area") {
      if (currentGroup && currentGroup.annotations.length > 0) {
        groups.push(currentGroup);
      }
      currentGroup = { parentState: event.parentState, annotations: [event] };
    } else {
      // A choice met before the first area is about the image as a whole (a global
      // classification, an overall rating): it opens an image-level group.
      if (!currentGroup) {
        currentGroup = { annotations: [] };
      }
      currentGroup.annotations.push(event);
    }
  }

  if (currentGroup && currentGroup.annotations.length > 0) {
    groups.push(currentGroup);
  }

  return groups;
}

export function extractClassesFromPayload(payload: unknown, knownClassNames: Set<string>): string[] {
  const found: string[] = [];

  const visit = (value: unknown) => {
    if (typeof value === "string") {
      if (knownClassNames.has(value) && !found.includes(value)) {
        found.push(value);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      Object.values(value).forEach(visit);
    }
  };

  visit(payload);
  return found;
}
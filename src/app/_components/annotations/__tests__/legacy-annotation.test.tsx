import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { LegacyAnnotation } from "../legacy-annotation";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";

// The preview dialog is not under test: render only its trigger.
vi.mock("@/app/_components/annotations/aoi-preview-modal", () => ({
  default: ({ trigger }: { trigger: React.ReactNode }) => <div>{trigger}</div>,
}));

function renderLegacy() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <LegacyAnnotation imageUrl="/api/files/x" title="x.jpg" aois={[]} annotationCount={2} lastAnnotated={null}>
        <div data-testid="annotator">Annotator</div>
      </LegacyAnnotation>
    </NextIntlClientProvider>
  );
}

afterEach(() => vi.restoreAllMocks());

describe("LegacyAnnotation", () => {
  it("shows the current annotation and the choice to annotate again, not the Annotator", () => {
    renderLegacy();
    expect(screen.getByText("View current annotation")).toBeInTheDocument();
    expect(screen.getByText("Annotate again (replaces the current annotation)")).toBeInTheDocument();
    expect(screen.queryByTestId("annotator")).not.toBeInTheDocument();
  });

  it("does nothing when the confirmation is declined", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderLegacy();
    fireEvent.click(screen.getByText("Annotate again (replaces the current annotation)"));
    expect(screen.queryByTestId("annotator")).not.toBeInTheDocument();
  });

  it("opens the Annotator once confirmed, saying nothing is replaced until saving", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderLegacy();
    fireEvent.click(screen.getByText("Annotate again (replaces the current annotation)"));
    expect(screen.getByTestId("annotator")).toBeInTheDocument();
    expect(screen.getByText(/replaced only when you save/)).toBeInTheDocument();
  });
});
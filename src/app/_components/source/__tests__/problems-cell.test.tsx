import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Source } from "@prisma/client";
import en from "@/messages/en.json";
import ja from "@/messages/ja.json";
import { ProblemsCell } from "../problems-cell";

const source = (status: Source["status"], statusInfo: unknown) =>
    ({
        id: "s1",
        name: "crystals.zip",
        status,
        statusInfo,
        uploadedAt: new Date("2026-11-04T06:00:00Z"),
    }) as unknown as Source;

const renderCell = (s: Source, locale = "en", messages: any = en) =>
    render(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Tokyo">
            <ProblemsCell source={s} />
        </NextIntlClientProvider>
    );

describe("ProblemsCell", () => {
    it("shows a dash when there is nothing to report", () => {
        renderCell(source("COMPLETED", { problems: [] }));
        expect(screen.getByText("—")).toBeTruthy();
    });

    it("counts every file, MORE included, and lists them by heading", () => {
        renderCell(
            source("COMPLETED", {
                problems: [
                    { code: "DUPLICATE", file: "IMG_0012.JPG", other: "IMG_0003.JPG", labelLost: true },
                    { code: "LABEL_MISSING", file: "IMG_0100.JPG" },
                    { code: "MORE", of: "LABEL_MISSING", count: 42 },
                    "an old English sentence",
                ],
            })
        );
        fireEvent.click(screen.getByRole("button", { name: "45 problems" }));

        expect(screen.getByText("crystals.zip")).toBeTruthy();
        expect(screen.getByText("Images already in this project (1)")).toBeTruthy();
        expect(screen.getByText(/Same image as IMG_0003\.JPG/)).toBeTruthy();
        expect(screen.getByText(/Its expert category was not applied/)).toBeTruthy();
        expect(screen.getByText("Images without a row in the label file (43)")).toBeTruthy();
        expect(screen.getByText("… and 42 more")).toBeTruthy();
        expect(screen.getByText("Other (1)")).toBeTruthy();
        expect(screen.getByText("an old English sentence")).toBeTruthy();
    });

    it("shows why a Source failed, translated", () => {
        renderCell(source("FAILED", { message: "The file is not a zip file", failure: { code: "NOT_A_ZIP" } }), "ja", ja);
        expect(screen.getByText("このファイルはzipファイルではありません。")).toBeTruthy();
    });

    it("shows the English message of a Source that failed before F1-14", () => {
        renderCell(source("FAILED", { message: "Unexpected error while processing the zip: boom" }));
        expect(screen.getByText("Unexpected error while processing the zip: boom")).toBeTruthy();
    });
});
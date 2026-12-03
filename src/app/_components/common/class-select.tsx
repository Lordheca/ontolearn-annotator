"use client";

import { useLocale } from "next-intl";
import { classLabelWithCode } from "@/lib/class-label";

export type ClassOption = { id: string; name: string; code: string | null; translations?: unknown };

type Props = {
    classTypes: ClassOption[];
    /** The chosen ClassType id; "" = nothing chosen. */
    value: string;
    onChange: (classTypeId: string) => void;
    /** Text of the empty first option. */
    emptyLabel: string;
    /** aria-label and title. */
    label: string;
    disabled?: boolean;
    className?: string;
};

/**
 * A dropdown of the project's labels ("1.7 Hexagon", localized). Shared by the small-batch
 * upload and the Annotator's expert suggestion (F1-21), so both list labels the same way.
 */
export function ClassSelect({ classTypes, value, onChange, emptyLabel, label, disabled, className }: Props) {
    const locale = useLocale();
    return (
        <select
            className={className ?? "h-9 w-full rounded-md border bg-background px-2 text-sm"}
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            aria-label={label}
            title={label}
        >
            <option value="">{emptyLabel}</option>
            {classTypes.map((classType) => (
                <option key={classType.id} value={classType.id}>
                    {classLabelWithCode(classType, locale)}
                </option>
            ))}
        </select>
    );
}

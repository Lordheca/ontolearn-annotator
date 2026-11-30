"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/app/_components/ui/button";
import { Label } from "@/app/_components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/app/_components/ui/radio-group";
import { toast } from "@/app/_components/ui/use-toast";
import { api } from "@/trpc/react";

type Mode = "POLYGON" | "VERTICES";

/** The user's pen in the Annotator: click to place points, or click and drag (freehand). */
export function DrawingModeForm({ drawingMode }: { drawingMode: Mode }) {
  const t = useTranslations("Account.Settings");
  const [value, setValue] = useState<Mode>(drawingMode);
  const utils = api.useUtils();
  const { mutateAsync, isPending } = api.account.updateDrawingMode.useMutation();

  const onSave = async () => {
    try {
      await mutateAsync({ drawingMode: value });
      await utils.account.get.invalidate();
      toast({ title: t("drawingModeUpdated") });
    } catch {
      toast({ title: t("drawingModeError"), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-medium">{t("drawingMode")}</h3>
        <p className="text-sm text-muted-foreground">{t("drawingModeDescription")}</p>
      </div>
      <RadioGroup value={value} onValueChange={(v) => setValue(v as Mode)} className="grid gap-3">
        <div className="flex items-center gap-2">
          <RadioGroupItem value="POLYGON" id="pen-polygon" />
          <Label htmlFor="pen-polygon">{t("drawingPolygon")}</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="VERTICES" id="pen-vertices" />
          <Label htmlFor="pen-vertices">{t("drawingVertices")}</Label>
        </div>
      </RadioGroup>
      <div className="flex justify-end">
        <Button onClick={onSave} disabled={isPending || value === drawingMode}>
          {isPending ? t("submitting") : t("submit")}
        </Button>
      </div>
    </div>
  );
}

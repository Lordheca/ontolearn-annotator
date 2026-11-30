import { AppearanceForm } from "@/app/_components/account/appearance-form";
import { DrawingModeForm } from "@/app/_components/account/drawing-mode-form";
import { api, HydrateClient } from "@/trpc/server";

export default async function UserAppearancePage() {
    const account = await api.account.get();
    void api.account.get.prefetch();

    return (
        <HydrateClient>
            <div className="space-y-10">
                <AppearanceForm theme={account.theme} />
                <DrawingModeForm drawingMode={account.drawingMode} />
            </div>
        </HydrateClient>
    )
}
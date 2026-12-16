import { PageHeader } from "@/components/ds";
import { AppearanceSettings } from "@/components/settings/appearance-settings";

export default function AppearancePage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeader title="Appearance" description="How Finance Lab looks on this device." />
      <AppearanceSettings />
    </div>
  );
}

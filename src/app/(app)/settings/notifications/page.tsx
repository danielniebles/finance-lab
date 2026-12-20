import { PageHeader } from "@/components/ds";
import { NotificationSettings } from "@/components/settings/notification-settings";

// The key is read per request: at build time it may not be set yet.
export const dynamic = "force-dynamic";

export default function NotificationsPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="Notifications"
        description="When a message or screenshot sent from your phone is waiting in the Advisor."
      />
      <NotificationSettings publicKey={process.env.VAPID_PUBLIC_KEY ?? null} />
    </div>
  );
}

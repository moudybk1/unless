import { AppHeader, Footer, SandboxBar } from "@/components/chrome";
import { AttestationDialog } from "@/components/ui";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col pb-[calc(80px+env(safe-area-inset-bottom))] sm:pb-0">
      <AppHeader />
      <SandboxBar />
      <main className="app-enter flex-1">{children}</main>
      <Footer />
      <AttestationDialog />
    </div>
  );
}

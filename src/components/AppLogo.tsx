import { cn } from "@/lib/utils";

export function AppLogo({ className }: { className?: string }) {
  return <img src="/logo.svg" alt="Splity" className={cn("rounded-xl object-contain", className)} />;
}

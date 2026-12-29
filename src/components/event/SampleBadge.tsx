import { badgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Marks a made-up listing wherever it sits among real ones. A span, so it can live inside text. */
export const SampleBadge = ({ className }: { className?: string }) => (
  <span className={cn(badgeVariants({ variant: "outline" }), "align-middle text-muted-foreground", className)}>Sample</span>
);

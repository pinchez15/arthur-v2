import { Cloud, Laptop } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function ModeBadge({ mode, compact }: { mode: "local" | "server"; compact?: boolean }) {
  return mode === "local" ? (
    <Badge tone="neutral" className="gap-1.5" title="Data is processed in this browser and never uploaded">
      <Laptop /> {compact ? "Local" : "Local · On this device"}
    </Badge>
  ) : (
    <Badge tone="info" className="gap-1.5" title="Data is stored and processed on Truefield's servers in your private account">
      <Cloud /> {compact ? "Server" : "Server · Private account"}
    </Badge>
  );
}

// A team's brand kit (PRD §7.12): what the engine applies to every chart from every seat and agent.
// The accent becomes the focus color; the footer line prints under every chart.
import { z } from "zod";

export const BrandKit = z.object({
  name: z.string().min(1).max(80),
  /** The one accent color story style gives the focus. */
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color such as #1f6feb."),
  /** Printed under every chart, e.g. "Prepared by Acme Partners". */
  footer: z.string().max(120).optional(),
});
export type BrandKit = z.infer<typeof BrandKit>;

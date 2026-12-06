import Image from "next/image";
import { PLATES } from "@/content/roundTwoResults";
import { cn } from "@/lib/cn";

interface Props {
  team: string;
  className?: string;
  /** Rendered width in CSS pixels, so the browser requests an honest size. */
  displayWidth: number;
}

/** The plate for a team's constellation. Below the fold, so it loads lazily. */
export default function ConstellationPlate({ team, className, displayWidth }: Props) {
  const plate = PLATES[team];
  if (!plate) return null;
  return (
    <Image
      src={plate.src}
      width={plate.width}
      height={plate.height}
      alt={plate.alt}
      sizes={`${displayWidth}px`}
      className={cn("shrink-0 object-contain", className)}
    />
  );
}

import { cn } from "@/lib/utils";

interface ChatMateLogoProps {
  /**
   * "auto" swaps automatically via `html[data-mode="dark"]` (Tailwind `dark:`).
   * Use "light" or "dark" on surfaces locked to one appearance (e.g. auth/admin).
   */
  variant?: "auto" | "light" | "dark";
  alt?: string;
  className?: string;
}

export function ChatMateLogo({
  variant = "auto",
  alt = "ChatMate CRM",
  className,
}: ChatMateLogoProps) {
  if (variant === "light") {
    return (
      <img
        src="/chatmate-logo-light.png"
        alt={alt}
        className={cn("object-contain", className)}
      />
    );
  }

  if (variant === "dark") {
    return (
      <img
        src="/chatmate-logo-dark.png"
        alt={alt}
        className={cn("object-contain", className)}
      />
    );
  }

  return (
    <>
      <img
        src="/chatmate-logo-light.png"
        alt={alt}
        className={cn("block dark:hidden object-contain", className)}
      />
      <img
        src="/chatmate-logo-dark.png"
        alt={alt}
        className={cn("hidden dark:block object-contain", className)}
      />
    </>
  );
}

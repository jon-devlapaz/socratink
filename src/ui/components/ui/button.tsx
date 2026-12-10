import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"
import { useGlassOk } from "./glass-ok"

// Loaded only where glass draws on a GPU: the engine stays out of first paint and out of software-GPU devices.
const GlassLayer = React.lazy(() => import("@/components/liquid-glass/glass-layer").then((m) => ({ default: m.GlassLayer })))

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        sm: "h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        icon: "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"
  // Liquid glass (vendored Liquid Glass UI, MIT): every key with a face gets a glass body tinted from its own
  // CSS fill. A pencil (ghost or link) has no face, so it stays an underlined word. asChild keeps one child.
  const glass = useGlassOk() && !asChild && variant !== "ghost" && variant !== "link"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      data-glass-host={glass ? "" : undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {glass ? <><React.Suspense fallback={null}><GlassLayer material="tinted" /></React.Suspense>{props.children}</> : props.children}
    </Comp>
  )
}

export { Button }

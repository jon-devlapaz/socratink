"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Dialog as DialogPrimitive } from "radix-ui"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

/** Whether part of the element lies outside the screen or a scrolling box around it. */
function outOfView(element: Element) {
  const box = element.getBoundingClientRect()
  let top = 0
  let bottom = innerHeight
  for (let port = element.parentElement; port; port = port.parentElement) {
    if (port.scrollHeight <= port.clientHeight || !/auto|scroll/.test(getComputedStyle(port).overflowY)) continue
    const edge = port.getBoundingClientRect()
    top = Math.max(top, edge.top)
    bottom = Math.min(bottom, edge.bottom)
  }
  return box.top < top || box.bottom > bottom
}

/** Radix's focus trap loops Tab from a sheet's last control to its first, and Shift+Tab back, without scrolling, so on
 * a long sheet the control it lands on sat off the screen with its focus ring unseen (map cards build, 2026-12-15).
 * After the browser's own scrolling, a control the keyboard reached that is still out of view is brought in. Only
 * keyboard focus counts (:focus-visible), so a tap never moves the page. */
function revealKeyboardFocus(target: EventTarget) {
  if (!(target instanceof HTMLElement)) return
  requestAnimationFrame(() => {
    if (document.activeElement === target && target.matches(":focus-visible") && outOfView(target)) {
      target.scrollIntoView({ block: "nearest" })
    }
  })
}

function DialogContent({
  className,
  children,
  onFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border bg-background p-6 shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
          className
        )}
        onFocus={(event) => {
          onFocus?.(event)
          revealKeyboardFocus(event.target)
        }}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export { Dialog, DialogContent, DialogTitle, DialogDescription }

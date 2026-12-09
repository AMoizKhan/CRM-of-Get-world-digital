"use client";

import { Toaster as Sonner, toast } from "sonner";

export { toast };

export function AppToaster() {
  return (
    <Sonner
      position="top-right"
      richColors
      closeButton
      duration={6000}
      toastOptions={{
        style: {
          borderRadius: "12px",
        },
      }}
    />
  );
}

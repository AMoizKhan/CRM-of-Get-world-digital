"use client";

import { Toaster as Sonner, toast } from "sonner";

export { toast };

export function AppToaster() {
  return (
    <Sonner
      theme="light"
      position="top-right"
      closeButton
      duration={5000}
      visibleToasts={4}
      gap={10}
      offset={20}
      toastOptions={{
        duration: 5000,
        className: "gwd-toast",
        descriptionClassName: "gwd-toast-desc",
      }}
    />
  );
}

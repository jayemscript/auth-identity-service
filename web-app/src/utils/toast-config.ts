// src/utils/toast-config.ts
import { toast, ToastPosition } from "@/components/ui/sonner";

type ToastType = "success" | "error";

interface ToastOptions {
  title: string;
  description?: string;
  position?: ToastPosition;
  duration?: number; 
}

export const showToast = (type: ToastType, options: ToastOptions) => {
  const position = options.position ?? "top-right";
  const duration = options.duration ?? 4000; 

  if (type === "success") {
    toast.success({
      title: options.title,
      description: options.description,
      position,
      duration,
    });
  } else if (type === "error") {
    toast.error({
      title: options.title,
      description: options.description,
      position,
      duration,
    });
  }
};

export const showToastSuccess = (
  title: string,
  description?: string,
  position?: ToastPosition,
  duration?: number,
) => showToast("success", { title, description, position, duration });

export const showToastError = (
  title: string,
  description?: string,
  position?: ToastPosition,
  duration?: number,
) => showToast("error", { title, description, position, duration });

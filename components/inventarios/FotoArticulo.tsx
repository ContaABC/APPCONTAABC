"use client";

import React, { useState } from "react";
import { Package } from "lucide-react";

interface FotoArticuloProps {
  src?: string | null;
  alt: string;
  size?: "sm" | "md" | "lg";
}

const TAMANOS = {
  sm: "w-8 h-8 rounded-lg",
  md: "w-11 h-11 rounded-xl",
  lg: "w-16 h-16 rounded-xl",
};

export function FotoArticulo({ src, alt, size = "md" }: FotoArticuloProps) {
  const [errorCarga, setErrorCarga] = useState(false);
  const urlLimpia = (src || "").trim();

  if (!urlLimpia || errorCarga) {
    return (
      <div
        className={`${TAMANOS[size]} bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-400 shrink-0`}
        title="Sin foto"
      >
        <Package className={size === "sm" ? "w-4 h-4" : "w-5 h-5"} />
      </div>
    );
  }

  return (
    <img
      src={urlLimpia}
      alt={alt}
      onError={() => setErrorCarga(true)}
      className={`${TAMANOS[size]} object-cover border border-zinc-200 dark:border-zinc-700 bg-white shrink-0`}
    />
  );
}
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function OrdenesCompraPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/inventarios/compras/ordenes-pedidos");
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center text-sm text-zinc-500">
      Redirigiendo a órdenes de compra...
    </div>
  );
}
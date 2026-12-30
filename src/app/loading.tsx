"use client";

import { usePathname } from "next/navigation";
import { LoadingPreview } from "./workspace/loading-preview";

export default function Loading() {
  return <LoadingPreview path={usePathname()} heading />;
}

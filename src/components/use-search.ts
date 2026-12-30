"use client";
import { useEffect, useState } from "react";

export function useSearchTerm(text: string) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), text ? 180 : 0);
    return () => clearTimeout(timer);
  }, [text]);
  return text ? settled : "";
}

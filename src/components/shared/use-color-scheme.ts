"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const noSubscribe = () => () => undefined;
const onClient = () => true;
const onServer = () => false;

/**
 * The theme on screen, "system" resolved, for embeds that know only light and dark. The server
 * cannot know it and renders light, so hydration renders light too and the real theme follows
 * right after; reading it straight away would mismatch the server's markup, which React leaves
 * unpatched.
 */
export function useColorScheme(): "light" | "dark" {
  const { resolvedTheme } = useTheme();
  const hydrated = useSyncExternalStore(noSubscribe, onClient, onServer);
  return hydrated && resolvedTheme === "dark" ? "dark" : "light";
}

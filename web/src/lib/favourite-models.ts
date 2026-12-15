import { useCallback } from "react"

import { getSetting, setSetting, useSetting } from "@/lib/settings"

/**
 * The models the user starred in the settings, by connector id (each agent has its own model ids).
 * An app setting (lib/settings.ts); the model picker shows these first and the rest behind
 * "Show more models…".
 */
export type FavouriteModels = Record<string, string[]>

const NONE: FavouriteModels = {}

/** The starred models, and a way to star or unstar one. */
export function useFavouriteModels() {
  const favourites = useSetting("favouriteModels") ?? NONE
  const toggle = useCallback((connectorId: string, modelId: string) => {
    const all = getSetting("favouriteModels") ?? NONE
    const ids = all[connectorId] ?? []
    const nextIds = ids.includes(modelId) ? ids.filter((id) => id !== modelId) : [...ids, modelId]
    const others = Object.fromEntries(Object.entries(all).filter(([id]) => id !== connectorId))
    setSetting("favouriteModels", nextIds.length > 0 ? { ...others, [connectorId]: nextIds } : others)
  }, [])
  return { favourites, toggle }
}

import { useCallback } from "react"

import { getSetting, setSetting, useSetting } from "@/lib/settings"

/**
 * The models or agent configs the user starred in the settings, by connector id (each agent has its
 * own ids). App settings (lib/settings.ts); the pickers show these first and the rest behind
 * "Show more…".
 */
export type Favourites = Record<string, string[]>

const NONE: Favourites = {}

/** Which list: starred models or starred agent configs. */
export type FavouriteKind = "favouriteModels" | "favouriteAgents"

/** The starred values of one kind, and a way to star or unstar one. */
export function useFavourites(kind: FavouriteKind) {
  const favourites = useSetting(kind) ?? NONE
  const toggle = useCallback(
    (connectorId: string, id: string) => {
      const all = getSetting(kind) ?? NONE
      const ids = all[connectorId] ?? []
      const nextIds = ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]
      const others = Object.fromEntries(Object.entries(all).filter(([c]) => c !== connectorId))
      setSetting(kind, nextIds.length > 0 ? { ...others, [connectorId]: nextIds } : others)
    },
    [kind]
  )
  return { favourites, toggle }
}

export const useFavouriteModels = () => useFavourites("favouriteModels")
export const useFavouriteAgents = () => useFavourites("favouriteAgents")

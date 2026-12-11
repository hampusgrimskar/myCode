import { MoonIcon, SunIcon } from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { useIsDark } from "@/lib/use-is-dark"
import { Button } from "@/components/ui/button"

/**
 * Flips between light and dark; the choice is remembered (see ThemeProvider). Until it is
 * clicked the app follows the OS.
 */
export function ThemeSwitch() {
  const { setTheme } = useTheme()
  const dark = useIsDark()
  const next = dark ? "light" : "dark"
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="hover:bg-sidebar-accent"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => setTheme(next)}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}

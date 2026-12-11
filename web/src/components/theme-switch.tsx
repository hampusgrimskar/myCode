import { useEffect, useState } from "react"
import { MoonIcon, SunIcon } from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"

/** True while the app is in dark mode (the `dark` class on <html>), also when it follows the OS. */
function useIsDark() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark")
  )
  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() =>
      setDark(root.classList.contains("dark"))
    )
    observer.observe(root, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])
  return dark
}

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

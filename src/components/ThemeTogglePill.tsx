import { Sun, Moon } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { setThemePreference, useThemePreference } from "@/hooks/use-theme";

function isDarkActive(preference: "light" | "dark" | "system"): boolean {
  if (preference === "dark") return true;
  if (preference === "light") return false;
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Tactile Sun / Moon physical lamp switch button.
 * Light mode turns the desk lamp OFF in daylight; dark mode flicks the lamp ON.
 */
export function ThemeTogglePill() {
  const pref = useThemePreference();
  const dark = isDarkActive(pref);
  const reduced = useReducedMotion();
  const instant =
    reduced ||
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("reduce-motion"));

  const handleToggle = () => {
    setThemePreference(dark ? "light" : "dark");
  };

  return (
    <motion.button
      type="button"
      onClick={handleToggle}
      whileTap={instant ? undefined : { scale: 0.88 }}
      transition={instant ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 24 }}
      aria-label={dark ? "Switch to day mode (lamp off)" : "Switch to night mode (lamp on)"}
      aria-pressed={dark}
      title={dark ? "Day mode · turn lamp off" : "Night mode · turn lamp on"}
      className="theme-toggle-pill glass-pill relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden"
    >
      {/* Subtle warm bulb click pulse */}
      <motion.span
        key={dark ? "on-pulse" : "off-pulse"}
        aria-hidden="true"
        initial={instant ? false : { scale: 0.35, opacity: 0.7 }}
        animate={{ scale: 1.55, opacity: 0 }}
        transition={instant ? { duration: 0 } : { duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className={`pointer-events-none absolute inset-0 rounded-full ${
          dark ? "bg-[#FFD684]/45" : "bg-[#E9B85B]/35"
        }`}
      />
      <motion.span
        initial={false}
        animate={{
          rotate: dark ? 90 : 0,
          scale: dark ? 0 : 1,
          opacity: dark ? 0 : 1,
        }}
        transition={instant ? { duration: 0 } : { duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        className="absolute flex items-center justify-center text-[#B8730E]"
      >
        <Sun size={18} strokeWidth={2.1} />
      </motion.span>
      <motion.span
        initial={false}
        animate={{
          rotate: dark ? 0 : -90,
          scale: dark ? 1 : 0,
          opacity: dark ? 1 : 0,
        }}
        transition={instant ? { duration: 0 } : { duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        className="absolute flex items-center justify-center text-[#FFD98A]"
      >
        <Moon size={17} strokeWidth={2.1} />
      </motion.span>
    </motion.button>
  );
}

import type { TFunction } from "i18next"

/**
 * EasyTier reports NAT types as enum names (`Unknown`, `FullCone`, ...). The
 * map and the device drawer show the same translated words; an enum this build
 * does not know stays readable instead of turning into a raw key.
 */
export function natTypeLabel(t: TFunction, value: string): string {
  if (!value) return "—"
  const key = `redesign.natTypes.${value}`
  const translated = t(key)
  return translated === key ? value : translated
}

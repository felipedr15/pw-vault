import type { VaultItem } from '../types.ts'
import { fieldsFor, getField } from './entryTypes.ts'
import { reuseGroups } from './reuse.ts'
import { estimateStrength } from './strength.ts'

export const HEALTH_CHECKS = [
  { id: 'weak', label: 'Weak passwords' },
  { id: 'reused', label: 'Reused passwords' },
  { id: 'old', label: 'Not changed in 180 days' },
  { id: 'expiring', label: 'Expired or expiring in 30 days' },
] as const
export type HealthCheck = (typeof HEALTH_CHECKS)[number]['id']

const DAY = 24 * 60 * 60 * 1000

// IDs of the entries each check applies to. Runs on the device only.
export function vaultHealth(items: VaultItem[], now = Date.now()): Record<HealthCheck, Set<string>> {
  const pick = (test: (item: VaultItem) => boolean) => new Set(items.filter(test).map((i) => i.id))
  return {
    weak: pick((item) => fieldsFor(item).some((f) => {
      const score = f.generate ? estimateStrength(getField(item, f.key)).score : 0
      return score === 1 || score === 2
    })),
    reused: new Set(reuseGroups(items).flat().map((i) => i.id)),
    old: pick((item) => Boolean(item.password) && now - new Date(item.passwordUpdatedAt ?? item.updatedAt).getTime() > 180 * DAY),
    expiring: pick((item) => {
      const expires = Date.parse(getField(item, 'expires'))
      return !Number.isNaN(expires) && expires - now < 30 * DAY
    }),
  }
}

import type { ReactNode } from 'react'
import type { VaultItem } from '../types'
import { ENTRY_TYPES } from '../lib/entryTypes'
import { HEALTH_CHECKS } from '../lib/health'
import type { HealthCheck } from '../lib/health'

type DashboardProps = {
  items: VaultItem[]
  health: Record<HealthCheck, Set<string>>
  lastBackup: string | null
  renderItem: (item: VaultItem) => ReactNode
  onFilter: (filter: string) => void
  onAdd: (type: string) => void
  onBackup: () => void
}

const time = (item: VaultItem) => new Date(item.updatedAt).getTime() || 0

export function Dashboard({ items, health, lastBackup, renderItem, onFilter, onAdd, onBackup }: DashboardProps) {
  const favorites = items.filter((i) => i.favorite).sort((a, b) => a.title.localeCompare(b.title))
  const recent = [...items].sort((a, b) => time(b) - time(a)).slice(0, 5)
  const unsaved = lastBackup ? items.filter((i) => time(i) > Date.parse(lastBackup)).length : items.length

  return (
    <div className="page">
      <h2>Dashboard</h2>
      <section aria-label="Overview" className="tiles">
        <button type="button" className="tile" onClick={() => onFilter('all')}>
          <span className="tile-value">{items.length}</span>
          <span>{items.length === 1 ? 'Entry' : 'Entries'}</span>
        </button>
        {HEALTH_CHECKS.map((check) => {
          const count = health[check.id].size
          return (
            <button key={check.id} type="button" className={`tile ${count ? 'tile--warn' : ''}`} disabled={!count}
              onClick={() => onFilter(`health:${check.id}`)}>
              <span className="tile-value">{count || '✓'}</span>
              <span>{check.label}{count ? '' : ': none'}</span>
            </button>
          )
        })}
        <button type="button" className={`tile ${unsaved ? 'tile--warn' : ''}`} disabled={!items.length} onClick={onBackup}>
          <span className="tile-value">{unsaved || '✓'}</span>
          <span>{!lastBackup ? 'Never backed up here' : unsaved ? 'Changed since the last backup' : 'Backup is up to date'}</span>
        </button>
      </section>

      {favorites.length > 0 && (
        <section>
          <h3>Favorites</h3>
          <div className="item-list">{favorites.map(renderItem)}</div>
        </section>
      )}
      {recent.length > 0 && (
        <section>
          <h3>Recently changed</h3>
          <div className="item-list">{recent.map(renderItem)}</div>
        </section>
      )}
      <section>
        <h3>Add an entry</h3>
        <div className="quick-add">
          {ENTRY_TYPES.map((t) => (
            <button key={t.id} type="button" className="secondary" onClick={() => onAdd(t.id)}>
              <span aria-hidden="true">{t.icon}</span> {t.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

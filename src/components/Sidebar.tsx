import type { countBy } from '../lib/filter'
import type { FilterOption } from './FilterChips'

export type View = 'dashboard' | 'items' | 'bitlocker' | 'generator' | 'settings'

const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '🏠' },
  { id: 'items', label: 'All Items', icon: '🗂️' },
  { id: 'bitlocker', label: 'BitLocker', icon: '💽' },
  { id: 'generator', label: 'Generator', icon: '🎲' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
]

type SidebarProps = {
  view: View
  filter: string
  filters: FilterOption[]
  counts: ReturnType<typeof countBy>
  itemCount: number
  onView: (view: View) => void
  onFilter: (filter: string) => void
  onLock: () => void
  onInstall: (() => void) | null
}

export function Sidebar({ view, filter, filters, counts, itemCount, onView, onFilter, onLock, onInstall }: SidebarProps) {
  const count = (id: View) => (id === 'items' ? itemCount : id === 'bitlocker' ? counts.types.bitlocker : undefined)
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <h1>MDLO Vault</h1>
        {onInstall && <button type="button" className="secondary small" onClick={onInstall}>Install</button>}
        <button type="button" className="secondary small" onClick={onLock}>Lock now</button>
      </div>
      <nav className="primary-nav" aria-label="Main">
        {VIEWS.map((v) => {
          const active = view === v.id && (v.id !== 'items' || filter === 'all')
          return (
            <button key={v.id} type="button" className={`nav-item ${active ? 'active' : ''}`}
              aria-current={view === v.id ? 'page' : undefined} onClick={() => onView(v.id)}>
              <span aria-hidden="true">{v.icon}</span>
              <span className="nav-text">{v.label}</span>
              {count(v.id) ? <span className="nav-count" aria-hidden="true">{count(v.id)}</span> : null}
            </button>
          )
        })}
      </nav>
      <nav className="filter-nav" aria-label="Filters">
        {filters.map((f) => (
          <button key={f.id} type="button" className={`nav-item ${view === 'items' && filter === f.id ? 'active' : ''}`}
            aria-current={view === 'items' && filter === f.id ? 'true' : undefined} onClick={() => onFilter(f.id)}>
            <span className="nav-text">{f.label}</span>
            <span className="nav-count">{f.count}</span>
          </button>
        ))}
      </nav>
    </aside>
  )
}

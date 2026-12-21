import type { SortOrder } from '../types'

type TopBarProps = {
  query: string
  onQueryChange: (value: string) => void
  sortOrder: SortOrder
  onSortChange: (value: SortOrder) => void
  onAdd: () => void
}

export function TopBar({
  query,
  onQueryChange,
  sortOrder,
  onSortChange,
  onAdd,
}: TopBarProps) {
  return (
    <header className="top-bar">
      <div className="search-wrap">
        <input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search entries…"
          aria-label="Search entries"
          type="search"
        />
        {query && (
          <button type="button" className="clear-search" onClick={() => onQueryChange('')} aria-label="Clear search">×</button>
        )}
      </div>
      <select value={sortOrder} onChange={(e) => onSortChange(e.target.value as SortOrder)} className="bar-select" aria-label="Sort">
        <option value="alpha">A–Z</option>
        <option value="recent">Recent</option>
      </select>
      <button type="button" className="add-btn" onClick={onAdd}>+ Add</button>
    </header>
  )
}

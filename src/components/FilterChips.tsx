export type FilterOption = { id: string; label: string; count: number }

type FilterChipsProps = { filters: FilterOption[]; filter: string; onFilter: (filter: string) => void }

// The sidebar filters, as a scrolling row for small screens.
export function FilterChips({ filters, filter, onFilter }: FilterChipsProps) {
  return (
    <div className="chips" role="group" aria-label="Filter entries">
      {[{ id: 'all', label: 'All', count: 0 }, ...filters].map((f) => (
        <button key={f.id} type="button" className={`tag-button ${filter === f.id ? 'active' : ''}`} aria-pressed={filter === f.id}
          onClick={() => onFilter(f.id)}>{f.label}</button>
      ))}
    </div>
  )
}

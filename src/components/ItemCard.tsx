import type { VaultItem } from '../types'
import { guessIconUrl, getPasswordAge } from '../lib/utils'
import { primarySecret, subtitleOf, typeOf } from '../lib/entryTypes'

type ItemCardProps = {
  item: VaultItem
  onOpen: (item: VaultItem) => void
  onCopy: (value: string, label: string) => void
  onToggleFavorite: (item: VaultItem) => void
}

export function ItemCard({ item, onOpen, onCopy, onToggleFavorite }: ItemCardProps) {
  const type = typeOf(item)
  const faviconUrl = type.id === 'login' ? guessIconUrl(item.title, item.website) : ''
  const secret = primarySecret(item)

  return (
    <article className="item-card">
      <button type="button" className="item-card-left" onClick={() => onOpen(item)}>
        {faviconUrl ? (
          <img
            src={faviconUrl}
            alt=""
            width={32}
            height={32}
            className="favicon-lg"
            onError={(e) => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <span className="favicon-placeholder" aria-hidden="true">{type.id === 'login' ? item.title[0]?.toUpperCase() ?? '?' : type.icon}</span>
        )}
        <span className="item-card-info">
          <strong>{item.title}</strong>
          <span className="item-subtitle">{subtitleOf(item)}</span>
          {item.password && getPasswordAge(item) > 180 && <span className="age-badge">Outdated</span>}
        </span>
      </button>
      <div className="item-card-right">
        <button type="button" className="star" aria-pressed={Boolean(item.favorite)}
          aria-label={`Favorite ${item.title}`} onClick={() => onToggleFavorite(item)}>
          {item.favorite ? '★' : '☆'}
        </button>
        {item.username && (
          <button type="button" className="secondary small" aria-label={`Copy username of ${item.title}`}
            onClick={() => onCopy(item.username, 'Username')}>User</button>
        )}
        {secret && (
          <button type="button" className="secondary small" aria-label={`Copy ${secret.label.toLowerCase()} of ${item.title}`}
            onClick={() => onCopy(secret.value, secret.label)}>{type.id === 'login' ? 'PW' : 'Copy'}</button>
        )}
      </div>
    </article>
  )
}

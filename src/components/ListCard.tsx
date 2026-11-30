import { Link } from 'react-router'
import type { ListSummary } from '../lib/types'

export function ListCard({ list }: { list: ListSummary }) {
  return (
    <li>
      <Link to={`/list/${list.id}`} className="list-card">
        <span className="list-icon" aria-hidden="true">
          {list.member_count > 1 ? (
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path
                d="M16 19v-1a4 4 0 00-4-4H6a4 4 0 00-4 4v1M9 10a3 3 0 100-6 3 3 0 000 6zM22 19v-1a4 4 0 00-3-3.87M16 4.13a3 3 0 010 5.74"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          )}
        </span>
        <span className="list-name">{list.name}</span>
        {list.open_count > 0 && <span className="list-count">{list.open_count}</span>}
      </Link>
    </li>
  )
}

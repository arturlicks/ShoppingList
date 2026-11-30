import type { ReactNode } from 'react'
import { Link } from 'react-router'

interface Props {
  title: ReactNode
  back?: string
  action?: ReactNode
}

export function Header({ title, back, action }: Props) {
  return (
    <header className="header">
      <div className="header-side">
        {back && (
          <Link to={back} className="icon-button" aria-label="Back">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        )}
      </div>
      <h1 className="header-title">{title}</h1>
      <div className="header-side header-side-end">{action}</div>
    </header>
  )
}

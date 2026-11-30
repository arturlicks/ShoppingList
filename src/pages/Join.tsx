import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { ErrorBanner } from '../components/ErrorBanner'
import { Header } from '../components/Header'
import { Spinner } from '../components/Spinner'
import { errorMessage, supabase } from '../lib/supabase'

interface InviteInfo {
  list_id: string
  list_name: string
  invited_by: string
  already_member: boolean
}

export function Join() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const [info, setInfo] = useState<InviteInfo | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('get_invite_info', { p_code: code }).then(({ data, error }) => {
      if (cancelled) return
      if (error) setError(errorMessage(error))
      setInfo(((data as InviteInfo[] | null) ?? [])[0] ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [code])

  if (info === undefined) return <Spinner />
  if (info?.already_member) return <Navigate to={`/list/${info.list_id}`} replace />

  const join = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('join_list_by_code', { p_code: code })
    setBusy(false)
    if (error) setError(errorMessage(error))
    else navigate(`/list/${data as string}`, { replace: true })
  }

  return (
    <>
      <Header back="/" title="Join list" />
      <main className="page">
        <ErrorBanner message={error} />
        {info ? (
          <section className="panel center">
            <p className="muted">{info.invited_by || 'Someone'} invited you to</p>
            <h2 className="join-title">{info.list_name}</h2>
            <button type="button" className="primary-button" onClick={() => void join()} disabled={busy}>
              {busy ? 'Joining…' : 'Join list'}
            </button>
          </section>
        ) : (
          <section className="panel center">
            <h2>Invite not found</h2>
            <p className="muted">
              The code <strong>{code}</strong> is invalid, expired or was revoked. Ask for a new invite link.
            </p>
            <Link to="/" className="secondary-button">
              Go to my lists
            </Link>
          </section>
        )}
      </main>
    </>
  )
}

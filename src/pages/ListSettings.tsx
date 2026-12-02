import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { ErrorBanner } from '../components/ErrorBanner'
import { Header } from '../components/Header'
import { Spinner } from '../components/Spinner'
import { useAuth } from '../hooks/useAuth'
import { useList } from '../hooks/useList'

export function ListSettings() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { userId } = useAuth()
  const { list, members, loading, gone, error, clearError, isOwner, rename, deleteList, removeMember, createInvite, setNotify } =
    useList(id)
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [nameDraft, setNameDraft] = useState<string | null>(null)

  const me = members.find((m) => m.user_id === userId)

  if (gone) return <Navigate to="/" replace />
  if (loading || !list) return <Spinner />

  const inviteUrl = (c: string) => new URL(`${import.meta.env.BASE_URL}join/${c}`, window.location.origin).href

  const share = async () => {
    const c = code ?? (await createInvite())
    if (!c) return
    setCode(c)
    const url = inviteUrl(c)
    const text = `Join my list "${list.name}"`
    if (navigator.share) {
      try {
        await navigator.share({ title: list.name, text, url })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}: ${url}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      // Clipboard blocked: the code and link are shown on screen anyway.
    }
  }

  const leave = async () => {
    if (!userId || !window.confirm(`Leave "${list.name}"? You'll need a new invite to rejoin.`)) return
    if (await removeMember(userId)) navigate('/', { replace: true })
  }

  const destroy = async () => {
    if (!window.confirm(`Delete "${list.name}" and all its items for everyone? This can't be undone.`)) return
    if (await deleteList()) navigate('/', { replace: true })
  }

  const saveName = () => {
    if (nameDraft !== null && nameDraft.trim() && nameDraft.trim() !== list.name) void rename(nameDraft)
    setNameDraft(null)
  }

  return (
    <>
      <Header back={`/list/${id}`} title="Share & settings" />
      <main className="page stack-lg">
        <ErrorBanner message={error} onClose={clearError} />

        <section className="panel">
          <label className="field">
            <span>List name</span>
            <input
              value={nameDraft ?? list.name}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              maxLength={200}
              enterKeyHint="done"
            />
          </label>
        </section>

        <section className="panel">
          <h2>Invite people</h2>
          <p className="muted small">Anyone with the link can join and edit this list. Links expire after 30 days.</p>
          <button type="button" className="primary-button" onClick={() => void share()}>
            {copied ? 'Link copied!' : 'Share invite link'}
          </button>
          {code && (
            <div className="invite">
              <div className="invite-code" aria-label="Invite code">
                {code}
              </div>
              <div className="invite-url">{inviteUrl(code)}</div>
            </div>
          )}
        </section>

        <section className="panel">
          <h2>Members</h2>
          <ul className="members">
            {members.map((m) => (
              <li key={m.user_id} className="member">
                <span className="avatar" aria-hidden="true">
                  {(m.display_name[0] ?? '?').toUpperCase()}
                </span>
                <span className="member-name">
                  {m.display_name}
                  {m.user_id === userId && <span className="muted"> (you)</span>}
                </span>
                {m.role === 'owner' ? (
                  <span className="pill">Owner</span>
                ) : (
                  isOwner && (
                    <button
                      type="button"
                      className="link-button danger small"
                      onClick={() => {
                        if (window.confirm(`Remove ${m.display_name} from this list?`)) void removeMember(m.user_id)
                      }}
                    >
                      Remove
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2>Notifications</h2>
          <label className="switch-row">
            <span>
              Notify me about this list
              <small>When someone else adds, checks or unchecks an item.</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={me?.notify ?? true}
              disabled={!me}
              onChange={(e) => void setNotify(e.target.checked)}
            />
          </label>
          <p className="muted small">
            Notifications also need to be turned on for this device in <Link to="/settings">Settings</Link>.
          </p>
        </section>

        <section className="panel">
          {isOwner ? (
            <button type="button" className="danger-button" onClick={() => void destroy()}>
              Delete list
            </button>
          ) : (
            <button type="button" className="danger-button" onClick={() => void leave()}>
              Leave list
            </button>
          )}
        </section>
      </main>
    </>
  )
}

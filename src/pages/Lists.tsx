import { Link, useNavigate } from 'react-router'
import { AddItemInput } from '../components/AddItemInput'
import { ErrorBanner } from '../components/ErrorBanner'
import { Header } from '../components/Header'
import { InstallHint } from '../components/InstallHint'
import { ListCard } from '../components/ListCard'
import { Spinner } from '../components/Spinner'
import { useAuth } from '../hooks/useAuth'
import { useLists } from '../hooks/useLists'
import { errorMessage } from '../lib/supabase'

export function Lists() {
  const { profile, signOut, updateDisplayName } = useAuth()
  const { lists, loading, error, clearError, createList } = useLists()
  const navigate = useNavigate()

  const joinWithCode = () => {
    const code = window.prompt('Enter the invite code')?.trim()
    if (code) navigate(`/join/${encodeURIComponent(code.toUpperCase())}`)
  }

  const changeName = async () => {
    const name = window.prompt('Your name (shown to people you share lists with)', profile?.display_name ?? '')?.trim()
    if (!name) return
    try {
      await updateDisplayName(name)
    } catch (err) {
      window.alert(errorMessage(err))
    }
  }

  return (
    <>
      <Header title="My lists" />
      <main className="page">
        <InstallHint />
        <ErrorBanner message={error} onClose={clearError} />
        <AddItemInput
          placeholder="New list"
          onAdd={async (name) => {
            const id = await createList(name)
            if (id) navigate(`/list/${id}`)
          }}
        />
        {loading ? (
          <Spinner />
        ) : lists.length === 0 ? (
          <p className="empty">No lists yet. Create one above, or join a list someone shared with you.</p>
        ) : (
          <ul className="card-list">
            {lists.map((l) => (
              <ListCard key={l.id} list={l} />
            ))}
          </ul>
        )}
        <div className="row-actions">
          <button type="button" className="secondary-button" onClick={joinWithCode}>
            Join with a code
          </button>
        </div>
        <footer className="account">
          <span>
            Signed in as <strong>{profile?.display_name || '…'}</strong>
          </span>
          <span className="account-actions">
            <Link to="/settings" className="link-button">
              Settings
            </Link>
            <button type="button" className="link-button" onClick={changeName}>
              Change name
            </button>
            <button type="button" className="link-button" onClick={() => void signOut()}>
              Sign out
            </button>
          </span>
        </footer>
      </main>
    </>
  )
}

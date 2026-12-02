export type Role = 'owner' | 'editor'

export interface List {
  id: string
  name: string
  owner_id: string
  created_at: string
  updated_at: string
}

export interface ListSummary extends List {
  open_count: number
  member_count: number
}

export interface Item {
  id: string
  list_id: string
  title: string
  note: string | null
  checked: boolean
  checked_by: string | null
  checked_at: string | null
  position: number
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface Member {
  list_id: string
  user_id: string
  role: Role
  joined_at: string
  display_name: string
  notify: boolean
}

export interface NotificationPrefs {
  on_added: boolean
  on_checked: boolean
  on_unchecked: boolean
}

export interface Profile {
  id: string
  display_name: string
}

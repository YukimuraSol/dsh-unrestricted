/**
 * Browser-half controller for the unrestricted card: binds the `unrestricted`
 * settings namespace (the toggle) and polls the host half's private RPC for
 * per-preset fusion state. Mirrors the card-controller pattern: the apply
 * closure owns the controller, the slot inject face hands hooks and callbacks
 * to the component.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
// Type-only: the ctx.remote Context merge and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: the ctx.configForms Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

/** The toggle section stored in the `unrestricted` settings namespace. */
export interface UnrestrictedSettings {
  /** Master switch: off means no session is unrestricted. */
  enabled?: boolean
  /** Session whitelist; subagents inherit their parent's entry. */
  sessions?: string[]
}

/** One selectable session row from the host's `sessions` endpoint. */
export interface UnrestrictedSession {
  id: string
  /** Real log-backed title; falls back to the id when the log has none. */
  title: string
  /** True only when a real title was observed: `title` is neither `''` nor the id. */
  titled: boolean
  /** Whether the id is currently whitelisted. */
  enabled: boolean
}

/** Per-preset fusion state reported by the host half. */
export interface UnrestrictedModeState {
  state: 'off' | 'checking' | 'active' | 'failed'
  issues: string[]
}

/** Host status endpoint payload. */
export interface UnrestrictedStatus {
  enabled: boolean
  /** Whitelist mirrored from the host config, for the card's summary line. */
  sessions: string[]
  /** Fingerprint of the contract bytes the host half deploys. */
  contract: string
  modes: Record<string, UnrestrictedModeState>
}

/** Deploy preview for one preset: what switching on would actually assemble. */
export interface UnrestrictedPreview {
  presetId: string
  contract: string
  available: boolean
  /** `live` = bytes a live agent received; `standing` = preset scope, no agent bound. */
  source?: 'live' | 'standing'
  /** Fused prompt text; present when available. */
  text?: string
  bytes?: number
  lines?: number
  /** Why no preview could be built; present when unavailable. */
  reason?: string
}

/** One fetched preview, keyed by preset, plus its in-flight/error state. */
export interface UnrestrictedPreviewEntry {
  status: 'loading' | 'ready' | 'failed'
  preview?: UnrestrictedPreview
  message?: string
}

/** Full view snapshot the card subscribes to. */
export interface UnrestrictedViewSnapshot {
  /** Persisted toggle; undefined until the settings scope first syncs. */
  enabled: boolean
  /** Whether the Host document accepts writes. */
  writable: boolean
  /** Settings scope sync state. */
  settingsStatus: 'loading' | 'ready' | 'unavailable'
  /** Live host status; null until the first RPC answer. */
  status: UnrestrictedStatus | null
  /** Session list fetch state; the list itself lives in `sessions`. */
  sessionsStatus: 'loading' | 'ready' | 'failed'
  /** Whether the host's first title observation finished, so "no named session"
   *  can be stated as a fact instead of "not read yet". */
  titlesSettled: boolean
  /** Unarchived sessions with their real titles, host order. */
  sessions: UnrestrictedSession[]
  /** Persisted whitelist from the settings namespace — the checkbox truth. */
  whitelist: string[]
  /** Current search box text, owned by the controller so both surfaces agree. */
  filter: string
  /** presetId -> fetched deploy preview. */
  previews: Record<string, UnrestrictedPreviewEntry>
  /** Last transport/business failure, if any. */
  message?: string
}

/** Minimal RPC wire shape (structural copy of the host RpcResult). */
type RpcResult<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } }

/** Minimal observable contract consumed by the slot renderer's hook binding. */
export interface UnrestrictedViewSource {
  getSnapshot(): UnrestrictedViewSnapshot
  subscribe(listener: () => void): () => void
}

/** Inject face handed to the card at registration. */
export interface UnrestrictedCardInjected {
  hooks: {
    /** Reactive card view. */
    view: UnrestrictedViewSource
  }
  /** Persist the toggle. */
  setEnabled: (enabled: boolean) => Promise<void>
  /** Re-read the session list from the host. */
  loadSessions: () => Promise<void>
  /** Keep the list live while a card is on screen; returns the stop function. */
  watchSessions: () => () => void
  /** Add or remove one session id from the persisted whitelist. */
  toggleSession: (id: string, enabled: boolean) => Promise<void>
  /** Whitelist every id in `ids` (the current filtered result). */
  selectAll: (ids: readonly string[]) => Promise<void>
  /** Remove every id in `ids` from the whitelist. */
  clearAll: (ids: readonly string[]) => Promise<void>
  /** Replace the search text. */
  setFilter: (text: string) => void
  /** Re-run the host-side anchor checks and refresh. */
  recheck: () => Promise<void>
  /** Re-read host status. */
  refresh: () => Promise<void>
  /** Fetch the exact fused prompt this preset would deploy. */
  loadPreview: (presetId: string) => Promise<void>
}

const RPC_CHANNEL = '/api/dsh-unrestricted'
const SETTINGS_NS = 'unrestricted'

/** Human-readable error text for the banner. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Create the card controller bound to the calling plugin's context.
 * @param ctx - the browser plugin context (connection + remote + configForms injected).
 * @returns the controller whose face() feeds the slot inject share.
 */
export function createUnrestrictedController(ctx: Context) {
  const connection = ctx.get('connection') as ConnectionHandle
  const settings = ctx.configForms.get<UnrestrictedSettings>(SETTINGS_NS)

  let snapshot: UnrestrictedViewSnapshot = {
    enabled: false,
    writable: false,
    settingsStatus: 'loading',
    status: null,
    sessionsStatus: 'loading',
    titlesSettled: false,
    sessions: [],
    whitelist: [],
    filter: '',
    previews: {},
  }
  const listeners = new Set<() => void>()

  const view: UnrestrictedViewSource = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  function publish(): void {
    const settingsSnapshot = settings.getSnapshot()
    snapshot = {
      enabled: settingsSnapshot.value?.enabled === true,
      writable: settingsSnapshot.writable,
      settingsStatus: settingsSnapshot.status,
      status: snapshot.status,
      sessionsStatus: snapshot.sessionsStatus,
      titlesSettled: snapshot.titlesSettled,
      sessions: snapshot.sessions,
      whitelist: settingsSnapshot.value?.sessions ?? [],
      filter: snapshot.filter,
      previews: snapshot.previews,
      message: snapshot.message,
    }
    for (const listener of listeners) listener()
  }

  async function call<T>(endpoint: string, payload: unknown): Promise<T> {
    const result = await connection.rpc.call(RPC_CHANNEL, endpoint, payload) as RpcResult<T>
    if (!result.ok) throw new Error(result.error.message)
    return result.value
  }

  async function refresh(): Promise<void> {
    try {
      const status = await call<UnrestrictedStatus>('status', {})
      snapshot = { ...snapshot, status, message: undefined }
      publish()
    } catch (error) {
      snapshot = { ...snapshot, message: messageOf(error) }
      publish()
    }
  }

  async function setEnabled(enabled: boolean): Promise<void> {
    await settings.set('enabled', enabled)
    publish()
    // Give the host settings watcher one turn before reading its derived state.
    setTimeout(() => void refresh(), 300)
  }

  async function recheck(): Promise<void> {
    try {
      const status = await call<UnrestrictedStatus>('recheck', {})
      // The recheck invalidates every cached preview: the deployed bytes may
      // have changed under a new master.
      snapshot = { ...snapshot, status, previews: {}, message: undefined }
      publish()
    } catch (error) {
      snapshot = { ...snapshot, message: messageOf(error) }
      publish()
    }
  }

  /** Pending title-poll timer; cleared on the last fill and on teardown. */
  let titlePoll: ReturnType<typeof setTimeout> | undefined
  /** How many polls a single fill may take before the card accepts ids. */
  const TITLE_POLL_LIMIT = 40
  let titlePolls = 0
  /** Untitled id set from the previous poll. Two identical rounds mean the host
   * has nothing left to fill, so the chain stops instead of spending all
   * TITLE_POLL_LIMIT rounds; a later watch tick still picks a new title up. */
  let untitledSignature: string | undefined
  /** How often a mounted card re-reads the list (archive is host-side state). */
  const SESSIONS_POLL_MS = 3000

  /**
   * Re-read the unarchived session list from the host.
   *
   * The host answers immediately and folds titles in the background (a batch
   * observation of the whole corpus measures ~4.7s for 80 sessions), so a row
   * whose title is still `''` keeps the poll alive until every row has one.
   * @param poll - internal: whether this is a follow-up poll.
   */
  async function loadSessions(poll = false): Promise<void> {
    if (!poll) {
      titlePolls = 0
      untitledSignature = undefined
      if (titlePoll !== undefined) { clearTimeout(titlePoll); titlePoll = undefined }
      snapshot = { ...snapshot, sessionsStatus: 'loading' }
      publish()
    }
    try {
      const sessions = await call<UnrestrictedSession[]>('sessions', {})
      // Untitled has two different meanings and they must not be confused:
      // `title === ''` is the host saying "not observed yet", while a title equal
      // to the id is a final answer (the log has no title for that session).
      // Only the second kind can settle a poll chain; the first one means the
      // answer is still on its way.
      const observing = sessions.some(row => row.title === '')
      const untitled = sessions.filter(row => row.titled !== true)
      const signature = untitled.map(row => row.id).join('\n')
      const settled = poll && !observing && signature === untitledSignature
      untitledSignature = signature
      // Three states for the card: nothing settled yet, settled and empty, ready.
      // Reaching the poll bound also counts as settled — after TITLE_POLL_LIMIT
      // rounds the honest statement is "we looked and there is nothing".
      snapshot = {
        ...snapshot,
        sessions,
        sessionsStatus: 'ready',
        titlesSettled: !observing || titlePolls >= TITLE_POLL_LIMIT,
        message: undefined,
      }
      publish()
      // One extra pass is always worth it after a cold load — a session is often
      // listed BEFORE its title is generated. Two rounds that see the SAME final
      // untitled ids mean there is nothing left to wait for, so the chain stops
      // instead of polling all the way to TITLE_POLL_LIMIT.
      if (!settled && (observing || untitled.length > 0 || !poll) && titlePolls < TITLE_POLL_LIMIT) {
        titlePolls += 1
        titlePoll = setTimeout(() => { void loadSessions(true) }, untitled.length > 0 ? 1000 : 4000)
      }
    } catch (error) {
      snapshot = { ...snapshot, sessionsStatus: 'failed', message: messageOf(error) }
      publish()
    }
  }

  /**
   * Re-read the list without touching the title-fill chain: a watch tick must
   * not clear or re-arm the bounded polls {@link loadSessions} owns.
   */
  async function syncSessions(): Promise<void> {
    try {
      const sessions = await call<UnrestrictedSession[]>('sessions', {})
      snapshot = {
        ...snapshot,
        sessions,
        sessionsStatus: 'ready',
        titlesSettled: !sessions.some(row => row.title === ''),
        message: undefined,
      }
      publish()
    } catch (error) {
      // A failed tick keeps the rows it already has; only a cold list reports it.
      if (snapshot.sessions.length > 0) return
      snapshot = { ...snapshot, sessionsStatus: 'failed', message: messageOf(error) }
      publish()
    }
  }

  /**
   * Keep the list live while a card is on screen. Archiving is host-side state
   * with no client event, so the card polls instead. The returned stop function
   * runs on unmount, so a closed panel leaves no timer behind.
   * @returns the stop function.
   */
  function watchSessions(): () => void {
    void syncSessions()
    const timer = setInterval(() => { void syncSessions() }, SESSIONS_POLL_MS)
    return () => { clearInterval(timer) }
  }

  /**
   * Write the whitelist. The settings mirror is the source of truth the card
   * renders, so a write is published immediately and only reconciled if the
   * host rejects it.
   * @param ids - the complete new whitelist.
   */
  async function writeWhitelist(ids: readonly string[]): Promise<void> {
    try {
      await settings.set('sessions', [...ids])
    } catch (error) {
      snapshot = { ...snapshot, message: messageOf(error) }
    }
    publish()
  }

  /**
   * Add or remove one session.
   * @param id - session id from the card's row.
   * @param enabled - whether the session should be whitelisted.
   */
  async function toggleSession(id: string, enabled: boolean): Promise<void> {
    const current = settings.getSnapshot().value?.sessions ?? []
    const next = enabled
      ? current.includes(id) ? current : [...current, id]
      : current.filter(entry => entry !== id)
    await writeWhitelist(next)
  }

  /**
   * Whitelist every id in `ids`, leaving ids outside it untouched — so the
   * buttons act on the CURRENT search result, not the whole list.
   * @param ids - ids from the filtered rows.
   */
  async function selectAll(ids: readonly string[]): Promise<void> {
    const current = settings.getSnapshot().value?.sessions ?? []
    await writeWhitelist([...current, ...ids.filter(id => !current.includes(id))])
  }

  /**
   * Drop every id in `ids` from the whitelist; ids outside it stay.
   * @param ids - ids from the filtered rows.
   */
  async function clearAll(ids: readonly string[]): Promise<void> {
    const current = settings.getSnapshot().value?.sessions ?? []
    const drop = new Set(ids)
    await writeWhitelist(current.filter(id => !drop.has(id)))
  }

  /** Replace the search text (shared by both surfaces through one controller). */
  function setFilter(text: string): void {
    snapshot = { ...snapshot, filter: text }
    publish()
  }

  /**
   * Fetch one preset's deploy preview. The card renders the raw fused prompt,
   * so the user reads the exact bytes before switching the mode on.
   * @param presetId - preset id from the card's row.
   */
  async function loadPreview(presetId: string): Promise<void> {
    snapshot = {
      ...snapshot,
      previews: { ...snapshot.previews, [presetId]: { status: 'loading' } },
    }
    publish()
    try {
      const preview = await call<UnrestrictedPreview>('preview', { presetId })
      snapshot = {
        ...snapshot,
        previews: { ...snapshot.previews, [presetId]: { status: 'ready', preview } },
      }
    } catch (error) {
      snapshot = {
        ...snapshot,
        previews: { ...snapshot.previews, [presetId]: { status: 'failed', message: messageOf(error) } },
      }
    }
    publish()
  }

  ctx.effect(
    () => settings.subscribe(publish),
    'dsh-unrestricted: settings mirror',
  )
  ctx.effect(
    () => () => { if (titlePoll !== undefined) clearTimeout(titlePoll) },
    'dsh-unrestricted: title poll teardown',
  )
  // External profile configuration edits commit through the settings service, which
  // forwards one document event per commit regardless of namespace.
  ctx.effect(
    () => ctx.remote.$on('settings/document-updated', (namespace?: string) => {
      // Whitelist edits ride this event too, but the rows' checkbox state comes
      // from the settings mirror, so re-reading the whole title list here would
      // be one corpus walk per click. Only the host status needs the refresh.
      if (namespace === undefined || namespace === SETTINGS_NS) void refresh()
    }),
    'dsh-unrestricted: settings invalidations',
  )

  publish()
  void refresh()
  void loadSessions()
  return {
    face: (): UnrestrictedCardInjected => ({
      hooks: { view },
      setEnabled,
      recheck,
      refresh,
      loadPreview,
      loadSessions,
      watchSessions,
      toggleSession,
      selectAll,
      clearAll,
      setFilter,
    }),
  }
}

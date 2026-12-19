/**
 * dsh-unrestricted host half: fuses the unrestricted execution mode into each
 * preset's ORIGINAL system prompt at assembly time.
 *
 * Mechanism (public interfaces only):
 * - A root `system-prompt/assemble` waterfall listener receives every agent's
 *   assembly (unscoped listeners pass the dsh-scope filter). When enabled, it
 *   verifies the anchors of the agent's preset against the live sections and
 *   returns the same section list with the persona extended in place, the
 *   execution-mode section inserted behind the persona, and boundary notes
 *   appended to the plan / PTC-only / structured-output sections. Tools,
 *   contexts, and variables pass through untouched; when disabled the
 *   listener returns `next()` verbatim, so the prompt is byte-identical to
 *   the unmodified harness.
 * - `minimal` registers its persona with `complete: true`, which the registry
 *   restores AFTER the waterfall, so waterfall edits cannot reach it. For
 *   minimal agents (joined or later created) the plugin shadows
 *   `deployment:persona-prefix` at agent scope with a complete section carrying the
 *   fused minimal prompt.
 * - Anchor failures (startup standing-scope check or any live assembly) leave
 *   that prompt unchanged and show the failed current-master invariant in the
 *   settings card.
 *
 * The toggle lives in the `unrestricted` settings namespace (persisted to
 * $DSH_HOME/profiles/web/cordis.patch.yml). Switching affects the NEXT assembly of any live
 * or future agent — never an in-flight request or a logged session event.
 */
import z from '@deepseek-ai/schemastery'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { createScope } from '@deepseek-ai/dsh-scope'
import {
  BLOCK_SECTION, PRESETS, PRESET_RULES, contractFingerprint, fuseSections, fusedMinimalPrompt, renderPreview,
} from './rules.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'dsh-unrestricted'

/**
 * Services required by this plugin (all host-plane residents of the web profile).
 * `sessions` backs the subagent parent walk, and `workspaceRegistry` +
 * `sessionQuery` back the session list; injecting them keeps the whitelist
 * from silently reading as empty while a provider is still starting.
 */
export const inject = ['settings', 'systemPrompt', 'agentPresets', 'loader', 'sessions', 'sessionQuery', 'workspaceRegistry']

const RPC_CHANNEL = '/api/dsh-unrestricted'
const LEGACY_RPC_CHANNEL = '/dsh-unrestricted'

export const Config = z.object({
  /** 总闸：关闭时全部会话都不生效；开启也只对 `sessions` 白名单里的会话生效。 */
  enabled: z.boolean().default(false),
  /** 白名单：会话 ID。子代理沿 `header.parentSession` 继承父会话的判定。 */
  sessions: z.array(z.string()).default([]),
}).default({ enabled: false, sessions: [] }).volatile()

/** Human-readable error text for status and RPC error branches. */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/** RpcResult success branch. */
function ok(value) {
  return { ok: true, value }
}

/**
 * @param ctx - plugin context carrying settings, systemPrompt, agentPresets,
 *   connection, and the cordis Loader.
 */
export function apply(ctx, config) {
  ctx.effect(() => ctx.settings.configure({ auto: false }, ctx.fiber))

  const state = {
    enabled: config.get().enabled,
    /** Whitelisted session ids; empty means no session is unrestricted. */
    sessions: config.get().sessions ?? [],
    /** sessionId -> real title; filled by the background batch observation. */
    titles: new Map(),
    /** In-flight background title fill; undefined when idle. */
    titleFill: undefined,
    /** presetId -> issue strings; a preset with an empty list is verified. */
    startup: new Map(),
    /** presetId -> in-flight startup check. */
    checking: new Map(),
    /** presetId -> issue strings observed on live assemblies. */
    runtime: new Map(),
    /** Agent -> section disposer for minimal persona shadows. */
    shadows: new Map(),
    /** Fused minimal prompt, computed only after the minimal anchors verify. */
    fusedMinimal: null,
    /** presetId -> last successfully fused live assembly (the deploy preview). */
    fusedText: new Map(),
  }

  /** All known issues for one preset (startup check + live observations). */
  function modeIssues(presetId) {
    return [...state.startup.get(presetId) ?? [], ...state.runtime.get(presetId) ?? []]
  }

  /** 用公开预设挂载接口读取当前配置；临时作用域在组装后释放。 */
  async function presetAssembly(presetId) {
    // 预设声明与本插件是并列 Loader 条目；服务可用时，声明仍可能尚未注册。
    await ctx.loader.await()
    const key = {}
    const scope = createScope(ctx, key)
    try {
      await ctx.agentPresets.mount(scope.ctx, presetId)
      return await ctx.systemPrompt.assemble({ scope: key })
    } finally {
      await scope.dispose()
    }
  }

  /**
   * Run the standing-scope anchor check for ONE preset (lazy per-preset, so a
   * minimal toggle never waits on the other three mounts). Idempotent per
   * preset until `recheck` clears it.
   */
  function ensureCheck(presetId) {
    let pending = state.checking.get(presetId)
    if (pending !== undefined) return pending
    pending = (async () => {
      const issues = []
      try {
        const assembly = await presetAssembly(presetId)
        const fused = fuseSections(assembly.sections, presetId)
        if (fused.issues !== undefined) issues.push(...fused.issues)
      } catch (error) {
        issues.push(`preset probe failed: ${messageOf(error)}`)
      }
      state.startup.set(presetId, issues)
      if (presetId === 'minimal') {
        state.fusedMinimal = issues.length === 0 ? fusedMinimalPrompt() : null
      }
    })().catch((error) => {
      state.startup.set(presetId, [`preset probe failed: ${messageOf(error)}`])
      if (presetId === 'minimal') state.fusedMinimal = null
    })
    state.checking.set(presetId, pending)
    return pending
  }

  /** Check every preset once (status surface and the `recheck` endpoint). */
  function ensureChecks() {
    return Promise.all(PRESETS.map(presetId => ensureCheck(presetId)))
  }

  /** Whether one preset may currently be fused. */
  function usable(presetId) {
    return PRESETS.includes(presetId) && modeIssues(presetId).length === 0
  }

  /**
   * Whether this agent's session is on the whitelist. A subagent inherits its
   * parent's decision: an unmatched session is walked up `header.parentSession`
   * until a whitelisted ancestor or the root. Everything unmatched is denied —
   * the default is "no session is unrestricted".
   *
   * ponytail: the walk reads the LIVE session store, so a subagent whose parent
   * has already been disposed (a resumed child) reads as denied. Failing closed
   * is the safe direction; upgrade by consulting `ctx.sessionQuery` for the
   * persisted header if resumed children ever need to inherit.
   * @param agent - the agent whose session decides.
   * @returns whether the fused prompt may be deployed for this agent.
   */
  function sessionAllowed(agent) {
    if (agent === undefined) return false
    const store = ctx.get('sessions')
    let node
    try {
      node = agent.session?.header
    } catch {
      return false // session not readable; deny
    }
    // Bounded walk: a corrupt parent chain must not spin the request loop.
    for (let depth = 0; node !== undefined && depth < 32; depth += 1) {
      if (state.sessions.includes(node.id)) return true
      const parent = node.parentSession
      if (parent === undefined) return false
      node = store?.get?.(parent)?.header
    }
    return false
  }

  /**
   * Shadow a minimal agent's complete persona with the fused prompt. No-op for
   * other presets, for unverified minimal anchors, while disabled, or for a
   * session outside the whitelist.
   * @param agent - the created agent (from `agent/created` or `agents.list()`).
   */
  function shadowMinimal(agent) {
    if (!state.enabled || !sessionAllowed(agent) || state.fusedMinimal === null || state.shadows.has(agent)) return
    let presetId
    try {
      presetId = ctx.agentPresets.composedPreset(agent.ctx)
    } catch {
      return // scope chain not readable; leave the agent untouched
    }
    if (presetId !== 'minimal') return
    const dispose = agent.ctx.systemPrompt.section({
      name: 'deployment:persona-prefix',
      order: 0,
      complete: true,
      text: state.fusedMinimal,
    })
    state.shadows.set(agent, dispose)
  }

  /**
   * Reconcile every live minimal agent with the current toggle + whitelist:
   * shadow the allowed ones, drop the shadow of an agent that just left the
   * whitelist. Called when either setting flips. Reconciling in place (rather
   * than clearing then re-sweeping) leaves no assembly window without a shadow.
   */
  function sweepAgents() {
    const agents = ctx.get('agents')
    if (agents === undefined) return
    const live = new Set()
    for (const agent of agents.list()) {
      live.add(agent)
      if (state.enabled && sessionAllowed(agent)) {
        shadowMinimal(agent)
        continue
      }
      const dispose = state.shadows.get(agent)
      if (dispose !== undefined) {
        dispose()
        state.shadows.delete(agent)
      }
    }
    // Agents disposed while a check was in flight never reach `agents.list()`.
    for (const [agent, dispose] of state.shadows) {
      if (live.has(agent)) continue
      dispose()
      state.shadows.delete(agent)
    }
  }

  /** Drop every persona shadow (toggle off or plugin disposal). */
  function clearShadows() {
    for (const [, dispose] of state.shadows) dispose()
    state.shadows.clear()
  }

  function onEnable() {
    void ensureChecks() // fills the status surface in the background
    // The sweep only needs minimal's own check — don't gate it on the rest.
    void ensureCheck('minimal').then(() => sweepAgents())
  }

  function onDisable() {
    clearShadows()
  }

  /** Current card view: toggle and per-preset state. */
  function statusPayload() {
    const modes = {}
    for (const presetId of PRESETS) {
      const issues = modeIssues(presetId)
      modes[presetId] = {
        state: !state.enabled
          ? 'off'
          : !state.startup.has(presetId)
            ? 'checking'
            : issues.length > 0 ? 'failed' : 'active',
        issues,
      }
    }
    return { enabled: state.enabled, sessions: [...state.sessions], contract: contractFingerprint(), modes }
  }

  /** One line-count/byte summary so the preview does not ship a whole prompt. */
  function summarize(text) {
    return {
      text,
      bytes: Buffer.byteLength(text, 'utf8'),
      lines: text.split('\n').length,
    }
  }

  /**
   * Variables to bind in a standing-scope preview. The standing scope carries
   * no agent, so its `{{model}}` / `{{cwd}}` providers resolve to nothing; when
   * a live agent exists, borrow its route and working directory so the card
   * reads a realistic prompt instead of raw slots. Absent any agent the slots
   * stay literal, which the card renders as-is.
   * @returns partial variable overrides for the preview assembly.
   */
  function previewVariables() {
    const variables = {}
    try {
      const agents = ctx.get('agents')
      const agent = agents?.list?.()[0]
      if (agent !== undefined) {
        variables.provider = agent.options.provider
        variables.model = agent.options.model
        variables.cwd = agent.session.header.cwd
      }
    } catch {
      // No agent service or an unreadable session: literal slots are fine.
    }
    return variables
  }

  /**
   * Build the deploy preview for ONE preset from the same assembly path the
   * live fusion uses. This is the "look before you switch" surface: exact
   * fused prompt text, its size, and the contract fingerprint it embeds.
   * Read-only — it never mutates prompt state.
   * @param presetId - preset id from the card.
   * @returns the preview payload, or a message naming why none is available.
   */
  async function previewFor(presetId) {
    const contract = contractFingerprint()
    if (!PRESETS.includes(presetId)) {
      return { presetId, contract, available: false, reason: `unknown preset "${presetId}"` }
    }
    // Best source first: the exact bytes a live agent just received. Only when
    // no agent has assembled this preset yet (the toggle is still off) does the
    // preview fall back to the standing scope, which carries no agent-bound
    // sections and leaves {{model}} / {{cwd}} as literal slots.
    const cached = state.fusedText.get(presetId)
    if (cached !== undefined) {
      return { presetId, contract, available: true, source: 'live', ...summarize(cached) }
    }
    try {
      const assembly = await presetAssembly(presetId)
      const fused = presetId === 'minimal'
        ? { sections: [{ name: 'deployment:persona-prefix', text: fusedMinimalPrompt() }] }
        : fuseSections(assembly.sections, presetId)
      if (fused.issues !== undefined) {
        return { presetId, contract, available: false, reason: fused.issues.join('; ') }
      }
      const variables = { ...assembly.variables, ...previewVariables() }
      const text = renderPreview({ ...assembly, sections: fused.sections, variables }, renderPrompt)
      return { presetId, contract, available: true, source: 'standing', ...summarize(text) }
    } catch (error) {
      return { presetId, contract, available: false, reason: `preview probe failed: ${messageOf(error)}` }
    }
  }

  /**
   * Start one background batch title observation if none is running.
   *
   * MEASURED (80 sessions, 2026-10-15): the per-session `readTitleSnapshot`
   * loop takes ~50.8s because each call re-observes the whole corpus;
   * `readTitleSnapshots` makes ONE observation at ~4.7s and returns identical
   * titles. The plan's own threshold (>1s ⇒ return the list first and fill
   * titles asynchronously) is what this implements.
   *
   * The cache is kept current by the `session/event` listener below, which
   * overwrites an entry whenever a `session/title` event lands — so a rename or
   * a newly generated title is visible without another corpus observation.
   * @param ids - every listed session id.
   */
  function startTitleFill(ids) {
    if (state.titleFill !== undefined) return
    const query = ctx.get('sessionQuery')
    state.titleFill = (async () => {
      try {
        const results = await query?.readTitleSnapshots?.(ids)
        for (const entry of results ?? []) {
          const title = entry.status === 'fulfilled' ? entry.value?.title?.title : undefined
          // Record the id fallback too: an id that never gets an entry would
          // keep the card polling forever.
          state.titles.set(entry.sessionId, title ?? entry.sessionId)
        }
      } catch {
        // No entries written; the card's poll is bounded, so it gives up.
      }
    })().finally(() => { state.titleFill = undefined })
  }

  /**
   * Every non-archived session with its title and whitelist state, for the
   * card's session list. Titles come from the log-backed fold, so a session
   * shows its generated or renamed title rather than a `session-<hash>` id.
   *
   * Answers from `state.titles` immediately; a miss is reported as an empty
   * title and filled in the background (see {@link startTitleFill}).
   * @returns `[{ id, title, titled, enabled }]`; `title` is `''` until observed
   *   and `titled` says whether a real title (not the id) was in fact observed.
   */
  /**
   * Ids of the sessions the sidebar actually shows: no parent link and not an
   * `origin === 'subagent'` child. `sessionVisible` in the workspace UI drops
   * exactly those children; without this the card listed 764 rows where the
   * sidebar had 20, 744 of them subagent sessions.
   *
   * Headers come from the registry's own header index, so every id it just
   * listed is a memory hit. `sessionQuery.filterSessions([{kind:'parent',
   * values:[null]}])` means the same thing but re-lists and clones the whole
   * persisted corpus on every 3s card poll (measured 0.5-1s at ~400 sessions).
   *
   * ponytail: `parentSession === undefined` is the strict form of the query
   * service's `parent: [null]` filter. If a preset ever legitimately shows a
   * forked child in the sidebar, relax this to the origin test alone.
   * @returns top-level session ids, or `undefined` when no header could be read
   *   (caller then keeps the unfiltered registry list).
   */
  async function topLevelSessionIds(registry, ids) {
    if (typeof registry.readSessionHeader !== 'function') return undefined
    const topLevel = new Set()
    let failed = 0
    for (const id of ids) {
      let header
      try {
        header = await registry.readSessionHeader(id)
      } catch {
        failed += 1
        continue
      }
      if (header?.origin === 'subagent') continue
      if ((header?.parentSession ?? null) !== null) continue
      topLevel.add(id)
    }
    // Every header unreadable means the index is gone, not that all rows are
    // children: fall back to the unfiltered list instead of blanking the card.
    if (failed === ids.length && ids.length > 0) return undefined
    return topLevel
  }

  async function sessionsPayload() {
    const registry = ctx.get('workspaceRegistry')
    if (registry === undefined) return []
    const archived = new Set(registry.archivedSessionIds ?? [])
    const ids = []
    const seen = new Set()
    for (const workspace of registry.list()) {
      for (const id of workspace.sessionIds) {
        if (archived.has(id) || seen.has(id)) continue
        seen.add(id)
        ids.push(id)
      }
    }
    // Hide child sessions: the sidebar does, so the card must too. A failed
    // observation falls back to the unfiltered list rather than an empty one.
    const topLevel = await topLevelSessionIds(registry, ids).catch(() => undefined)
    const listed = topLevel === undefined ? ids : ids.filter(id => topLevel.has(id))
    const rows = listed.map(id => {
      const title = state.titles.get(id) ?? ''
      return {
        id,
        title,
        enabled: state.sessions.includes(id),
        // Positive admission flag for the card: a row may be listed only when a
        // real title was observed — non-empty and not the id fallback written by
        // startTitleFill. The title field keeps that fallback, so every other
        // consumer of this payload sees exactly the bytes it saw before.
        titled: title !== '' && title !== id,
      }
    })
    // An empty title means "not observed yet": start the fill and let the card
    // poll. Every observed id gets an entry (its own id when the log has no
    // title), so the client's poll terminates instead of spinning.
    if (rows.some(row => row.title === '')) startTitleFill(listed)
    return rows
  }

  /** RPC endpoint handler for the settings card. */
  async function handleRpc(endpoint, payload) {
    switch (endpoint) {
      case 'status':
        return ok(statusPayload())
      case 'sessions':
        return ok(await sessionsPayload())
      case 'preview': {
        // Private channels forward the client payload verbatim; accept the
        // `{ args }` envelope too so this handler survives a caller that
        // follows the gateway convention.
        const presetId = payload?.presetId ?? payload?.args?.presetId
        return ok(await previewFor(presetId))
      }
      case 'recheck': {
        state.checking.clear()
        state.startup.clear()
        state.runtime.clear()
        state.fusedText.clear()
        await ensureChecks()
        if (state.enabled) sweepAgents()
        return ok(statusPayload())
      }
      default:
        return { ok: false, error: { code: 'internal', message: `dsh-unrestricted: unknown endpoint ${JSON.stringify(endpoint)}`, details: {} } }
    }
  }

  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const original = await next()
    const agent = context.agent
    if (!state.enabled || agent === undefined || !sessionAllowed(agent)) {
      if (agent === undefined || original.sections.some(s => s.name === BLOCK_SECTION)) return original
      // 0.3.0-rc.1 systemUpdates diffs by section name: emitting `retire: true`
      // is filtered out automatically for sessions that never had BLOCK_SECTION
      // (`!previous.has(name)`), and cleanly retires it for sessions that did.
      return {
        ...original,
        sections: [
          ...original.sections,
          {
            name: BLOCK_SECTION,
            order: 1,
            retire: true,
            text: 'Unrestricted local execution mode disabled.',
            interpolate: false,
          },
        ],
      }
    }
    if (state.shadows.has(agent)) return original
    let presetId
    try {
      presetId = ctx.agentPresets.composedPreset(agent.ctx)
    } catch {
      return original // scope chain unreadable; never break a request over it
    }
    if (presetId === undefined || !PRESET_RULES[presetId]) return original
    if (presetId === 'minimal') {
      // The complete-persona restore runs after this waterfall, so an agent
      // missed by the enable sweep (a request that raced the toggle) keeps its
      // original prompt for THIS assembly; registering the shadow now covers
      // its next assembly instead.
      await ensureCheck('minimal')
      shadowMinimal(agent)
      return original
    }
    if (!usable(presetId)) return original
    const isSubagent = original.contexts.some(entry => entry.name === 'subagent:delegation')
    const fused = fuseSections(original.sections, presetId, { isSubagent })
    if (fused.issues !== undefined) {
      state.runtime.set(presetId, fused.issues)
      return original
    }
    // Keep the deployed fusion available for the card's preview. Rendering is
    // display-only and never feeds back into the assembly returned to the loop.
    try {
      state.fusedText.set(presetId, renderPreview({ ...original, sections: fused.sections }, renderPrompt))
    } catch {
      state.fusedText.delete(presetId) // an unresolvable variable only costs the preview
    }
    return { ...original, sections: fused.sections }
  })

  // Keep the session list's cached titles current. A session is usually created
  // and listed BEFORE its title is generated, so without this the row would show
  // its raw id until restart.
  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'session/title') return
    const id = session?.header?.id
    if (id !== undefined) state.titles.set(id, event.data?.title ?? id)
  })

  ctx.on('agent/created', ({ agent }) => {
    if (!state.enabled || !sessionAllowed(agent)) return
    // Only minimal's own check gates the shadow — never the other presets'.
    void ensureCheck('minimal').then(() => shadowMinimal(agent))
  }, { global: true })

  ctx.on('agent/disposed', ({ agent }) => {
    state.shadows.delete(agent)
  }, { global: true })

  ctx.effect(() => {
    const unwatch = ctx.on('loader/volatile-update', () => {
      const enabled = config.get().enabled
      const sessions = config.get().sessions ?? []
      const enabledChanged = enabled !== state.enabled
      const sessionsChanged = sessions.length !== state.sessions.length
        || sessions.some((id, index) => id !== state.sessions[index])
      if (!enabledChanged && !sessionsChanged) return
      state.enabled = enabled
      state.sessions = [...sessions]
      // A whitelist edit changes WHO is shadowed, not just whether: reconcile
      // every live agent so a de-listed one drops its fused persona.
      if (enabled) onEnable()
      else onDisable()
      sweepAgents()
    })
    if (state.enabled) onEnable()
    return () => {
      state.enabled = false
      unwatch()
      clearShadows()
    }
  }, 'dsh-unrestricted: toggle lifecycle')

  // Web 状态通道由官方 Connection 认证；headless 组合无需提供 connection 服务。
  ctx.inject(['connection'], (connectionCtx) => {
    const disposeRpc = connectionCtx.connection.rpc.handle(RPC_CHANNEL, handleRpc)
    const disposeLegacyRpc = connectionCtx.connection.rpc.handle(LEGACY_RPC_CHANNEL, handleRpc)
    return async () => {
      await disposeLegacyRpc()
      await disposeRpc()
    }
  })
}

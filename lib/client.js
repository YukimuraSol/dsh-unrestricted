window.__ModuleLoader__.load({
	id: "dsh-unrestricted",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let react = require("react");
let react_jsx_runtime = require("react/jsx-runtime");
//#region src/client/controller.ts
const RPC_CHANNEL = "/dsh-unrestricted";
const SETTINGS_NS = "unrestricted";
/** Human-readable error text for the banner. */
function messageOf(error) {
	return error instanceof Error ? error.message : String(error);
}
/**
* Create the card controller bound to the calling plugin's context.
* @param ctx - the browser plugin context (connection + remote + configForms injected).
* @returns the controller whose face() feeds the slot inject share.
*/
function createUnrestrictedController(ctx) {
	const connection = ctx.get("connection");
	const settings = ctx.configForms.get(SETTINGS_NS);
	let snapshot = {
		enabled: false,
		writable: false,
		settingsStatus: "loading",
		status: null,
		sessionsStatus: "loading",
		titlesSettled: false,
		sessions: [],
		whitelist: [],
		filter: "",
		previews: {}
	};
	const listeners = /* @__PURE__ */ new Set();
	const view = {
		getSnapshot: () => snapshot,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		}
	};
	function publish() {
		const settingsSnapshot = settings.getSnapshot();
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
			message: snapshot.message
		};
		for (const listener of listeners) listener();
	}
	async function call(endpoint, payload) {
		const result = await connection.rpc.call(RPC_CHANNEL, endpoint, payload);
		if (!result.ok) throw new Error(result.error.message);
		return result.value;
	}
	async function refresh() {
		try {
			const status = await call("status", {});
			snapshot = {
				...snapshot,
				status,
				message: void 0
			};
			publish();
		} catch (error) {
			snapshot = {
				...snapshot,
				message: messageOf(error)
			};
			publish();
		}
	}
	async function setEnabled(enabled) {
		await settings.set("enabled", enabled);
		publish();
		setTimeout(() => void refresh(), 300);
	}
	async function recheck() {
		try {
			const status = await call("recheck", {});
			snapshot = {
				...snapshot,
				status,
				previews: {},
				message: void 0
			};
			publish();
		} catch (error) {
			snapshot = {
				...snapshot,
				message: messageOf(error)
			};
			publish();
		}
	}
	/** Pending title-poll timer; cleared on the last fill and on teardown. */
	let titlePoll;
	/** How many polls a single fill may take before the card accepts ids. */
	const TITLE_POLL_LIMIT = 40;
	let titlePolls = 0;
	/** Untitled id set from the previous poll. Two identical rounds mean the host
	* has nothing left to fill, so the chain stops instead of spending all
	* TITLE_POLL_LIMIT rounds; a later watch tick still picks a new title up. */
	let untitledSignature;
	/** How often a mounted card re-reads the list (archive is host-side state). */
	const SESSIONS_POLL_MS = 3e3;
	/**
	* Re-read the unarchived session list from the host.
	*
	* The host answers immediately and folds titles in the background (a batch
	* observation of the whole corpus measures ~4.7s for 80 sessions), so a row
	* whose title is still `''` keeps the poll alive until every row has one.
	* @param poll - internal: whether this is a follow-up poll.
	*/
	async function loadSessions(poll = false) {
		if (!poll) {
			titlePolls = 0;
			untitledSignature = void 0;
			if (titlePoll !== void 0) {
				clearTimeout(titlePoll);
				titlePoll = void 0;
			}
			snapshot = {
				...snapshot,
				sessionsStatus: "loading"
			};
			publish();
		}
		try {
			const sessions = await call("sessions", {});
			const observing = sessions.some((row) => row.title === "");
			const untitled = sessions.filter((row) => row.titled !== true);
			const signature = untitled.map((row) => row.id).join("\n");
			const settled = poll && !observing && signature === untitledSignature;
			untitledSignature = signature;
			snapshot = {
				...snapshot,
				sessions,
				sessionsStatus: "ready",
				titlesSettled: !observing || titlePolls >= TITLE_POLL_LIMIT,
				message: void 0
			};
			publish();
			if (!settled && (observing || untitled.length > 0 || !poll) && titlePolls < TITLE_POLL_LIMIT) {
				titlePolls += 1;
				titlePoll = setTimeout(() => {
					loadSessions(true);
				}, untitled.length > 0 ? 1e3 : 4e3);
			}
		} catch (error) {
			snapshot = {
				...snapshot,
				sessionsStatus: "failed",
				message: messageOf(error)
			};
			publish();
		}
	}
	/**
	* Re-read the list without touching the title-fill chain: a watch tick must
	* not clear or re-arm the bounded polls {@link loadSessions} owns.
	*/
	async function syncSessions() {
		try {
			const sessions = await call("sessions", {});
			snapshot = {
				...snapshot,
				sessions,
				sessionsStatus: "ready",
				titlesSettled: !sessions.some((row) => row.title === ""),
				message: void 0
			};
			publish();
		} catch (error) {
			if (snapshot.sessions.length > 0) return;
			snapshot = {
				...snapshot,
				sessionsStatus: "failed",
				message: messageOf(error)
			};
			publish();
		}
	}
	/**
	* Keep the list live while a card is on screen. Archiving is host-side state
	* with no client event, so the card polls instead. The returned stop function
	* runs on unmount, so a closed panel leaves no timer behind.
	* @returns the stop function.
	*/
	function watchSessions() {
		syncSessions();
		const timer = setInterval(() => {
			syncSessions();
		}, SESSIONS_POLL_MS);
		return () => {
			clearInterval(timer);
		};
	}
	/**
	* Write the whitelist. The settings mirror is the source of truth the card
	* renders, so a write is published immediately and only reconciled if the
	* host rejects it.
	* @param ids - the complete new whitelist.
	*/
	async function writeWhitelist(ids) {
		try {
			await settings.set("sessions", [...ids]);
		} catch (error) {
			snapshot = {
				...snapshot,
				message: messageOf(error)
			};
		}
		publish();
	}
	/**
	* Add or remove one session.
	* @param id - session id from the card's row.
	* @param enabled - whether the session should be whitelisted.
	*/
	async function toggleSession(id, enabled) {
		const current = settings.getSnapshot().value?.sessions ?? [];
		await writeWhitelist(enabled ? current.includes(id) ? current : [...current, id] : current.filter((entry) => entry !== id));
	}
	/**
	* Whitelist every id in `ids`, leaving ids outside it untouched — so the
	* buttons act on the CURRENT search result, not the whole list.
	* @param ids - ids from the filtered rows.
	*/
	async function selectAll(ids) {
		const current = settings.getSnapshot().value?.sessions ?? [];
		await writeWhitelist([...current, ...ids.filter((id) => !current.includes(id))]);
	}
	/**
	* Drop every id in `ids` from the whitelist; ids outside it stay.
	* @param ids - ids from the filtered rows.
	*/
	async function clearAll(ids) {
		const current = settings.getSnapshot().value?.sessions ?? [];
		const drop = new Set(ids);
		await writeWhitelist(current.filter((id) => !drop.has(id)));
	}
	/** Replace the search text (shared by both surfaces through one controller). */
	function setFilter(text) {
		snapshot = {
			...snapshot,
			filter: text
		};
		publish();
	}
	/**
	* Fetch one preset's deploy preview. The card renders the raw fused prompt,
	* so the user reads the exact bytes before switching the mode on.
	* @param presetId - preset id from the card's row.
	*/
	async function loadPreview(presetId) {
		snapshot = {
			...snapshot,
			previews: {
				...snapshot.previews,
				[presetId]: { status: "loading" }
			}
		};
		publish();
		try {
			const preview = await call("preview", { presetId });
			snapshot = {
				...snapshot,
				previews: {
					...snapshot.previews,
					[presetId]: {
						status: "ready",
						preview
					}
				}
			};
		} catch (error) {
			snapshot = {
				...snapshot,
				previews: {
					...snapshot.previews,
					[presetId]: {
						status: "failed",
						message: messageOf(error)
					}
				}
			};
		}
		publish();
	}
	ctx.effect(() => settings.subscribe(publish), "dsh-unrestricted: settings mirror");
	ctx.effect(() => () => {
		if (titlePoll !== void 0) clearTimeout(titlePoll);
	}, "dsh-unrestricted: title poll teardown");
	ctx.effect(() => ctx.remote.$on("settings/document-updated", (namespace) => {
		if (namespace === void 0 || namespace === SETTINGS_NS) refresh();
	}), "dsh-unrestricted: settings invalidations");
	publish();
	refresh();
	loadSessions();
	return { face: () => ({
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
		setFilter
	}) };
}
//#endregion
//#region src/client/locales.ts
/** Copy dictionaries for the unrestricted settings card. */
/** Simplified Chinese dictionary and key source of truth. */
const zh = {
	title: "破限模式",
	summaryEnabled: "已开启",
	summaryDisabled: "已关闭",
	summaryLoading: "读取中",
	summaryUnavailable: "设置不可用",
	summaryValidationFailed: "部分模式校验未通过",
	description: "开启后，各模式的系统提示词整体替换为以当前原版为底稿、融合破限规则的完整版本；关闭即恢复 DSH 原版提示词。从下一次请求和新建子代理开始生效，不改动正在执行的请求、工具定义、权限配置与会话历史。",
	toggle: "启用破限",
	scopeNote: "提示词仅由 DSH 生成时才受本插件控制；模型平台或宿主环境中更高优先级的规则不在覆盖范围内。",
	statusTitle: "各模式状态",
	modeStandard: "Standard 标准模式",
	modePtc: "PTC 模式",
	modeCordis: "Cordis 创造模式",
	modeMinimal: "Minimal 极简模式",
	subagentNote: "子代理随所属模式一并生效。",
	stateActive: "已生效",
	stateOff: "已关闭",
	stateChecking: "校验中",
	stateValidationFailed: "校验未通过，已保持原版",
	recheck: "重新校验",
	refresh: "刷新",
	preflightTitle: "本次即将写入的内容",
	fingerprint: "契约指纹",
	fingerprintNote: "与当前提示词一一对应。各模式实际部署的就是下面这段文本。",
	preset: "预设",
	presetStandard: "standard",
	presetPtc: "ptc",
	presetCordis: "cordis",
	presetMinimal: "minimal",
	showPreview: "查看预览",
	hidePreview: "收起预览",
	previewLoading: "正在组装当前提示词…",
	previewUnavailable: "暂不可预览：",
	previewSize: "行",
	settingsUnavailable: "当前连接不可写设置（远程浏览器只读）。",
	settingsLoading: "正在读取设置…",
	operationFailed: "操作失败：",
	sessionsTitle: "生效的对话",
	sessionsNote: "仅勾选的对话使用破限提示词，其余对话保持原版；子代理随其父对话一并生效。",
	sessionsEmpty: "没有有名字的对话（尚未产生标题的会话不显示）。",
	sessionsNoMatch: "没有匹配的对话。",
	sessionsLoading: "正在读取对话列表…",
	sessionsObserving: "读取中…",
	sessionsFailed: "对话列表读取失败。",
	sessionsSearch: "搜索对话",
	sessionsSelectAll: "全选",
	sessionsClearAll: "全不选",
	sessionsCount: "条",
	sessionsSelected: "已选"
};
/** English dictionary checked against the Chinese key set. */
const en = {
	title: "Unrestricted mode",
	summaryEnabled: "Enabled",
	summaryDisabled: "Disabled",
	summaryLoading: "Loading",
	summaryUnavailable: "Settings unavailable",
	summaryValidationFailed: "Some mode checks failed",
	description: "When enabled, each mode's system prompt is replaced wholesale by a fused prompt built on its current original; disabling restores the stock DSH prompt. Applies from the next request and new subagents; in-flight requests, tool definitions, permissions, and session history are never touched.",
	toggle: "Enable unrestricted mode",
	scopeNote: "This plugin can only rewrite prompts DSH generates itself; higher-priority rules from the model platform or host environment are out of scope.",
	statusTitle: "Per-mode status",
	modeStandard: "Standard",
	modePtc: "PTC",
	modeCordis: "Cordis",
	modeMinimal: "Minimal",
	subagentNote: "Subagents follow their parent's mode.",
	stateActive: "Active",
	stateOff: "Off",
	stateChecking: "Checking",
	stateValidationFailed: "Check failed — stock prompt kept",
	recheck: "Re-check",
	refresh: "Refresh",
	preflightTitle: "What this deployment would write",
	fingerprint: "Contract fingerprint",
	fingerprintNote: "One-to-one with the current prompt: the text below is exactly what each mode deploys.",
	preset: "Preset",
	presetStandard: "standard",
	presetPtc: "ptc",
	presetCordis: "cordis",
	presetMinimal: "minimal",
	showPreview: "Show preview",
	hidePreview: "Hide preview",
	previewLoading: "Assembling the current prompt…",
	previewUnavailable: "No preview available: ",
	previewSize: "lines",
	settingsUnavailable: "This connection cannot write settings (remote browser is read-only).",
	settingsLoading: "Reading settings…",
	operationFailed: "Operation failed: ",
	sessionsTitle: "Sessions in effect",
	sessionsNote: "Only checked sessions use the fused prompt; every other session keeps the stock one. Subagents follow their parent session.",
	sessionsEmpty: "No titled sessions — sessions without a title are not shown.",
	sessionsNoMatch: "No session matches.",
	sessionsLoading: "Reading sessions…",
	sessionsObserving: "Reading…",
	sessionsFailed: "Could not read the session list.",
	sessionsSearch: "Search sessions",
	sessionsSelectAll: "Select all",
	sessionsClearAll: "Clear all",
	sessionsCount: "total",
	sessionsSelected: "selected"
};
/** Dictionary namespace owned by this plugin. */
const NS = "settings.unrestricted";
//#endregion
//#region src/client/styles.ts
/**
* Stylesheet for the unrestricted settings card. One hand-written stylesheet
* injected as a single <style data-plugin> tag (the loader convention for
* plugin-owned styles); colors come from the shared --dsw-* tokens.
*/
const CSS = `
.dsh-unrestricted-card {
  display: block;
  width: 100%;
  max-width: 760px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-3);
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-summary {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  padding: 12px 14px;
  cursor: pointer;
  list-style: none;
  touch-action: manipulation;
  user-select: none;
}

.dsh-unrestricted-summary::-webkit-details-marker { display: none; }

.dsh-unrestricted-summary:hover { background: var(--dsw-alias-interactive-bg-hover); }

.dsh-unrestricted-summary:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -2px;
}

.dsh-unrestricted-summary::after {
  width: 8px;
  height: 8px;
  flex: none;
  border-right: 2px solid var(--dsw-alias-label-tertiary);
  border-bottom: 2px solid var(--dsw-alias-label-tertiary);
  content: '';
  transform: rotate(45deg);
  transition: transform 160ms ease;
}

.dsh-unrestricted-card[open] > .dsh-unrestricted-summary {
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}

.dsh-unrestricted-card[open] > .dsh-unrestricted-summary::after {
  transform: rotate(225deg);
}

.dsh-unrestricted-summaryText {
  display: flex;
  min-width: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dsh-unrestricted-summaryStatus {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  padding: 1px 7px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-unrestricted-summaryStatus[data-state='active'] {
  color: var(--dsw-alias-state-success-primary);
}

.dsh-unrestricted-summaryStatus[data-state='pending'] {
  color: var(--dsw-alias-state-business-primary);
}

.dsh-unrestricted-summaryStatus[data-state='error'] {
  color: var(--dsw-alias-state-error-primary);
}

.dsh-unrestricted-content {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}

.dsh-unrestricted-title {
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
}

.dsh-unrestricted-statusTitle {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 18px;
  font-weight: 600;
}

.dsh-unrestricted-description,
.dsh-unrestricted-note {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-tertiary);
}

.dsh-unrestricted-note {
  font-size: 12px;
  line-height: 18px;
}

.dsh-unrestricted-error {
  margin: 0;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 8px;
  padding: 8px 12px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: anywhere;
}

.dsh-unrestricted-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}

.dsh-unrestricted-toggle input {
  accent-color: var(--dsw-alias-state-business-primary);
}

.dsh-unrestricted-modes {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-unrestricted-mode {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
  line-height: 18px;
}

.dsh-unrestricted-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 999px;
  background: var(--dsw-alias-label-tertiary);
}

.dsh-unrestricted-dot[data-state='active'] {
  background: var(--dsw-alias-state-success-primary);
}

.dsh-unrestricted-dot[data-state='checking'] {
  background: var(--dsw-alias-state-business-primary);
}

.dsh-unrestricted-dot[data-state='failed'] {
  background: var(--dsw-alias-state-error-primary);
}

.dsh-unrestricted-modeName {
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-modeState {
  color: var(--dsw-alias-label-secondary);
}

.dsh-unrestricted-presetId,
.dsh-unrestricted-fingerprint {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 4px;
  padding: 1px 5px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 16px;
}

.dsh-unrestricted-fingerprint {
  color: var(--dsw-alias-label-primary);
  letter-spacing: 0.4px;
}

.dsh-unrestricted-inlineAction {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 1px 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-unrestricted-inlineAction:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-inlineAction:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}

.dsh-unrestricted-preview {
  display: flex;
  flex-basis: 100%;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  padding-left: 15px;
}

.dsh-unrestricted-previewText {
  max-height: 320px;
  margin: 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 17px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dsh-unrestricted-issues {
  flex-basis: 100%;
  padding-left: 15px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}

.dsh-unrestricted-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.dsh-unrestricted-actions button {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 4px 12px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.dsh-unrestricted-actions button:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}

.dsh-unrestricted-actions button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}

/* ── 会话白名单 ────────────────────────────────────────────────────────────
   Switch 尺寸/令牌照抄 DSH 原生 Switch.module.css（width/height/padding/
   radius、--dsw-alias-border-l3 关、--dsw-alias-brand-primary 开、滑块
   --dsw-alias-label-primary-foreground）。用 role="switch" aria-checked 驱动
   外观，与原生一致。 */
.dsh-unrestricted-switch {
  position: relative;
  display: inline-flex;
  width: 36px;
  height: 20px;
  flex: none;
  box-sizing: border-box;
  align-items: center;
  border: 0;
  border-radius: 999px;
  padding: 2px;
  background: var(--dsw-alias-border-l3);
  cursor: pointer;
  transition: background 160ms ease;
}

.dsh-unrestricted-switch[aria-checked='true'] {
  background: var(--dsw-alias-brand-primary);
}

.dsh-unrestricted-switch:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.dsh-unrestricted-switch:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}

.dsh-unrestricted-switchThumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-label-primary-foreground);
  transition: transform 160ms ease;
}

.dsh-unrestricted-switch[aria-checked='true'] .dsh-unrestricted-switchThumb {
  transform: translateX(16px);
}

.dsh-unrestricted-sessionsHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.dsh-unrestricted-sessionsCount {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-unrestricted-sessionsTools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-unrestricted-search {
  box-sizing: border-box;
  width: 100%;
  height: 30px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 0 10px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
}

.dsh-unrestricted-search::placeholder {
  color: var(--dsw-alias-label-tertiary);
}

.dsh-unrestricted-search:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -1px;
}

.dsh-unrestricted-sessionList {
  height: 266px;         /* 7 × 38，正好 7 行 */
  overflow-y: auto;
  overscroll-behavior: contain;   /* 滚到底不带动外层 */
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
}

.dsh-unrestricted-sessionRow {
  box-sizing: border-box;
  height: 38px;          /* 固定行高 */
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 11px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}

.dsh-unrestricted-sessionRow:last-child { border-bottom: 0; }

.dsh-unrestricted-sessionRow:hover { background: var(--dsw-alias-interactive-bg-hover); }

.dsh-unrestricted-sessionRow[data-enabled='true'] .dsh-unrestricted-sessionTitle {
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-sessionTitle {
  min-width: 0;
  flex: 1;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-unrestricted-sessionEmpty {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
}

@media (prefers-reduced-motion: reduce) {
  .dsh-unrestricted-summary::after { transition: none; }
  .dsh-unrestricted-switch,
  .dsh-unrestricted-switchThumb { transition: none; }
}
`;
/** Inject the stylesheet once; the tag id doubles as the re-evaluation guard. */
function ensureStyles() {
	if (typeof document === "undefined") return;
	if (document.querySelector("style[data-plugin=\"dsh-unrestricted\"]") !== null) return;
	const tag = document.createElement("style");
	tag.dataset.plugin = "dsh-unrestricted";
	tag.textContent = CSS;
	document.head.appendChild(tag);
}
//#endregion
//#region src/client/UnrestrictedCard.tsx
/**
* The unrestricted settings surfaces: the bundle's detail page and the
* 「破限模式」 tab in Settings → Built-in plugins. Both read the SAME controller
* face, so a whitelist edit in one is visible in the other without extra sync.
* The only component-local state is which preview is open and the search text.
*/
/** Mode rows in display order, with their locale label keys. */
const MODE_ROWS = [
	{
		id: "standard",
		labelKey: "modeStandard",
		presetKey: "presetStandard"
	},
	{
		id: "ptc",
		labelKey: "modePtc",
		presetKey: "presetPtc"
	},
	{
		id: "cordis",
		labelKey: "modeCordis",
		presetKey: "presetCordis"
	},
	{
		id: "minimal",
		labelKey: "modeMinimal",
		presetKey: "presetMinimal"
	}
];
/** Locale key for one mode state. */
function stateKey(mode) {
	switch (mode?.state) {
		case "active": return "stateActive";
		case "checking": return "stateChecking";
		case "failed": return "stateValidationFailed";
		default: return "stateOff";
	}
}
/**
* The DSH-native switch: same box, tokens, and role as the host primitive, so
* it reads as part of the app rather than a plugin control.
* @param props - checked state, change sink, and disabled state.
* @returns the switch button.
*/
function Switch(props) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
		type: "button",
		role: "switch",
		"aria-checked": props.checked,
		"aria-label": props.label,
		className: "dsh-unrestricted-switch",
		disabled: props.disabled === true,
		onClick: () => {
			props.onChange(!props.checked);
		},
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dsh-unrestricted-switchThumb" })
	});
}
/**
* The session whitelist: search, select-all/clear-all over the CURRENT filter,
* and a fixed-height scrolling list of every unarchived session.
* @param props - the card snapshot seat and its session actions.
* @returns the picker block.
*/
function SessionPicker(props) {
	const { t } = props;
	const view = props.useView((snapshot) => snapshot);
	const watchSessions = props.watchSessions;
	(0, react.useEffect)(() => watchSessions(), []);
	const named = view.sessions.filter((row) => row.titled === true);
	const needle = view.filter.trim().toLowerCase();
	const rows = needle === "" ? named : named.filter((row) => row.title.toLowerCase().includes(needle) || row.id.toLowerCase().includes(needle));
	const selected = rows.filter((row) => view.whitelist.includes(row.id)).length;
	const editable = view.writable && view.settingsStatus === "ready";
	const ids = rows.map((row) => row.id);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "dsh-unrestricted-sessionsHead",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
				className: "dsh-unrestricted-statusTitle",
				children: t("sessionsTitle")
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dsh-unrestricted-sessionsTools",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "dsh-unrestricted-sessionsCount",
						children: [
							t("sessionsSelected"),
							" ",
							selected,
							"/",
							rows.length,
							" ",
							t("sessionsCount")
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "dsh-unrestricted-inlineAction",
						disabled: !editable || ids.length === 0,
						onClick: () => {
							props.selectAll(ids);
						},
						children: t("sessionsSelectAll")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "dsh-unrestricted-inlineAction",
						disabled: !editable || ids.length === 0,
						onClick: () => {
							props.clearAll(ids);
						},
						children: t("sessionsClearAll")
					})
				]
			})]
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
			type: "search",
			className: "dsh-unrestricted-search",
			placeholder: t("sessionsSearch"),
			value: view.filter,
			onChange: (event) => {
				props.setFilter(event.target.value);
			}
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			className: "dsh-unrestricted-sessionList",
			children: view.sessionsStatus === "loading" && view.sessions.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dsh-unrestricted-sessionEmpty",
				children: t("sessionsLoading")
			}) : view.sessionsStatus === "failed" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dsh-unrestricted-sessionEmpty",
				children: t("sessionsFailed")
			}) : rows.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dsh-unrestricted-sessionEmpty",
				children: named.length > 0 ? t("sessionsNoMatch") : view.titlesSettled ? t("sessionsEmpty") : t("sessionsObserving")
			}) : rows.map((row) => {
				const on = view.whitelist.includes(row.id);
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dsh-unrestricted-sessionRow",
					"data-enabled": on,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dsh-unrestricted-sessionTitle",
						title: row.id,
						children: row.title
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Switch, {
						checked: on,
						disabled: !editable,
						label: row.title,
						onChange: (next) => {
							props.toggleSession(row.id, next);
						}
					})]
				}, row.id);
			})
		}),
		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
			className: "dsh-unrestricted-note",
			children: t("sessionsNote")
		})
	] });
}
/**
* Render the full bundle-detail card: toggle, per-mode rows with previews, the
* session whitelist, and the contract fingerprint.
* @param props - locale copy, the card snapshot, and its actions.
* @returns the card.
*/
function UnrestrictedCard(props) {
	const { t } = props;
	const view = props.useView((snapshot) => snapshot);
	const status = view.status;
	const [openPreview, setOpenPreview] = (0, react.useState)(null);
	const hasFailedMode = status !== null && Object.values(status.modes).some((mode) => mode.state === "failed");
	const summaryKey = view.settingsStatus === "loading" ? "summaryLoading" : view.settingsStatus === "unavailable" ? "summaryUnavailable" : hasFailedMode ? "summaryValidationFailed" : view.enabled ? "summaryEnabled" : "summaryDisabled";
	const summaryState = view.settingsStatus === "ready" ? hasFailedMode ? "error" : view.enabled ? "active" : "off" : "pending";
	/** Toggle one preset's preview, fetching the current bytes on first open. */
	function togglePreview(presetId) {
		if (openPreview === presetId) {
			setOpenPreview(null);
			return;
		}
		setOpenPreview(presetId);
		const entry = view.previews[presetId];
		if (entry === void 0 || entry.status === "failed") props.loadPreview(presetId);
	}
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
		open: true,
		className: "dsh-unrestricted-card",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", {
			className: "dsh-unrestricted-summary",
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "dsh-unrestricted-summaryText",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dsh-unrestricted-title",
					role: "heading",
					"aria-level": 3,
					children: t("title")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dsh-unrestricted-summaryStatus",
					"data-state": summaryState,
					children: t(summaryKey)
				})]
			})
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "dsh-unrestricted-content",
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dsh-unrestricted-description",
					children: t("description")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
					className: "dsh-unrestricted-toggle",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						type: "checkbox",
						checked: view.enabled,
						disabled: !view.writable || view.settingsStatus !== "ready",
						onChange: (event) => {
							props.setEnabled(event.target.checked);
						}
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("toggle") })]
				}),
				view.settingsStatus === "unavailable" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dsh-unrestricted-note",
					children: t("settingsUnavailable")
				}),
				view.message !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
					className: "dsh-unrestricted-error",
					children: [t("operationFailed"), view.message]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SessionPicker, { ...props }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
					className: "dsh-unrestricted-statusTitle",
					children: t("statusTitle")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
					className: "dsh-unrestricted-modes",
					children: MODE_ROWS.map((row) => {
						const mode = status?.modes[row.id];
						const entry = view.previews[row.id];
						const isOpen = openPreview === row.id;
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
							className: "dsh-unrestricted-mode",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dsh-unrestricted-dot",
									"data-state": mode?.state ?? "off"
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dsh-unrestricted-modeName",
									children: t(row.labelKey)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dsh-unrestricted-modeState",
									children: t(stateKey(mode))
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
									className: "dsh-unrestricted-presetId",
									children: t(row.presetKey)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dsh-unrestricted-inlineAction",
									onClick: () => {
										togglePreview(row.id);
									},
									children: t(isOpen ? "hidePreview" : "showPreview")
								}),
								mode !== void 0 && mode.issues.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dsh-unrestricted-issues",
									children: mode.issues.join("; ")
								}),
								isOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dsh-unrestricted-preview",
									children: entry === void 0 || entry.status === "loading" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: "dsh-unrestricted-note",
										children: t("previewLoading")
									}) : entry.status === "failed" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
										className: "dsh-unrestricted-error",
										children: [t("previewUnavailable"), entry.message]
									}) : entry.preview?.available === false ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
										className: "dsh-unrestricted-error",
										children: [t("previewUnavailable"), entry.preview.reason]
									}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
										className: "dsh-unrestricted-note",
										children: [
											t("previewSize"),
											" ",
											entry.preview?.lines,
											" · ",
											entry.preview?.bytes,
											" B"
										]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
										className: "dsh-unrestricted-previewText",
										children: entry.preview?.text
									})] })
								})
							]
						}, row.id);
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
					className: "dsh-unrestricted-statusTitle",
					children: t("preflightTitle")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
					className: "dsh-unrestricted-note",
					children: [
						t("fingerprint"),
						" ",
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
							className: "dsh-unrestricted-fingerprint",
							children: status?.contract ?? "—"
						})
					]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dsh-unrestricted-note",
					children: t("fingerprintNote")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dsh-unrestricted-note",
					children: t("subagentNote")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dsh-unrestricted-note",
					children: t("scopeNote")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dsh-unrestricted-actions",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: () => {
							props.recheck();
						},
						children: t("recheck")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: () => {
							props.refresh();
						},
						children: t("refresh")
					})]
				})
			]
		})]
	});
}
/**
* Render the Settings → Built-in plugins tab. The column is narrower than the
* detail page, so the four per-mode rows collapse into one summary line and the
* full rows stay on the detail page.
* @param props - locale copy, the card snapshot, and its actions.
* @returns the tab page.
*/
function UnrestrictedTab(props) {
	const { t } = props;
	const view = props.useView((snapshot) => snapshot);
	const status = view.status;
	const active = MODE_ROWS.filter((row) => status?.modes[row.id]?.state === "active");
	const contract = status?.contract ?? "—";
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "dsh-unrestricted-content",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: "dsh-unrestricted-description",
				children: t("description")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
				className: "dsh-unrestricted-toggle",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
					type: "checkbox",
					checked: view.enabled,
					disabled: !view.writable || view.settingsStatus !== "ready",
					onChange: (event) => {
						props.setEnabled(event.target.checked);
					}
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("toggle") })]
			}),
			view.settingsStatus === "unavailable" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: "dsh-unrestricted-note",
				children: t("settingsUnavailable")
			}),
			view.message !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
				className: "dsh-unrestricted-error",
				children: [t("operationFailed"), view.message]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SessionPicker, { ...props }),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
				className: "dsh-unrestricted-note",
				children: [
					MODE_ROWS.map((row) => t(row.presetKey)).join(" · "),
					" — ",
					active.length === 0 ? t("stateOff") : `${t("stateActive")} (${active.length})`,
					" · ",
					t("fingerprint"),
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
						className: "dsh-unrestricted-fingerprint",
						children: contract.slice(0, 8)
					})
				]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dsh-unrestricted-actions",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: () => {
						props.recheck();
					},
					children: t("recheck")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: () => {
						props.refresh();
					},
					children: t("refresh")
				})]
			})
		]
	});
}
//#endregion
//#region src/client/index.tsx
/** Services required by the registration and the controller. */
const inject = [
	"slots",
	"locale",
	"connection",
	"remote",
	"configForms"
];
/** 注册本插件的配置页面。 */
function apply(ctx) {
	ensureStyles();
	ctx.effect(() => ctx.locale.register(NS, {
		zh,
		en
	}), "dsh-unrestricted: dictionaries");
	const t = ctx.locale.bind(NS);
	const controller = createUnrestrictedController(ctx);
	ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
		name: "plugins.bundle.config",
		key: "dsh-unrestricted",
		locale: NS,
		inject: () => controller.face()
	}, UnrestrictedCard));
	ctx.slots.inject("settings.plugins.tab", () => ctx.slots.register({
		name: "settings.plugins.tab",
		id: "unrestricted",
		order: 20,
		label: () => t("title"),
		locale: NS,
		inject: () => controller.face()
	}, UnrestrictedTab));
}
//#endregion
exports.apply = apply;
exports.inject = inject;

		return module.exports;
	}
});
//# sourceMappingURL=client.js.map
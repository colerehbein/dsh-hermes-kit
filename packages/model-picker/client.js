/**
 * Hermes-style model picker for the DSH composer.
 *
 * The shape is lifted from the Hermes desktop app's model menu
 * (apps/desktop/src/app/shell/model-catalog-menu.tsx): one searchable panel
 * instead of drilled menus, a Favorites section above the providers, provider
 * groups that collapse, a star on every row (Shift+Enter from the keyboard),
 * per-model reasoning levels one key away, and a check on the active model.
 *
 * It registers into `conversation.input.model`, the composer's single model
 * seat. A dynamically registered entry shadows the shipped occupant, so this
 * replaces the stock two-level menu while keeping the same injected face
 * (the shared per-session ModelDirectory store and its select verb).
 */
window.__ModuleLoader__.load({
  id: '@dsh-local/hermes-model-picker',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'hermesModelPicker'
    /** localStorage key of starred provider::model pairs. */
    const FAV_KEY = 'dsh.hermes-model-picker.favorites'
    /** localStorage key of collapsed provider ids. */
    const COLLAPSE_KEY = 'dsh.hermes-model-picker.collapsed'
    /** localStorage key of explicitly visible family keys; null = never curated. */
    const VISIBLE_KEY = 'dsh.hermes-model-picker.visible'
    /** localStorage key of keys judged at the last save, so new arrivals default on. */
    const KNOWN_KEY = 'dsh.hermes-model-picker.known'
    /**
     * localStorage key of the reasoning level last chosen for one
     * provider::model. The Host only remembers the level of the model in use,
     * so switching away and back would silently reset a deliberate choice;
     * this keeps the level sticky per model the way the Hermes menu does.
     */
    const EFFORTS_KEY = 'dsh.hermes-model-picker.efforts'
    const OPENED_KEY = 'dsh.hermes-model-picker.opened'
    /** Groups above this size start collapsed so a 400-model provider is one row, not 400. */
    const AUTO_COLLAPSE_AT = 30
    /** Unique stylesheet tag so a reload does not append a second copy. */
    const CSS_TAG = '@dsh-local/hermes-model-picker/picker.css'

    const css = `
.dsh-hmp-root{position:relative;min-width:0}
.dsh-hmp-trigger{border-radius:var(--dsw-radius-sm);min-width:0;max-width:360px;height:28px;color:var(--dsw-alias-label-secondary);cursor:pointer;background:0 0;border:none;outline:none;align-items:center;gap:4px;padding:0 4px 0 8px;font-size:13px;font-weight:400;line-height:20px;display:flex}
.dsh-hmp-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-trigger:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dsh-hmp-trigger:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}
.dsh-hmp-label{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}
.dsh-hmp-seatProv{flex:none;box-sizing:border-box;height:18px;padding:0 5px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px;letter-spacing:.02em;white-space:nowrap;max-width:110px;overflow:hidden;text-overflow:ellipsis}
.dsh-hmp-caption{margin-left:4px;color:var(--dsw-alias-label-caption);flex-shrink:1000;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.dsh-hmp-seat{display:flex;align-items:center;gap:2px;min-width:0}
.dsh-hmp-level{flex:none;display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 6px 0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:0 0;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1;cursor:pointer;white-space:nowrap;text-transform:capitalize}
.dsh-hmp-level:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.dsh-hmp-level[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.dsh-hmp-level:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dsh-hmp-level:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}
.dsh-hmp-levelMenu{position:fixed;z-index:1150;box-sizing:border-box;min-width:140px;max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:1px;padding:4px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}
.dsh-hmp-levelOpt{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 8px;border:0;border-radius:var(--dsw-radius-sm);background:0 0;color:inherit;font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer;white-space:nowrap;text-transform:capitalize}
.dsh-hmp-levelOpt:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-levelOpt[aria-checked=true]{color:var(--dsw-alias-label-primary);font-weight:500}
.dsh-hmp-chev{color:var(--dsw-alias-label-caption);flex:none;transition:transform .12s}
.dsh-hmp-chevOpen{transform:rotate(180deg)}
.dsh-hmp-panel{position:fixed;z-index:1100;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;padding:4px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}
.dsh-hmp-searchRow{flex-shrink:0;position:relative;margin:2px 0 3px}
.dsh-hmp-search{box-sizing:border-box;width:100%;border-radius:var(--dsw-radius-md);background:0 0;border:0;padding:5px 30px 5px 7px;font-size:12px;line-height:normal;color:var(--dsw-alias-label-primary);outline:none}
.dsh-hmp-search::placeholder{color:var(--dsw-alias-label-caption)}
.dsh-hmp-clear{width:22px;height:22px;border-radius:50%;border:none;background:0 0;color:var(--dsw-alias-label-secondary);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;position:absolute;top:50%;right:4px;transform:translateY(-50%)}
.dsh-hmp-clear:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-list{min-height:0;overflow:hidden auto;padding-bottom:2px}
.dsh-hmp-section{padding:7px 8px 3px;font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
.dsh-hmp-groupHead{display:flex;align-items:center;gap:4px;width:100%;box-sizing:border-box;border:none;border-left:2px solid transparent;background:0 0;border-radius:0 var(--dsw-radius-sm) var(--dsw-radius-sm) 0;padding:6px 7px 6px 6px;margin-top:2px;cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:500;letter-spacing:.08em;text-transform:uppercase;text-align:left}
.dsh-hmp-groupHeadActive{border-left-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-hmp-groupHead:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-groupHeadStatic{cursor:default}
.dsh-hmp-groupHeadStatic:hover{background:0 0}

.dsh-hmp-groupHead:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.dsh-hmp-count{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-caption);font-weight:400;letter-spacing:0}
.dsh-hmp-row{display:flex;align-items:center;gap:4px;width:100%;box-sizing:border-box;min-height:32px;border:none;background:0 0;border-radius:var(--dsw-radius-md);padding:3px 6px 3px 2px;cursor:pointer;text-align:left;color:inherit;font:inherit}
.dsh-hmp-row:hover,.dsh-hmp-rowActive{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-row:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.dsh-hmp-star{flex:none;width:24px;height:24px;border:none;border-radius:var(--dsw-radius-sm);background:0 0;color:var(--dsw-alias-label-caption);opacity:.45;cursor:pointer;display:grid;place-items:center;padding:0}
.dsh-hmp-star:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-starOn{opacity:1;color:var(--dsw-alias-label-primary)}
.dsh-hmp-star:focus-visible{opacity:1;outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.dsh-hmp-copy{display:flex;flex-direction:column;flex:1;min-width:0;gap:1px}
.dsh-hmp-name{display:flex;align-items:center;gap:5px;min-width:0;font-size:13px;line-height:18px}
.dsh-hmp-nameText{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.dsh-hmp-hit{color:var(--dsw-alias-state-business-primary);font-weight:500}
.dsh-hmp-badge{flex:none;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:0 5px;font-size:10px;line-height:14px;color:var(--dsw-alias-label-tertiary)}
.dsh-hmp-effChip{flex:none;display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:0 0;color:var(--dsw-alias-label-caption);font:inherit;font-size:11px;line-height:1;cursor:pointer;white-space:nowrap;text-transform:capitalize}
.dsh-hmp-effChip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.dsh-hmp-effChip[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.dsh-hmp-effChipOn{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.dsh-hmp-effDot{width:4px;height:4px;border-radius:999px;background:currentColor;opacity:.5}
.dsh-hmp-prov{flex:none;color:var(--dsw-alias-label-caption);font-size:11px;line-height:1;margin-left:6px;max-width:34%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-hmp-footRow{display:flex;align-items:center;gap:8px;width:100%;border:none;background:0 0;border-radius:var(--dsw-radius-sm);padding:6px 8px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;text-align:left}
.dsh-hmp-footRow:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-hmp-footRow:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.dsh-hmp-footIcon{flex:none;width:14px;height:14px;display:grid;place-items:center;color:var(--dsw-alias-label-caption)}
.dsh-hmp-desc{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:15px;color:var(--dsw-alias-label-caption)}
.dsh-hmp-effortChip{flex:none;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:0 0;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px;padding:0 6px;cursor:pointer}
.dsh-hmp-effortChip:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.dsh-hmp-effortChip:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-1px}
.dsh-hmp-check{flex:0 0 16px;display:grid;place-items:center;color:var(--dsw-alias-label-primary)}
.dsh-hmp-efforts{padding:2px 0 4px 30px;display:flex;flex-wrap:wrap;gap:4px}
.dsh-hmp-effortOpt{border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);background:0 0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px;padding:1px 8px;cursor:pointer}
.dsh-hmp-effortOpt:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-effortOpt:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.dsh-hmp-effortOptOn{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary)}
.dsh-hmp-note{margin:2px 4px 4px;padding:6px 7px;border-radius:var(--dsw-radius-md);font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-module-platform)}
.dsh-hmp-error{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-hmp-retry{border:none;background:0 0;padding:0;font:inherit;font-weight:600;color:inherit;cursor:pointer;text-decoration:underline}
.dsh-hmp-empty{padding:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsh-hmp-foot{flex-shrink:0;display:flex;flex-direction:column;gap:2px;padding:5px 8px 3px;border-top:1px solid var(--dsw-alias-border-l1);margin-top:3px;font-size:10px;color:var(--dsw-alias-label-caption)}
.dsh-hmp-hints{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsh-hmp-footAction{display:flex;justify-content:flex-end}
.dsh-hmp-kbd{border:1px solid var(--dsw-alias-border-l1);border-radius:3px;padding:0 3px;font-size:10px;color:var(--dsw-alias-label-tertiary)}
.dsh-hmp-editHead{display:flex;align-items:center;justify-content:space-between;padding:2px 6px 4px;color:var(--dsw-alias-label-primary);font-size:12px;font-weight:500}
.dsh-hmp-footBtn{border:none;background:0 0;color:var(--dsw-alias-state-business-primary);font:inherit;font-size:11px;cursor:pointer;padding:2px 5px;border-radius:var(--dsw-radius-sm)}
.dsh-hmp-footBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-footBtn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.dsh-hmp-editProvider{display:flex;align-items:center;gap:4px}
.dsh-hmp-pcheck{flex:none;width:19px;height:19px;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;background:0 0;color:var(--dsw-alias-label-primary);display:grid;place-items:center;cursor:pointer;padding:0;margin-left:4px}
.dsh-hmp-pcheck[aria-checked="true"]{background:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary);color:#fff}
.dsh-hmp-pcheck[aria-checked="mixed"]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.dsh-hmp-minus{font-size:12px;line-height:1}
.dsh-hmp-editRow{display:flex;align-items:center;gap:6px;padding:3px 7px 3px 12px;border-radius:var(--dsw-radius-sm)}
.dsh-hmp-editRow:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-hmp-editName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.dsh-hmp-switch{flex:none;width:30px;height:18px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);cursor:pointer;padding:0;position:relative;transition:background .12s}
.dsh-hmp-switchOn{background:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary)}
.dsh-hmp-switch:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.dsh-hmp-knob{position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;transition:transform .12s}
.dsh-hmp-switchOn .dsh-hmp-knob{transform:translateX(12px)}
.dsh-hmp-editFoot{display:flex;justify-content:flex-end;padding:4px 6px 2px;border-top:1px solid var(--dsw-alias-border-l1);margin-top:3px}
.dsh-hmp-editPane{position:absolute;inset:0;z-index:2;box-sizing:border-box;display:flex;flex-direction:column;padding:4px;background:var(--dsw-alias-bg-layer-2);border-radius:var(--dsw-radius-md)}
.dsh-hmp-editCount{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary);font-weight:400;letter-spacing:0}
`
    if (
      typeof document !== 'undefined' &&
      document.querySelector('style[data-plugin-css=' + JSON.stringify(CSS_TAG) + ']') === null
    ) {
      const tag = document.createElement('style')
      tag.dataset.plugin = '@dsh-local/hermes-model-picker'
      tag.dataset.pluginCss = CSS_TAG
      tag.textContent = css
      document.head.appendChild(tag)
    }

    /** Read one string array preference; a broken value reads as empty. */
    function readList(key) {
      try {
        const value = JSON.parse(window.localStorage.getItem(key) || '[]')
        return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
      } catch {
        return []
      }
    }

    /** Persist one string array preference; storage refusal is not fatal. */
    function writeList(key, list) {
      try {
        window.localStorage.setItem(key, JSON.stringify(list))
      } catch {
        /* private mode / quota: favorites simply do not survive a reload */
      }
    }

    /** Stable identity for one provider's model. */
    function pairKey(provider, model) {
      return provider + '\u0000' + model
    }

    /** Read one nullable string array preference; absent reads as null. */
    function readSet(key) {
      try {
        const raw = window.localStorage.getItem(key)
        if (raw === null) return null
        const value = JSON.parse(raw)
        return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : null
      } catch {
        return null
      }
    }

    /** Persist one nullable string array preference. */
    function writeSet(key, list) {
      try {
        if (list === null) window.localStorage.removeItem(key)
        else window.localStorage.setItem(key, JSON.stringify(list))
      } catch {
        /* storage refusal only costs persistence across reloads */
      }
    }

    /** Read one string→string map preference; anything else reads as empty. */
    function readMap(key) {
      try {
        const value = JSON.parse(window.localStorage.getItem(key) || '{}')
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
        const out = {}
        for (const [name, item] of Object.entries(value)) {
          if (typeof item === 'string') out[name] = item
        }
        return out
      } catch {
        return {}
      }
    }

    /** Persist one string→string map preference; storage refusal is not fatal. */
    function writeMap(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        /* storage refusal only costs persistence across reloads */
      }
    }

    /** Stable catalog key for one model: `provider::model`. */
    function familyKey(provider, model) {
      return provider + '::' + model
    }

    /** Bookkeeping key recording "this provider was hidden outright". */
    function sentinelFor(provider) {
      return provider + '::'
    }

    /** Whether a stored key is a provider-hide sentinel. */
    function isSentinel(key) {
      return key.endsWith('::')
    }

    /** Every model key across the catalog. */
    function allModelKeys(groups) {
      const keys = new Set()
      for (const group of groups) for (const model of group.models) keys.add(familyKey(group.id, model.id))
      return keys
    }

    /**
     * Working visibility set, sentinels included — the shape toggles mutate and
     * persist. Never curated means every model; a provider with no stored key
     * keeps all its models; a provider whose hide-all sentinel is present stays
     * hidden; models absent from the `known` snapshot arrived after the last
     * save and are admitted rather than silently switched off.
     */
    function resolveVisible(stored, groups, known) {
      if (stored === null) return allModelKeys(groups)
      const next = new Set(stored)
      for (const group of groups) {
        if (next.has(sentinelFor(group.id))) continue
        const prefix = group.id + '::'
        let curated = false
        for (const key of next) if (key.startsWith(prefix) && !isSentinel(key)) curated = true
        for (const model of group.models) {
          const key = familyKey(group.id, model.id)
          if (!curated) next.add(key)
          else if (known !== null && !known.has(key)) next.add(key)
        }
      }
      return next
    }

    /** Display visibility set: the working set with bookkeeping sentinels removed. */
    function effectiveVisible(stored, groups, known) {
      const next = resolveVisible(stored, groups, known)
      for (const key of [...next]) if (isSentinel(key)) next.delete(key)
      return next
    }

    /** Next stored set when one model's switch is flipped. */
    function toggleVisible(stored, groups, known, provider, model) {
      const next = resolveVisible(stored, groups, known)
      const key = familyKey(provider, model)
      if (next.has(key)) {
        next.delete(key)
        let remaining = false
        for (const candidate of next) if (candidate.startsWith(provider + '::') && !isSentinel(candidate)) remaining = true
        if (!remaining) next.add(sentinelFor(provider))
      } else {
        next.delete(sentinelFor(provider))
        next.add(key)
      }
      return [...next]
    }

    /** Next stored set when a provider's master switch is flipped. */
    function setProviderVisible(stored, groups, known, provider, on) {
      const next = resolveVisible(stored, groups, known)
      for (const key of [...next]) if (key.startsWith(provider + '::')) next.delete(key)
      const group = groups.find((candidate) => candidate.id === provider)
      if (on === true && group !== undefined) for (const model of group.models) next.add(familyKey(provider, model.id))
      else next.add(sentinelFor(provider))
      return [...next]
    }

    /**
     * Ordered-subsequence match with the bonuses Hermes uses: exact, then
     * prefix, then word-start, then bare subsequence.
     * @param text - haystack.
     * @param query - lowercased needle.
     * @returns matched indices and a sort score, or null for no match.
     */
    function matchModel(text, query) {
      if (query === '') return { hits: [], score: 0 }
      const lower = text.toLowerCase()
      if (lower === query) return { hits: indexRange(0, query.length), score: 0 }
      if (lower.startsWith(query)) return { hits: indexRange(0, query.length), score: 1 }
      const hits = []
      let at = 0
      for (let index = 0; index < lower.length && at < query.length; index += 1) {
        if (lower[index] === query[at]) {
          hits.push(index)
          at += 1
        }
      }
      if (at < query.length) return null
      const before = hits[0] === 0 ? '' : lower[hits[0] - 1]
      const boundary = before === '' || /[\s\-_/.:]/.test(before)
      return { hits, score: boundary ? 2 : 3 }
    }

    /** Consecutive indices for a matched prefix. */
    function indexRange(start, length) {
      const out = []
      for (let index = 0; index < length; index += 1) out.push(start + index)
      return out
    }

    /**
     * Match one catalog row the way the Hermes menu does: the display name
     * first, then the model slug, then the provider name or id. Only a name hit
     * is highlighted; a slug or provider hit still surfaces the row, because
     * "google" and "nous" are how people search a 600-model catalog.
     * @param group - provider group.
     * @param model - catalog model.
     * @param query - lowercased needle; empty matches everything.
     * @returns matched name indices and sort score, or null for no match.
     */
    function matchRow(group, model, query) {
      if (query === '') return { hits: [], score: 0 }
      const name = model.name || model.id
      const byName = matchModel(name, query)
      if (byName !== null) return byName
      if (model.id !== name) {
        const byId = matchModel(model.id, query)
        if (byId !== null) return { hits: [], score: 4 + byId.score }
      }
      for (const text of [group.name, group.id]) {
        if (typeof text !== 'string' || text === '') continue
        const byProvider = matchModel(text, query)
        if (byProvider !== null) return { hits: [], score: 8 + byProvider.score }
      }
      return null
    }

    /**
     * Contiguous match used by the visibility editor, where substring search is
     * the right tool: Hermes filters that dialog by containment, not by an
     * ordered subsequence, so "glm" must not match a model whose letters happen
     * to sit in "Command Code".
     */
    function substringMatch(text, query) {
      if (query === '') return { hits: [], score: 0 }
      const at = text.toLowerCase().indexOf(query)
      if (at >= 0) return { hits: indexRange(at, query.length), score: 0 }
      return null
    }

    /** Name with matched characters marked. */
    function Highlighted({ hits, text }) {
      if (hits.length === 0) return h('span', { className: 'dsh-hmp-nameText' }, text)
      const set = new Set(hits)
      const parts = []
      let run = ''
      let runHit = null
      for (let index = 0; index < text.length; index += 1) {
        const hit = set.has(index)
        if (runHit !== null && hit !== runHit) {
          parts.push(
            runHit
              ? h('span', { className: 'dsh-hmp-hit', key: `h${parts.length}` }, run)
              : h('span', { key: `t${parts.length}` }, run),
          )
          run = ''
        }
        runHit = hit
        run += text[index]
      }
      if (run !== '') {
        parts.push(
          runHit
            ? h('span', { className: 'dsh-hmp-hit', key: `h${parts.length}` }, run)
            : h('span', { key: `t${parts.length}` }, run),
        )
      }
      return h('span', { className: 'dsh-hmp-nameText' }, parts)
    }

    const StarIcon = ({ filled }) =>
      h(
        'svg',
        { width: 13, height: 13, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('path', {
          d: 'M8 1.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6z',
          fill: filled ? 'currentColor' : 'none',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          strokeLinejoin: 'round',
        }),
      )

    const CheckIcon = () =>
      h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('path', {
          d: 'M3.2 8.4l3 3 6.6-6.8',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )

    const RefreshIcon = () =>
      h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('path', {
          d: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.6V6H9.6',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )

    const GearIcon = () =>
      h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('circle', { cx: 8, cy: 8, r: 2.3, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', {
          d: 'M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinecap: 'round',
        }),
      )

    const ChevronIcon = ({ open }) =>
      h(
        'svg',
        { className: open ? 'dsh-hmp-chev dsh-hmp-chevOpen' : 'dsh-hmp-chev', width: 12, height: 12, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('path', {
          d: 'M4 6l4 4 4-4',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )

    const CloseIcon = () =>
      h(
        'svg',
        { width: 12, height: 12, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('path', {
          d: 'M4 4l8 8M12 4l-8 8',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
        }),
      )

    /**
     * Reasoning caption for a model, in the menu's vocabulary.
     * @param reasoning - the model's reasoning metadata, when it has any.
     * @param effort - selected level id.
     * @param t - locale binder.
     * @returns display text, or undefined for a non-reasoning model.
     */
    function effortCaption(reasoning, effort, t) {
      if (reasoning === undefined) return undefined
      if (effort === undefined) return t('effort.default')
      const found = (reasoning.efforts || []).find((level) => level.id === effort)
      return found === undefined ? effort : found.name
    }

    /** Composer model seat: trigger plus the Hermes-style catalog panel. */
    function ModelPicker(props) {
      const { locked, available, directory, load, refresh, select, resolveText, t } = props
      const subscribe = useCallback((notify) => directory.subscribe(notify), [directory])
      const state = useSyncExternalStore(subscribe, () => directory.getSnapshot())
      const [open, setOpen] = useState(false)
      const [query, setQuery] = useState('')
      const [activeKey, setActiveKey] = useState(null)
      const [effortFor, setEffortFor] = useState(null)
      const [favorites, setFavorites] = useState(() => readList(FAV_KEY))
      const [collapsed, setCollapsed] = useState(() => readList(COLLAPSE_KEY))
      const [opened, setOpened] = useState(() => readList(OPENED_KEY))
      const [visible, setVisible] = useState(() => readSet(VISIBLE_KEY))
      const [known, setKnown] = useState(() => readSet(KNOWN_KEY))
      const [effortsTaken, setEffortsTaken] = useState(() => readMap(EFFORTS_KEY))
      const [mode, setMode] = useState('pick')
      const [selectError, setSelectError] = useState(null)
      const [placement, setPlacement] = useState(null)
      const rootRef = useRef(null)
      const panelRef = useRef(null)
      const inputRef = useRef(null)
      const editInputRef = useRef(null)
      const listRef = useRef(null)

      const providerName = useCallback(
        (group) => (group.id === 'deepseek-account' ? t('provider.account') : group.name),
        [t],
      )

      // The seat tag has to survive a narrow composer, so it is the provider
      // id — "commandcode" says which of the four routes the request leaves
      // by, "Command Code (Claude)" takes a third of the row to say the same.
      const seatProviderLabel = useCallback(
        (group) => (group.id === 'deepseek-account' ? 'deepseek' : group.id),
        [],
      )

      const groups = useMemo(() => {
        const ordered = (state.groups || []).slice()
        ordered.sort((left, right) => {
          const rank = (id) => (id === 'deepseek-account' ? 0 : id === 'deepseek-official' ? 1 : 2)
          return rank(left.id) - rank(right.id)
        })
        return ordered
      }, [state.groups])

      const storedVisible = useMemo(() => (visible === null ? null : new Set(visible)), [visible])
      const storedKnown = useMemo(() => (known === null ? null : new Set(known)), [known])
      const visibleKeys = useMemo(
        () => effectiveVisible(storedVisible, groups, storedKnown),
        [storedVisible, groups, storedKnown],
      )
      const applyVisible = useCallback(
        (next) => {
          setVisible(next)
          writeSet(VISIBLE_KEY, next)
          if (next === null) return
          const merged = new Set(known ?? [])
          for (const key of allModelKeys(groups)) merged.add(key)
          const snapshot = [...merged]
          setKnown(snapshot)
          writeSet(KNOWN_KEY, snapshot)
        },
        [groups, known],
      )

      const currentGroup = groups.find((group) => group.id === state.current?.provider)
      const currentModel = currentGroup?.models.find((model) => model.id === state.current?.model)
      const currentLabel = currentModel?.name ?? state.current?.model ?? t('trigger.none')
      const currentEffort = effortCaption(currentModel?.reasoning, state.current?.reasoningEffort ?? currentModel?.reasoning?.defaultEffort, t)

      const loadRef = useRef(load)
      const triggerRef = useRef(null)
      const [levelMenu, setLevelMenu] = useState(null)
      const levelPickerAnchor = useRef(null)
      loadRef.current = load
      useEffect(() => {
        if (open) loadRef.current()
      }, [open])

      useEffect(() => {
        if (!open) return undefined
        const onDown = (event) => {
          if (rootRef.current?.contains(event.target) === true) return
          if (panelRef.current?.contains(event.target) === true) return
          setOpen(false)
        }
        const onResize = () => setOpen(false)
        document.addEventListener('mousedown', onDown)
        window.addEventListener('resize', onResize)
        return () => {
          document.removeEventListener('mousedown', onDown)
          window.removeEventListener('resize', onResize)
        }
      }, [open])

      useEffect(() => {
        if (levelMenu === null) return undefined
        const onDown = (event) => {
          if (levelPickerAnchor.current?.contains(event.target) === true) return
          if (event.target?.closest?.('.dsh-hmp-levelMenu') !== null && event.target?.closest?.('.dsh-hmp-levelMenu') !== undefined) return
          setLevelMenu(null)
        }
        const onResize = () => setLevelMenu(null)
        const onKey = (event) => {
          if (event.key === 'Escape') setLevelMenu(null)
        }
        document.addEventListener('mousedown', onDown)
        window.addEventListener('resize', onResize)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          window.removeEventListener('resize', onResize)
          document.removeEventListener('keydown', onKey)
        }
      }, [levelMenu])

      const measure = useCallback(() => {
        const trigger = triggerRef.current ?? rootRef.current?.querySelector('button')
        if (trigger === null || trigger === undefined) return
        const rect = trigger.getBoundingClientRect()
        const width = Math.min(400, Math.max(280, rect.width + 160), window.innerWidth - 24)
        const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8)
        const above = rect.top > 220
        setPlacement({ above, left, width, anchor: rect.top, bottom: rect.bottom })
      }, [])

      useLayoutEffect(() => {
        if (!open) {
          setPlacement(null)
          return
        }
        measure()
        const frame = requestAnimationFrame(() => inputRef.current?.focus())
        return () => cancelAnimationFrame(frame)
      }, [open, measure])

      const normalized = query.trim().toLowerCase()

      const ordered = useMemo(() => {
        const favoritesSet = new Set(favorites)
        const rows = []
        for (const group of groups) {
          for (const model of group.models) {
            const match = matchRow(group, model, normalized)
            if (match !== null) rows.push({ group, model, match })
          }
        }
        // A query reshapes the menu first and the groups second. Hermes answers
        // "claude" with one flat list-ranked section rather than five provider
        // sections whose order is arbitrary; grouping here would also hide a
        // row whenever its provider happens to be collapsed.
        if (normalized !== '') {
          rows.sort((left, right) => left.match.score - right.match.score)
          return [{ group: null, models: rows }]
        }
        for (const row of rows) {
          if (!visibleKeys.has(familyKey(row.group.id, row.model.id))) row.match = null
        }
        return groups.map((group) => ({
          group,
          models: rows
            .filter((row) => row.group === group && row.match !== null)
            .filter((row) => !favoritesSet.has(pairKey(group.id, row.model.id))),
        }))
      }, [groups, normalized, favorites, visibleKeys])

      const favoriteRows = useMemo(() => {
        if (normalized !== '') return []
        const rows = []
        for (const key of favorites) {
          for (const group of groups) {
            const model = group.models.find((candidate) => pairKey(group.id, candidate.id) === key)
            if (model !== undefined) {
              rows.push({ group, model, match: { hits: [], score: 0 } })
              break
            }
          }
        }
        return rows
      }, [favorites, groups, normalized])

      const visibleGroups = ordered.filter((entry) => entry.models.length > 0)

      const isGroupCollapsed = useCallback(
        (group) => {
          if (group === null || normalized !== '') return false
          if (collapsed.includes(group.id)) return true
          // The group holding the model in use is never auto-collapsed: with
          // 400-model providers the menu would otherwise open with the current
          // selection invisible behind a folded header.
          if (state.current?.provider === group.id) return false
          return group.models.length > AUTO_COLLAPSE_AT && !opened.includes(group.id)
        },
        [normalized, collapsed, opened, state.current],
      )

      const rows = useMemo(() => {
        const all = [...favoriteRows]
        for (const entry of visibleGroups) {
          if (isGroupCollapsed(entry.group)) continue
          all.push(...entry.models)
        }
        return all
      }, [favoriteRows, visibleGroups, isGroupCollapsed])

      useEffect(() => {
        if (!open) return
        if (activeKey !== null && rows.some((row) => pairKey(row.group.id, row.model.id) === activeKey)) return
        const currentIndex = rows.findIndex(
          (row) => row.group.id === state.current?.provider && row.model.id === state.current?.model,
        )
        const first = rows[currentIndex >= 0 ? currentIndex : 0]
        setActiveKey(first === undefined ? null : pairKey(first.group.id, first.model.id))
      }, [open, rows, activeKey, state.current])

      useEffect(() => {
        if (!open || activeKey === null) return
        const node = listRef.current?.querySelector('[data-active="true"]')
        if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
        // Re-follow the highlight whenever the visible set changes too (query,
        // collapse, favorites): otherwise a filtered list keeps its old offset.
      }, [open, activeKey, normalized, rows.length, collapsed])

      const toggleFavorite = useCallback((provider, model) => {
        const key = pairKey(provider, model)
        setFavorites((previous) => {
          const next = previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key]
          writeList(FAV_KEY, next)
          return next
        })
      }, [])

      const toggleCollapsed = useCallback(
        (group) => {
          if (isGroupCollapsed(group)) {
            if (group.models.length > AUTO_COLLAPSE_AT && !opened.includes(group.id)) {
              const next = [...opened, group.id]
              setOpened(next)
              writeList(OPENED_KEY, next)
            } else {
              const next = collapsed.filter((item) => item !== group.id)
              setCollapsed(next)
              writeList(COLLAPSE_KEY, next)
            }
            return
          }
          const next = [...collapsed, group.id]
          setCollapsed(next)
          writeList(COLLAPSE_KEY, next)
          if (opened.includes(group.id)) {
            const without = opened.filter((item) => item !== group.id)
            setOpened(without)
            writeList(OPENED_KEY, without)
          }
        },
        [collapsed, opened, isGroupCollapsed],
      )

      const choose = useCallback(
        async (group, model, effort, options) => {
          setSelectError(null)
          const key = pairKey(group.id, model.id)
          let resolved
          if (effort === null) resolved = model.reasoning?.defaultEffort
          else if (effort !== undefined) resolved = effort
          else resolved = model.reasoning === undefined
            ? undefined
            : effortsTaken[key] ?? model.reasoning.defaultEffort
          const selection = { provider: group.id, model: model.id }
          if (resolved !== undefined) selection.reasoningEffort = resolved
          const result = await select(selection)
          if (result !== undefined && result.ok === false) {
            setSelectError(result.error?.message ?? t('error.select'))
            return
          }
          if (effort !== undefined) {
            const next = { ...effortsTaken }
            if (effort === null) delete next[key]
            else next[key] = effort
            setEffortsTaken(next)
            writeMap(EFFORTS_KEY, next)
          }
          setEffortFor(null)
          if (options?.keepOpen !== true) {
            setOpen(false)
            setQuery('')
          }
        },
        [effortsTaken, select, t],
      )

      const move = useCallback(
        (delta) => {
          if (rows.length === 0) return
          const index = rows.findIndex((row) => pairKey(row.group.id, row.model.id) === activeKey)
          const next = index < 0 ? (delta > 0 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
          const row = rows[next]
          setActiveKey(pairKey(row.group.id, row.model.id))
          if (effortFor !== null && effortFor !== pairKey(row.group.id, row.model.id)) setEffortFor(null)
        },
        [rows, activeKey, effortFor],
      )

      const onSearchKeyDown = useCallback(
        (event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            move(event.key === 'ArrowDown' ? 1 : -1)
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            if (mode === 'edit') {
              setMode('pick')
              setQuery('')
            } else if (effortFor !== null) setEffortFor(null)
            else setOpen(false)
            return
          }
          if (event.key === 'Enter' && !event.nativeEvent?.isComposing) {
            event.preventDefault()
            const row = rows.find((candidate) => pairKey(candidate.group.id, candidate.model.id) === activeKey)
            if (row === undefined) return
            if (event.shiftKey) {
              toggleFavorite(row.group.id, row.model.id)
              return
            }
            if (event.altKey && row.model.reasoning !== undefined) {
              event.stopPropagation()
              setEffortFor((previous) => (previous === null ? pairKey(row.group.id, row.model.id) : null))
              return
            }
            void choose(row.group, row.model)
            return
          }
          if (event.key === 'ArrowRight' && activeKey !== null) {
            const row = rows.find((candidate) => pairKey(candidate.group.id, candidate.model.id) === activeKey)
            if (row === undefined || row.model.reasoning === undefined) return
            event.preventDefault()
            setEffortFor(pairKey(row.group.id, row.model.id))
          }
        },
        [activeKey, choose, effortFor, mode, move, rows, toggleFavorite],
      )

      const isCurrent = (group, model) =>
        state.current !== null &&
        state.current !== undefined &&
        state.current.provider === group.id &&
        state.current.model === model.id

      /**
       * Level a row should advertise. The session's own value wins for the
       * model in use; every other row shows the level last chosen for it, so a
       * deliberate choice is still there after switching away and back.
       */
      const effortOf = (group, model) => {
        if (model.reasoning === undefined) return undefined
        if (isCurrent(group, model)) return state.current?.reasoningEffort ?? model.reasoning.defaultEffort
        return effortsTaken[pairKey(group.id, model.id)] ?? model.reasoning.defaultEffort
      }

      /** Multi-line hover text: provider, slug, description, level names. */
      const hoverTitle = (group, model) => {
        const name = providerName(group) || group.id
        const lines = [name === group.id ? group.id : `${name} (${group.id})`, model.id]
        if (typeof model.description === 'string' && model.description !== '') lines.push(model.description)
        const levels = (model.reasoning?.efforts || []).map((level) => level.name ?? level.id)
        if (levels.length > 0) lines.push(`${t('effort.group')}: ${levels.join(' · ')}`)
        return lines.join('\n')
      }

      /**
       * Composer-level reasoning control. The model menu already offers the
       * levels, but changing how hard the model thinks is a one-click decision
       * that should not require opening a searchable 621-model list first, so
       * the same choices live beside the model button in the composer row.
       */
      const levelEfforts = currentModel === undefined ? [] : currentModel.reasoning?.efforts || []
      // currentEffort above is the display NAME; the radio state needs the id.
      const currentLevelId = currentModel?.reasoning === undefined
        ? undefined
        : state.current?.reasoningEffort ?? currentModel.reasoning.defaultEffort
      const levelShown = currentEffort === undefined ? t('effort.default') : currentEffort
      const levelControl =
        currentModel === undefined || currentModel.reasoning === undefined
          ? null
          : h(
              'button',
              {
                type: 'button',
                className: 'dsh-hmp-level',
                ref: levelPickerAnchor,
                disabled: locked === true || available === false,
                'aria-haspopup': 'menu',
                'aria-expanded': levelMenu !== null,
                'aria-label': t('effort.choose', { model: currentModel.name || currentModel.id }),
                title: hoverTitle(currentGroup ?? { id: currentModel.id, name: currentModel.id }, currentModel),
                onClick: (event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (levelMenu !== null) {
                    setLevelMenu(null)
                    return
                  }
                  setOpen(false)
                  const rect = event.currentTarget.getBoundingClientRect()
                  setLevelMenu({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 160)), bottom: Math.max(8, window.innerHeight - rect.top + 6) })
                },
              },
              levelShown,
              ChevronIcon({ open: levelMenu !== null }),
            )
      const levelPortal =
        levelMenu === null || currentModel === undefined
          ? null
          : ReactDOM.createPortal(
              h(
                'div',
                {
                  className: 'dsh-hmp-levelMenu',
                  role: 'menu',
                  'aria-label': t('effort.group'),
                  style: { left: levelMenu.left, bottom: levelMenu.bottom },
                },
                [undefined, ...levelEfforts.map((level) => level.id)].map((level) => {
                  const label =
                    level === undefined
                      ? t('effort.default')
                      : levelEfforts.find((entry) => entry.id === level)?.name ?? level
                  const checked = (currentLevelId ?? undefined) === level
                  return h(
                    'button',
                    {
                      type: 'button',
                      key: level === undefined ? 'default' : level,
                      role: 'menuitemradio',
                      'aria-checked': checked,
                      className: 'dsh-hmp-levelOpt',
                      onClick: () => {
                        setLevelMenu(null)
                        if (currentGroup !== undefined) void choose(currentGroup, currentModel, level === undefined ? null : level)
                      },
                    },
                    h('span', null, label),
                    checked ? h('span', { className: 'dsh-hmp-check' }, CheckIcon()) : null,
                  )
                }),
              ),
              document.body,
            )

      const pendingKey =
        state.pending === null || state.pending === undefined ? null : pairKey(state.pending.provider, state.pending.model)

      const trigger = h(
        'button',
        {
          type: 'button',
          className: 'dsh-hmp-trigger',
          ref: triggerRef,
          disabled: locked === true || available === false,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          title:
            currentModel === undefined
              ? t('trigger.title')
              : [providerName(currentGroup) || currentGroup.id, currentModel.id, currentEffort]
                  .filter((part) => typeof part === 'string' && part !== '')
                  .join(' · '),
          onClick: () => {
            setLevelMenu(null)
            setOpen((previous) => !previous)
          },
        },
        h('span', { className: 'dsh-hmp-label' }, currentLabel),
        currentEffort === undefined ? null : h('span', { className: 'dsh-hmp-caption' }, currentEffort),
        ChevronIcon({ open }),
      )

      // Beside the button, not only in its tooltip: the tooltip needs a hover
      // and a second of patience, while "which provider am I talking to" is
      // the question a 600-model catalog makes people ask constantly.
      const seatProvider =
        currentGroup === undefined
          ? null
          : h(
              'span',
              { className: 'dsh-hmp-seatProv', title: providerName(currentGroup) || currentGroup.id },
              seatProviderLabel(currentGroup),
            )

      const seat = h(
        'div',
        { className: 'dsh-hmp-root', ref: rootRef },
        h('div', { className: 'dsh-hmp-seat' }, seatProvider, trigger, levelControl),
        levelPortal,
      )

      if (!open) return seat

      const panelStyle = placement === null
        ? { visibility: 'hidden', left: 0, bottom: 0, width: 360 }
        : placement.above
          ? {
              left: placement.left,
              width: placement.width,
              bottom: Math.max(8, window.innerHeight - placement.anchor + 8),
              maxHeight: Math.min(460, placement.anchor - 24),
            }
          : {
              left: placement.left,
              width: placement.width,
              top: placement.bottom + 8,
              maxHeight: Math.min(460, window.innerHeight - placement.bottom - 24),
            }

      const failures = state.failures || []

      return h(
        'div',
        { className: 'dsh-hmp-root', ref: rootRef },
        h('div', { className: 'dsh-hmp-seat' }, trigger, levelControl),
        levelPortal,
        ReactDOM.createPortal(
          h(
          'div',
          {
            className: 'dsh-hmp-panel',
            ref: panelRef,
            role: 'dialog',
            'aria-label': t('panel.label'),
            style: panelStyle,
          },
          h(
            'div',
            { className: 'dsh-hmp-searchRow' },
            h('input', {
              ref: inputRef,
              className: 'dsh-hmp-search',
              type: 'text',
              value: query,
              placeholder: t('search'),
              'aria-label': t('search'),
              autoComplete: 'off',
              spellCheck: false,
              onChange: (event) => setQuery(event.target.value),
              onKeyDown: onSearchKeyDown,
            }),
            query === ''
              ? null
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-hmp-clear',
                    'aria-label': t('search.clear'),
                    onMouseDown: (event) => event.preventDefault(),
                    onClick: () => {
                      setQuery('')
                      inputRef.current?.focus()
                    },
                  },
                  CloseIcon(),
                ),
          ),
          selectError === null
            ? null
            : h('div', { className: 'dsh-hmp-note dsh-hmp-error' }, selectError),
          state.error === null || state.error === undefined
            ? null
            : h(
                'div',
                { className: 'dsh-hmp-note dsh-hmp-error' },
                state.error,
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-hmp-retry',
                    onClick: () => {
                      setSelectError(null)
                      load()
                    },
                  },
                  t('retry'),
                ),
              ),
          h(
            'div',
            { className: 'dsh-hmp-list', ref: listRef, role: 'listbox', 'aria-label': t('panel.label') },
            rows.length === 0
              ? h(
                  'div',
                  { className: 'dsh-hmp-empty' },
                  state.status === 'loading' ? t('status.loading') : t('status.empty'),
                )
              : null,
            favoriteRows.length > 0
              ? h(
                  'div',
                  { key: 'favorites' },
                  h('div', { className: 'dsh-hmp-section' }, t('section.favorites')),
                  favoriteRows.map((row) => renderRow(row, true)),
                )
              : null,
            visibleGroups.map((entry) =>
              h(
                'div',
                { key: entry.group === null ? 'results' : `group:${entry.group.id}` },
                entry.group === null
                  ? h(
                      'div',
                      { className: 'dsh-hmp-groupHead dsh-hmp-groupHeadStatic' },
                      h('span', null, t('section.results')),
                      h('span', { className: 'dsh-hmp-badge' }, String(entry.models.length)),
                    )
                  : h(
                      'button',
                      {
                        type: 'button',
                        className:
                          'dsh-hmp-groupHead' +
                          (state.current !== undefined && entry.group.id === state.current.provider
                            ? ' dsh-hmp-groupHeadActive'
                            : ''),
                        'aria-expanded': !isGroupCollapsed(entry.group),
                        onClick: () => toggleCollapsed(entry.group),
                      },
                      ChevronIcon({ open: !isGroupCollapsed(entry.group) }),
                      h('span', null, providerName(entry.group)),
                      h('span', { className: 'dsh-hmp-badge' }, String(entry.models.length)),
                    ),
                isGroupCollapsed(entry.group) ? null : entry.models.map((row) => renderRow(row, false)),
              ),
            ),
            failures.length > 0
              ? h(
                  'div',
                  { className: 'dsh-hmp-note' },
                  t('failures', { providers: failures.map((failure) => failure.name || failure.id).join(', ') }),
                )
              : null,
          ),
          h(
            'div',
            { className: 'dsh-hmp-foot' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-hmp-footRow',
                disabled: state.status === 'loading',
                onMouseDown: (event) => event.preventDefault(),
                onClick: () => refresh(),
              },
              h('span', { className: 'dsh-hmp-footIcon' }, RefreshIcon()),
              state.status === 'loading' ? t('foot.refreshing') : t('foot.refresh'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-hmp-footRow',
                onMouseDown: (event) => event.preventDefault(),
                onClick: () => {
                  setMode('edit')
                  setQuery('')
                  setEffortFor(null)
                  window.setTimeout(() => editInputRef.current?.focus(), 0)
                },
              },
              h('span', { className: 'dsh-hmp-footIcon' }, GearIcon()),
              t('edit.open'),
            ),
          ),
          mode === 'edit'
            ? h(
                'div',
                { className: 'dsh-hmp-editPane' },
                h(
                  'div',
                  { className: 'dsh-hmp-editHead' },
                  h('span', null, t('edit.title')),
                  h(
                    'span',
                    { className: 'dsh-hmp-editCount' },
                    t('edit.count', {
                      shown: String(visibleKeys.size),
                      total: String(allModelKeys(groups).size),
                    }),
                  ),
                ),
                h(
                  'div',
                  { className: 'dsh-hmp-searchRow' },
                  h('input', {
                    ref: editInputRef,
                    className: 'dsh-hmp-search',
                    type: 'text',
                    value: query,
                    placeholder: t('edit.search'),
                    'aria-label': t('edit.search'),
                    autoComplete: 'off',
                    spellCheck: false,
                    onChange: (event) => setQuery(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault()
                        setMode('pick')
                        setQuery('')
                      }
                    },
                  }),
                ),
                h('div', { className: 'dsh-hmp-list' }, editGroups()),
                h(
                  'div',
                  { className: 'dsh-hmp-editFoot' },
                  visible !== null
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-hmp-footBtn',
                          onClick: () => applyVisible(null),
                        },
                        t('edit.reset'),
                      )
                    : null,
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-hmp-footBtn',
                      onClick: () => {
                        setMode('pick')
                        setQuery('')
                        setEffortFor(null)
                      },
                    },
                    t('edit.done'),
                  ),
                ),
              )
            : null,
          ),
          document.body,
        ),
      )

      /**
       * The "Edit models" pane: every model the catalog knows, with a provider
       * master switch and one toggle per model. Turning a provider off records a
       * hide-all sentinel, so its curated defaults never creep back.
       */
      function editGroups() {
        const entries = groups
          .map((group) => ({
            group,
            models: group.models
              .map((model) => {
                const label = model.name || model.id
                let match = substringMatch(label, normalized)
                if (match === null && normalized !== '') {
                  const provider = group.name || group.id
                  if (provider.toLowerCase().includes(normalized)) match = { hits: [], score: 1 }
                }
                return match === null ? null : { group, model, match }
              })
              .filter((entry) => entry !== null)
              .sort((left, right) => left.match.score - right.match.score),
          }))
          .filter((entry) => entry.models.length > 0)
        if (entries.length === 0) return h('div', { className: 'dsh-hmp-empty' }, t('status.empty'))
        return entries.map((entry) => {
          const onCount = entry.group.models.filter((model) => visibleKeys.has(familyKey(entry.group.id, model.id))).length
          const total = entry.group.models.length
          const state = onCount === 0 ? 'false' : onCount === total ? 'true' : 'mixed'
          const collapsedGroup = normalized === '' && collapsed.includes(entry.group.id)
          return h(
            'div',
            { key: `edit:${entry.group.id}` },
            h(
              'div',
              { className: 'dsh-hmp-editProvider' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-hmp-groupHead',
                  style: { marginTop: 0, flex: 1 },
                  'aria-expanded': !collapsedGroup,
                  onClick: () => toggleCollapsed(entry.group.id),
                },
                ChevronIcon({ open: !collapsedGroup }),
                h('span', null, providerName(entry.group)),
                h('span', { className: 'dsh-hmp-count' }, `${onCount}/${total}`),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-hmp-pcheck',
                  role: 'checkbox',
                  'aria-checked': state,
                  'aria-label': t('edit.providerAll', { provider: providerName(entry.group) }),
                  onClick: () =>
                    applyVisible(setProviderVisible(storedVisible, groups, storedKnown, entry.group.id, state !== 'true')),
                },
                state === 'true' ? CheckIcon() : state === 'mixed' ? h('span', { className: 'dsh-hmp-minus' }, '–') : null,
              ),
            ),
            collapsedGroup
              ? null
              : entry.models.map(({ group, model, match }) => {
                  const key = familyKey(group.id, model.id)
                  const on = visibleKeys.has(key)
                  const label = model.name || model.id
                  return h(
                    'div',
                    { className: 'dsh-hmp-editRow', key: `editrow:${key}` },
                    h('span', { className: 'dsh-hmp-editName' }, Highlighted({ hits: match.hits, text: label })),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dsh-hmp-switch' + (on ? ' dsh-hmp-switchOn' : ''),
                        role: 'switch',
                        'aria-checked': on,
                        'aria-label': t('edit.modelToggle', { model: label }),
                        onClick: () => applyVisible(toggleVisible(storedVisible, groups, storedKnown, group.id, model.id)),
                      },
                      h('span', { className: 'dsh-hmp-knob' }),
                    ),
                  )
                }),
          )
        })
      }

      /** One catalog row plus its optional reasoning-level strip. */
      function renderRow(row, favoriteSection) {
        const { group, model, match } = row
        const key = pairKey(group.id, model.id)
        const current = isCurrent(group, model)
        const starred = favorites.includes(key)
        const effortOpen = effortFor === key
        const effective = effortOf(group, model)
        const caption = model.reasoning === undefined ? undefined : effortCaption(model.reasoning, effective, t)
        const badgeText = model.badge === undefined ? undefined : resolveText(model.badge.text)
        const hover = hoverTitle(group, model)

        return h(
          'div',
          { key: `${favoriteSection ? 'fav' : 'row'}:${key}` },
          h(
            'div',
            {
              className: 'dsh-hmp-row' + (activeKey === key ? ' dsh-hmp-rowActive' : ''),
              'data-active': activeKey === key ? 'true' : undefined,
              title: hover,
              role: 'option',
              'aria-selected': current,
              onMouseEnter: () => setActiveKey(key),
              onClick: () => void choose(group, model),
            },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-hmp-star' + (starred ? ' dsh-hmp-starOn' : ''),
                'aria-label': starred ? t('star.remove') : t('star.add'),
                'aria-pressed': starred,
                onClick: (event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  toggleFavorite(group.id, model.id)
                },
              },
              StarIcon({ filled: starred }),
            ),
            h(
              'span',
              { className: 'dsh-hmp-copy' },
              h(
                'span',
                { className: 'dsh-hmp-name' },
                Highlighted({ hits: match.hits, text: model.name || model.id }),
                badgeText === undefined ? null : h('span', { className: 'dsh-hmp-badge' }, badgeText),
              ),
              normalized === '' || (model.name || model.id).toLowerCase().includes((providerName(group) || group.id).toLowerCase())
                ? null
                : h('span', { className: 'dsh-hmp-prov' }, providerName(group) || group.id),
            ),
            caption === undefined
              ? null
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-hmp-effChip' + (current ? ' dsh-hmp-effChipOn' : ''),
                    'aria-label': t('effort.choose', { model: model.name || model.id }),
                    'aria-expanded': effortOpen,
                    title: hover,
                    onClick: (event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      setEffortFor(effortOpen ? null : key)
                    },
                  },
                  caption,
                ),
            pendingKey === key
              ? h('span', { className: 'dsh-hmp-check' }, '…')
              : current
                ? h('span', { className: 'dsh-hmp-check' }, CheckIcon())
                : null,
          ),
          effortOpen
            ? h(
                'div',
                { className: 'dsh-hmp-efforts', role: 'group', 'aria-label': t('effort.group') },
                [undefined, ...(model.reasoning?.efforts || []).map((level) => level.id)].map((level) => {
                  const label =
                    level === undefined
                      ? t('effort.default')
                      : (model.reasoning?.efforts || []).find((entry) => entry.id === level)?.name ?? level
                  const on = level === undefined ? effective === undefined : effective === level
                  return h(
                    'button',
                    {
                      type: 'button',
                      key: `effort:${level ?? 'default'}`,
                      className: 'dsh-hmp-effortOpt' + (on ? ' dsh-hmp-effortOptOn' : ''),
                      'aria-pressed': on,
                      onClick: () => void choose(group, model, level === undefined ? null : level, { keepOpen: current }),
                    },
                    label,
                  )
                }),
              )
            : null,
        )
      }
    }

    const en = {
      'trigger.title': 'Choose model',
      'trigger.none': 'No model',
      'panel.label': 'Models',
      'provider.account': 'DeepSeek Account',
      'search': 'Search models…',
      'search.clear': 'Clear search',
      'section.favorites': 'Favorites',
      'section.results': 'Results',
      'status.loading': 'Loading models…',
      'status.empty': 'No models match.',
      'retry': 'Retry',
      'error.select': 'The model could not be selected.',
      'star.add': 'Add to favorites',
      'star.remove': 'Remove from favorites',
      'effort.default': 'default',
      'effort.choose': 'Reasoning level for {model}',
      'effort.group': 'Reasoning levels',
      'failures': 'Could not load: {providers}',
      'hint.move': 'move',
      'hint.select': 'select',
      'hint.star': 'favorite',
      'edit.open': 'Edit models…',
      'foot.refresh': 'Refresh models',
      'foot.refreshing': 'Refreshing…',
      'edit.title': 'Edit models',
      'edit.search': 'Filter models…',
      'edit.count': '{shown} of {total} shown',
      'edit.reset': 'Reset to defaults',
      'edit.done': 'Done',
      'edit.providerAll': 'Show all {provider} models',
      'edit.modelToggle': 'Show {model}',
    }

    const zh = {
      'trigger.title': '选择模型',
      'trigger.none': '未选择模型',
      'panel.label': '模型',
      'provider.account': 'DeepSeek 账号',
      'search': '搜索模型…',
      'search.clear': '清除搜索',
      'section.favorites': '收藏',
      'section.results': '搜索结果',
      'status.loading': '正在加载模型…',
      'status.empty': '没有匹配的模型。',
      'retry': '重试',
      'error.select': '无法切换到该模型。',
      'star.add': '加入收藏',
      'star.remove': '取消收藏',
      'effort.default': '默认',
      'effort.choose': '{model} 的推理等级',
      'effort.group': '推理等级',
      'failures': '加载失败：{providers}',
      'hint.move': '移动',
      'hint.select': '选择',
      'hint.star': '收藏',
      'edit.open': '编辑模型…',
      'foot.refresh': '刷新模型',
      'foot.refreshing': '刷新中…',
      'edit.title': '编辑模型',
      'edit.search': '筛选模型…',
      'edit.count': '显示 {shown} / {total}',
      'edit.reset': '恢复默认',
      'edit.done': '完成',
      'edit.providerAll': '显示全部 {provider} 模型',
      'edit.modelToggle': '显示 {model}',
    }

    /**
     * Client plugin body: dictionaries, then the composer model seat.
     * @param ctx - client root context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'hermes-model-picker: dictionaries')
      ctx.inject(['slots', 'modelDirectories', 'sessions'], (scope) => {
        const models = scope.modelDirectories
        const sessions = scope.sessions
        scope.slots.inject('conversation.input.model', () =>
          scope.slots.register(
            {
              name: 'conversation.input.model',
              locale: NS,
              // A single slot renders the LOWEST priority, and every occupant
              // must claim a distinct one: -1 shadows the shipped picker
              // instead of colliding with its priority-0 registration.
              priority: -1,
              inject: (sessionId) => {
                const directory = models.directoryFor(sessionId)
                const available = sessions.subagentAddress(sessionId) === undefined
                return {
                  available,
                  directory: directory.store,
                  load: () => {
                    if (available) directory.load().catch(() => {})
                  },
                  refresh: () => {
                    if (!available) return
                    // load() only ensures the shared catalog is loaded; the
                    // footer's Refresh has to invalidate it first or it is a no-op.
                    try {
                      models.catalog?.refresh?.()
                    } catch {
                      /* older resolver without a catalog handle: fall through to load */
                    }
                    directory.load().catch(() => {})
                  },
                  resolveText: (text) => ctx.locale.resolveText(text),
                  select: (selection) => (available ? directory.select(selection) : Promise.resolve(undefined)),
                }
              },
            },
            ModelPicker,
          ),
        )
      })
    }

    return { inject: ['slots', 'locale', 'modelDirectories', 'sessions'], apply }
  },
})

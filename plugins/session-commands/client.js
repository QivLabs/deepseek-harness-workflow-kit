window.__ModuleLoader__.load({
  id: '@local/session-commands',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React
    const NS = 'workflow-actions'

    const dictionaries = {
      en: {
        title: 'Workflow actions',
        compactShort: 'Actions',
        close: 'Close',
        checkpoint: 'Checkpoint & undo',
        startCheckpoint: 'Start checkpoint',
        changes: 'Changes',
        discard: 'Discard',
        memory: 'Memory',
        on: 'On',
        readonly: 'Read-only',
        off: 'Off',
        notes: 'Notes',
        continuity: 'Continuity',
        pinPlaceholder: 'Pin a short constraint',
        pin: 'Pin',
        reset: 'Reset',
        status: 'Status',
        roles: 'Team roles',
        restoreFile: 'Restore file',
        cancel: 'Cancel',
        working: 'Running...',
        done: 'Done.',
        noChanges: 'Checkpoint active. No native edits recorded yet.',
        inactive: 'Checkpoint off. Start a checkpoint before editing.',
        stale: 'Selection changed or expired. Reload Changes.',
        size: 'Over 256 KiB', capacity: 'Checkpoint limit', unsafe: 'Unsupported or unreadable file',
        scope: 'Outside scope or conflicting file', conflict: 'Conflicting changes',
        deleteFile: 'Delete new file', deletePrompt: 'Delete {file}?',
        operationDelete: 'delete newly created file', operationCreate: 'recreate deleted file with default permissions',
        operationRestore: 'restore previous content', lineCount: '({now} lines now, {before} before)',
        notesListed: 'Notes were listed in the conversation.',
        previewExpired: 'The undo preview expired. Choose the file again.',
        pinEmpty: 'Write a short constraint first.',
        failed: 'The command failed.',
        noResult: 'The command did not return a result.',
        unexpectedChanges: 'Unexpected response from /changes.',
        unexpectedPreview: 'Unexpected response from /undo.',
        skipped: 'Skipped observations: {count}',
        previewOnly: 'Preview only. The file has not changed yet.',
        previewTime: 'Expires in about {seconds} s.',
        previewFile: 'Restore {file}?',
        memoryHelp: 'On = notes + saving. Read-only = notes only. Off = neither. Other features keep working.',
        memoryOn: 'On - memory (notes and saving)',
        memoryReadonly: 'Read-only - memory (notes only)',
        memoryOff: 'Off - memory (no notes, no saving)',
        memoryNotes: 'Notes - memory',
        continuityOn: 'On - continuity',
        continuityOff: 'Off - continuity',
        continuityReset: 'Reset - continuity',
        continuityStatus: 'Status - continuity',
        pinNote: 'Pin a short constraint for this session',
        pinAction: 'Pin constraint',
        rolesOn: 'On - team roles',
        rolesOff: 'Off - team roles',
        rolesStatus: 'Status - team roles',
        discardConfirm: 'Discard the current checkpoint? Tracked undo candidates will be lost. The conversation log stays.',
        confirmDiscard: 'Discard checkpoint',
        resetConfirm: 'Reset continuity? Earlier plugin context for this session will be cleared.',
        confirmReset: 'Reset continuity',
        offConfirm: 'Turn continuity off? Collection for this session stops and earlier plugin context is cleared.',
        confirmOff: 'Turn off continuity',
      },
      zh: {
        title: '工作流操作',
        compactShort: '操作',
        close: '关闭',
        checkpoint: '检查点与撤销',
        startCheckpoint: '开始检查点',
        changes: '更改',
        discard: '丢弃',
        memory: '记忆',
        on: '开启',
        readonly: '只读',
        off: '关闭',
        notes: '笔记',
        continuity: '连续性',
        pinPlaceholder: '固定一条简短约束',
        pin: '固定',
        reset: '重置',
        status: '状态',
        roles: '团队角色',
        restoreFile: '恢复文件',
        cancel: '取消',
        working: '正在运行...',
        done: '完成。',
        noChanges: '检查点已开启。尚无原生工具的修改。',
        inactive: '检查点已关闭。请先开启检查点再编辑。',
        stale: '选择已更改或过期。请重新加载更改列表。',
        size: '超过 256 KiB', capacity: '已达检查点上限', unsafe: '文件类型不受支持或无法读取',
        scope: '超出范围或文件冲突', conflict: '更改冲突',
        deleteFile: '删除新文件', deletePrompt: '删除 {file}？',
        operationDelete: '删除新建文件', operationCreate: '以默认权限重新创建已删除文件',
        operationRestore: '恢复之前的内容', lineCount: '（当前 {now} 行，之前 {before} 行）',
        notesListed: '笔记已列在对话中。',
        previewExpired: '撤销预览已过期。请重新选择文件。',
        pinEmpty: '请先写一条简短约束。',
        failed: '命令失败。',
        noResult: '命令没有返回结果。',
        unexpectedChanges: '/changes 返回了意外结果。',
        unexpectedPreview: '/undo 返回了意外结果。',
        skipped: '已跳过观察：{count}',
        previewOnly: '仅预览。文件尚未更改。',
        previewTime: '约 {seconds} 秒后过期。',
        previewFile: '恢复 {file}？',
        memoryHelp: '开启 = 笔记 + 保存。只读 = 仅笔记。关闭 = 两者皆停。其他功能不受影响。',
        memoryOn: '开启 - 记忆（笔记和保存）',
        memoryReadonly: '只读 - 记忆（仅笔记）',
        memoryOff: '关闭 - 记忆（无笔记，无保存）',
        memoryNotes: '笔记 - 记忆',
        continuityOn: '开启 - 连续性',
        continuityOff: '关闭 - 连续性',
        continuityReset: '重置 - 连续性',
        continuityStatus: '状态 - 连续性',
        pinNote: '为本次会话固定一条简短约束',
        pinAction: '固定约束',
        rolesOn: '开启 - 团队角色',
        rolesOff: '关闭 - 团队角色',
        rolesStatus: '状态 - 团队角色',
        discardConfirm: '丢弃当前检查点？受跟踪的撤销候选项将丢失。对话日志保留。',
        confirmDiscard: '丢弃检查点',
        resetConfirm: '重置连续性？本次会话先前的插件上下文将被清除。',
        confirmReset: '重置连续性',
        offConfirm: '关闭连续性？本次会话停止收集，先前的插件上下文将被清除。',
        confirmOff: '关闭连续性',
      },
    }

    const css = `
      .wf-actions { display: flex; flex-direction: column; gap: 10px; padding: 2px 4px 4px; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px; }
      .wf-group { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .wf-group + .wf-group { padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .wf-eyebrow { color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; letter-spacing: .02em; line-height: 16px; }
      .wf-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
      .wf-btn { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; min-height: 28px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-weight: 500; line-height: 18px; white-space: nowrap; cursor: pointer; }
      .wf-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
      .wf-btn:focus-visible, .wf-candidate:focus-visible, .wf-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .wf-btn:disabled, .wf-candidate:disabled { opacity: .45; cursor: default; }
      .wf-btn-primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .wf-btn-link { border-color: transparent; color: var(--dsw-alias-label-secondary); }
      .wf-btn[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); font-weight: 600; }
      .wf-btn-danger { border-color: var(--dsw-alias-state-error-primary); }
      .wf-pin { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .wf-input { box-sizing: border-box; flex: 1 1 0; min-width: 0; height: 28px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; }
      .wf-input::placeholder { color: var(--dsw-alias-label-primary); opacity: 1; }
      .wf-hint { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
      .wf-feedback { margin: 0; padding: 7px 9px; max-height: 150px; overflow: auto; border-left: 3px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .wf-feedback[data-kind="error"] { border-left-color: var(--dsw-alias-state-error-primary); }
      .wf-feedback[data-kind="success"] { border-left-color: var(--dsw-alias-state-success-primary); }
      .wf-skipped { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
      .wf-candidates { display: flex; flex-direction: column; gap: 4px; }
      .wf-candidate { box-sizing: border-box; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .wf-candidate:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
      .wf-candidate-name { font-weight: 500; overflow-wrap: anywhere; }
      .wf-candidate-detail { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
      .wf-preview { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
      .wf-preview-title { font-weight: 500; overflow-wrap: anywhere; }
      .wf-preview-note { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
      .wf-confirm { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-left: 3px solid var(--dsw-alias-state-error-primary); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
      .wf-confirm-note { overflow-wrap: anywhere; }
      .wf-compact-trigger { flex: none; padding: 0 8px; border-color: transparent; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .wf-compact-trigger:hover:not(:disabled), .wf-compact-trigger[aria-expanded="true"] { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); color: var(--dsw-alias-label-primary); }
      .wf-compact-popover { position: fixed; z-index: 100; box-sizing: border-box; overflow-y: auto; overscroll-behavior: contain; padding: 10px 10px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); box-shadow: var(--dsw-elevation-panel); }
      .wf-compact-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
      .wf-compact-title { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; line-height: 18px; }
      .wf-compact-close { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px; padding: 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 16px; line-height: 18px; cursor: pointer; }
      .wf-compact-close:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
      .wf-compact-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .wf-compact-popover .wf-actions { padding: 0 2px 2px; }
    `

    const clip = (value, limit = 300) => {
      const flat = String(value ?? '').replace(/\s+/g, ' ').trim()
      return flat.length > limit ? flat.slice(0, limit - 1) + '…' : flat
    }
    const firstLine = text => String(text ?? '').split(/\r?\n/, 1)[0]
    const format = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
    const splitAction = line => {
      const match = /^(\d+)\. ("(?:\\.|[^"\\])*") - (.+)$/.exec(line)
      if (!match) return null
      let label
      try { label = JSON.parse(match[2]) } catch { label = match[2] }
      return { id: Number(match[1]), label, detail: match[3] }
    }
    function parseChanges(text) {
      const rows = []
      let skipped = null
      for (const raw of String(text ?? '').split(/\r?\n/)) {
        const header = /Skipped\/conflicting observations: (\d+)/.exec(raw)
        if (header) { skipped = Number(header[1]); continue }
        const row = splitAction(raw)
        if (row) rows.push(row)
      }
      return { rows, skipped }
    }
    function parsePreview(text) {
      const token = /\/restore ([0-9a-f]{20})\b/.exec(String(text ?? ''))?.[1]
      return token ?? null
    }
    function parseState(text, pattern) {
      return pattern.exec(String(text ?? ''))?.[1]
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, dictionaries), 'workflow-actions: dictionaries')
      const t = ctx.locale.bind(NS)
      const remembered = new Map()
      let panelInstances = 0
      const panelListeners = new Set()
      const notifyPanel = () => {
        for (const listener of [...panelListeners]) listener(panelInstances > 0)
      }
      function usePanelOpen() {
        const [open, setOpen] = useState(panelInstances > 0)
        useEffect(() => {
          const listener = value => setOpen(value)
          panelListeners.add(listener)
          listener(panelInstances > 0)
          return () => { panelListeners.delete(listener) }
        }, [])
        return open
      }

      function WorkflowActions({ sessionId, panelInstance = false }) {
        const [busy, setBusy] = useState(false)
        const [feedback, setFeedback] = useState(null)
        const [changes, setChanges] = useState(null)
        const [preview, setPreview] = useState(null)
        const [note, setNote] = useState('')
        const [modes, setModes] = useState(() => remembered.get(sessionId) ?? { memory: null, continuity: null, roles: null })
        const [confirm, setConfirm] = useState(null)
        const [now, setNow] = useState(() => Date.now())
        const busyRef = useRef(false)
        const inputRef = useRef(null)

        useEffect(() => {
          if (!panelInstance) return undefined
          panelInstances += 1
          notifyPanel()
          return () => {
            panelInstances = Math.max(0, panelInstances - 1)
            notifyPanel()
          }
        }, [panelInstance])

        const rememberMode = (key, value) => {
          setModes(previous => {
            const next = { ...previous, [key]: value }
            remembered.set(sessionId, next)
            return next
          })
        }

        useEffect(() => {
          if (!preview) return undefined
          setNow(Date.now())
          const tick = setInterval(() => setNow(Date.now()), 1000)
          const timer = setTimeout(() => {
            setPreview(null)
            setFeedback({ kind: 'info', text: t('previewExpired') })
          }, Math.max(0, preview.expiresAt - Date.now()))
          return () => {
            clearInterval(tick)
            clearTimeout(timer)
          }
        }, [preview?.expiresAt])

        async function call(line) {
          if (busyRef.current) return null
          busyRef.current = true
          setBusy(true)
          setConfirm(null)
          setFeedback({ kind: 'info', text: t('working') })
          try {
            const remote = ctx.remote ?? ctx.get('remote')
            const result = await remote.commands.execute(sessionId, line, [])
            if (!result?.ok) {
              setFeedback({ kind: 'error', text: clip(result?.error?.message ?? t('failed')) })
              return null
            }
            if (result.value === undefined) {
              setFeedback({ kind: 'error', text: t('noResult') })
              return null
            }
            const output = result.value.result ?? {}
            if (output.kind === 'error') {
              if (output.text === 'Selection expired or changed. Reload Changes.') {
                setFeedback({ kind: 'error', text: t('stale') })
                return null
              }
              setFeedback({ kind: 'error', text: clip(output.text ?? t('failed')) })
              return null
            }
            return output.text ?? ''
          } catch (error) {
            setFeedback({ kind: 'error', text: clip(error?.message ?? t('failed')) })
            return null
          } finally {
            busyRef.current = false
            setBusy(false)
          }
        }

        const succeed = text => setFeedback({ kind: 'success', text: clip(text) })
        const inform = text => setFeedback({ kind: 'info', text: clip(text) })
        const fail = text => setFeedback({ kind: 'error', text: clip(text) })

        async function startCheckpoint() {
          const text = await call('/checkpoint')
          if (text === null) return
          setChanges(null)
          setPreview(null)
          succeed(text || t('done'))
        }

        useEffect(() => {
          if (!changes) return
          const timer = setTimeout(() => {
            setChanges(null)
            inform(t('stale'))
          }, Math.max(0, changes.expires - Date.now()))
          return () => clearTimeout(timer)
        }, [changes])

        function operationText(row) {
          const key = { delete: 'operationDelete', create: 'operationCreate', restore: 'operationRestore' }[row.operation]
          const counts = /\((\d+) lines now, (\d+) before\)$/.exec(row.detail)
          return key && counts ? t(key) + ' ' + format(t('lineCount'), { now: counts[1], before: counts[2] }) : row.detail
        }

        async function showChanges() {
          setChanges(null)
          setPreview(null)
          const text = await call('/changes ui')
          if (text === null) return
          let data
          try { data = JSON.parse(text) } catch {}
          if (data?.active === false) return inform(t('inactive'))
          if (!Array.isArray(data?.rows) || !/^[0-9a-f]{32}$/.test(data.ticket) ||
              !Number.isSafeInteger(data.expires) || data.expires <= Date.now()) return fail(t('unexpectedChanges'))
          if (!data.rows.length && !data.skipped) return inform(t('noChanges'))
          setChanges(data)
          setFeedback(null)
        }

        async function chooseFile(row) {
          const { ticket, expires } = changes
          setChanges(null)
          if (Date.now() >= expires) return fail(t('stale'))
          const text = await call('/undo ' + row.id + ' ' + ticket)
          if (text === null) return
          let data
          try { data = JSON.parse(text) } catch {}
          if (data?.ticket !== ticket || !/^[0-9a-f]{20}$/.test(data.token) ||
              !Number.isSafeInteger(data.expires) || data.expires <= Date.now() ||
              ['id', 'label', 'operation', 'detail'].some(key => data[key] !== row[key])) {
            if (data?.ticket === ticket && /^[0-9a-f]{20}$/.test(data.token)) {
              await call('/restore cancel ' + data.token + ' ' + ticket + ' ' + row.id)
            }
            return fail(t('unexpectedPreview'))
          }
          setPreview({ ...data, expiresAt: data.expires })
          setFeedback(null)
        }

        async function restoreFile() {
          if (!preview) return
          const current = preview
          const text = await call('/restore ' + current.token + ' ' + current.ticket + ' ' + current.id)
          setPreview(null)
          if (text === null) return
          setChanges(null)
          succeed(text || t('done'))
        }

        async function cancelPreview() {
          if (!preview) return
          setPreview(null)
          const text = await call('/restore cancel ' + preview.token + ' ' + preview.ticket + ' ' + preview.id)
          if (text !== null) inform(text || t('done'))
        }

        async function discardCheckpoint() {
          const text = await call('/checkpoint off')
          if (text === null) return
          setChanges(null)
          setPreview(null)
          succeed(text || t('done'))
        }

        async function changeMemory(mode) {
          const text = await call('/memory' + (mode ? ' ' + mode : ''))
          if (text === null) return
          if (mode === '') {
            inform(t('notesListed'))
            return
          }
          const current = parseState(firstLine(text), /^Session memory: (on|readonly|off)\./)
          if (current) rememberMode('memory', current)
          succeed(firstLine(text) || t('done'))
        }

        async function changeContinuity(action) {
          const text = await call('/continuity' + (action ? ' ' + action : ''))
          if (text === null) return
          const line = firstLine(text) || ''
          if (action === 'off') rememberMode('continuity', 'off')
          else if (action === 'on' || action === 'reset') rememberMode('continuity', 'on')
          else if (/^Off\b/.test(line)) rememberMode('continuity', 'off')
          else if (/^(?:On\b|Prior context only\.)/.test(line)) rememberMode('continuity', 'on')
          succeed(line || t('done'))
        }

        async function pinConstraint() {
          setConfirm(null)
          const value = note.trim()
          if (!value) {
            fail(t('pinEmpty'))
            inputRef.current?.focus()
            return
          }
          const text = await call('/continuity pin ' + value)
          if (text === null) return
          setNote('')
          rememberMode('continuity', 'on')
          succeed(text || t('done'))
        }

        async function changeRoles(action) {
          const text = await call('/roles' + (action ? ' ' + action : ''))
          if (text === null) return
          const line = firstLine(text) || ''
          const current = parseState(line, /^Team hints (on|off)\b/)
          if (current) rememberMode('roles', current)
          succeed(line || t('done'))
        }

        async function confirmPending() {
          if (confirm === 'discard') await discardCheckpoint()
          else if (confirm === 'continuity-reset') await changeContinuity('reset')
          else if (confirm === 'continuity-off') await changeContinuity('off')
        }

        const button = (key, label, onClick, extra = {}) => h('button', {
          type: 'button', className: 'wf-btn' + (extra.primary ? ' wf-btn-primary' : '') + (extra.link ? ' wf-btn-link' : '') + (extra.danger ? ' wf-btn-danger' : ''),
          disabled: busy, 'data-wf-action': key, 'aria-label': extra.ariaLabel, title: extra.title,
          'aria-pressed': extra.pressed, autoFocus: extra.autoFocus === true,
          onClick,
        }, label)

        const confirmText = confirm === 'discard' ? t('discardConfirm') : confirm === 'continuity-reset' ? t('resetConfirm') : confirm === 'continuity-off' ? t('offConfirm') : ''
        const confirmLabel = confirm === 'discard' ? t('confirmDiscard') : confirm === 'continuity-reset' ? t('confirmReset') : confirm === 'continuity-off' ? t('confirmOff') : ''
        const confirmBox = confirm && h('div', { className: 'wf-confirm', role: 'group', 'aria-label': confirmLabel, 'data-wf-confirm': confirm },
          h('div', { className: 'wf-confirm-note' }, confirmText),
          h('div', { className: 'wf-row' },
            button('confirm-action', confirmLabel, confirmPending, { danger: true, autoFocus: true }),
            button('confirm-cancel', t('cancel'), () => setConfirm(null), { link: true }),
          ),
        )
        const remainingSeconds = preview ? Math.max(0, Math.ceil((preview.expiresAt - now) / 1000)) : 0

        return h('div', { className: 'wf-actions', 'aria-busy': busy, 'data-wf-actions': '' },
          h('style', null, css),
          h('div', { className: 'wf-group', role: 'group', 'aria-label': t('checkpoint') },
            h('div', { className: 'wf-eyebrow' }, t('checkpoint')),
            h('div', { className: 'wf-row' },
              button('checkpoint', t('startCheckpoint'), startCheckpoint, { primary: true, title: '/checkpoint' }),
              button('changes', t('changes'), showChanges, { title: '/changes' }),
              button('discard', t('discard'), () => setConfirm('discard'), { danger: true, title: '/checkpoint off' }),
            ),
            !preview && changes && h('div', { className: 'wf-candidates', role: 'group', 'aria-label': t('changes') },
              changes.skipped > 0 && h('div', { className: 'wf-skipped' }, format(t('skipped'), { count: changes.skipped }) + ' · ' +
                Object.entries(changes.reasons).map(([key, count]) => t(key) + ' (' + count + ')').join(', ')),
              ...changes.rows.map(row => h('button', {
                key: row.id, type: 'button', className: 'wf-candidate', disabled: busy,
                'data-wf-file': String(row.id), title: 'Preview /undo ' + row.id,
                onClick: () => chooseFile(row),
              },
              h('span', { className: 'wf-candidate-name' }, row.id + '. ' + row.label),
              h('span', { className: 'wf-candidate-detail' }, operationText(row)))),
            ),
            preview && h('div', { className: 'wf-preview', role: 'group', 'aria-label': t(preview.operation === 'delete' ? 'deletePrompt' : 'previewFile').replace('{file}', preview.label) },
              h('div', { className: 'wf-preview-title' }, format(t(preview.operation === 'delete' ? 'deletePrompt' : 'previewFile'), { file: preview.label })),
              h('div', { className: 'wf-preview-note' }, operationText(preview)),
              h('div', { className: 'wf-preview-note' }, t('previewOnly')),
              h('div', { className: 'wf-preview-note' }, format(t('previewTime'), { seconds: remainingSeconds })),
              h('div', { className: 'wf-row' },
                button('restore', t(preview.operation === 'delete' ? 'deleteFile' : 'restoreFile'), restoreFile, { primary: true, danger: preview.operation === 'delete' }),
                button('cancel', t('cancel'), cancelPreview, { link: true, autoFocus: true }),
              ),
            ),
            confirm === 'discard' && confirmBox,
          ),
          h('div', { className: 'wf-group', role: 'group', 'aria-label': t('memory') },
            h('div', { className: 'wf-eyebrow' }, t('memory')),
            h('div', { className: 'wf-row' },
              button('memory-on', t('on'), () => changeMemory('on'), { ariaLabel: t('memoryOn'), title: '/memory on', pressed: modes.memory === 'on' }),
              button('memory-readonly', t('readonly'), () => changeMemory('readonly'), { ariaLabel: t('memoryReadonly'), title: '/memory readonly', pressed: modes.memory === 'readonly' }),
              button('memory-off', t('off'), () => changeMemory('off'), { ariaLabel: t('memoryOff'), title: '/memory off', pressed: modes.memory === 'off' }),
              button('memory-notes', t('notes'), () => changeMemory(''), { link: true, ariaLabel: t('memoryNotes'), title: '/memory' }),
            ),
            h('div', { className: 'wf-hint' }, t('memoryHelp')),
          ),
          h('div', { className: 'wf-group', role: 'group', 'aria-label': t('continuity') },
            h('div', { className: 'wf-eyebrow' }, t('continuity')),
            h('form', { className: 'wf-pin', onSubmit: event => { event.preventDefault(); pinConstraint() } },
              h('input', {
                ref: inputRef, className: 'wf-input', type: 'text', maxLength: 360, value: note,
                disabled: busy, placeholder: t('pinPlaceholder'), 'aria-label': t('pinNote'),
                'data-wf-input': 'pin', onChange: event => setNote(event.target.value),
              }),
              h('button', {
                type: 'submit', className: 'wf-btn wf-btn-primary', disabled: busy,
                'data-wf-action': 'pin', 'aria-label': t('pinAction'), title: '/continuity pin',
              }, t('pin')),
            ),
            h('div', { className: 'wf-row' },
              button('continuity-on', t('on'), () => changeContinuity('on'), { ariaLabel: t('continuityOn'), title: '/continuity on', pressed: modes.continuity === 'on' }),
              button('continuity-off', t('off'), () => setConfirm('continuity-off'), { ariaLabel: t('continuityOff'), title: '/continuity off', pressed: modes.continuity === 'off', danger: true }),
              button('continuity-reset', t('reset'), () => setConfirm('continuity-reset'), { ariaLabel: t('continuityReset'), title: '/continuity reset', danger: true }),
              button('continuity-status', t('status'), () => changeContinuity('status'), { link: true, ariaLabel: t('continuityStatus'), title: '/continuity status' }),
            ),
            (confirm === 'continuity-reset' || confirm === 'continuity-off') && confirmBox,
          ),
          h('div', { className: 'wf-group', role: 'group', 'aria-label': t('roles') },
            h('div', { className: 'wf-eyebrow' }, t('roles')),
            h('div', { className: 'wf-row' },
              button('roles-on', t('on'), () => changeRoles('on'), { ariaLabel: t('rolesOn'), title: '/roles on', pressed: modes.roles === 'on' }),
              button('roles-off', t('off'), () => changeRoles('off'), { ariaLabel: t('rolesOff'), title: '/roles off', pressed: modes.roles === 'off' }),
              button('roles-status', t('status'), () => changeRoles('status'), { link: true, ariaLabel: t('rolesStatus'), title: '/roles status' }),
            ),
          ),
          feedback && h('p', {
            className: 'wf-feedback', 'data-kind': feedback.kind, role: feedback.kind === 'error' ? 'alert' : 'status',
            'aria-live': feedback.kind === 'error' ? 'assertive' : 'polite', 'data-wf-feedback': feedback.kind,
          }, feedback.text ?? (busy ? t('working') : '')),
        )
      }

      function PanelWorkflowActions(props) {
        return h(WorkflowActions, { ...props, key: props.sessionId, panelInstance: true })
      }

      function CompactWorkflowActions({ sessionId, useDocumentPortal, useSession }) {
        const panelOpen = usePanelOpen()
        const blank = useSession(snapshot => snapshot.blank)
        const Portal = useDocumentPortal()
        const [open, setOpen] = useState(false)
        const [position, setPosition] = useState(null)
        const triggerRef = useRef(null)
        const popoverRef = useRef(null)
        const popoverId = 'wf-compact-popover-' + sessionId
        const headingId = 'wf-compact-title-' + sessionId

        function measure() {
          const trigger = triggerRef.current
          if (!trigger) return null
          const rect = trigger.getBoundingClientRect()
          const margin = 8
          const width = Math.max(240, Math.min(360, window.innerWidth - margin * 2))
          return {
            left: Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)),
            bottom: Math.max(margin, window.innerHeight - rect.top + margin),
            width,
            maxHeight: Math.max(120, Math.min(640, rect.top - margin * 3)),
          }
        }

        function close(returnFocus) {
          setOpen(false)
          if (returnFocus) triggerRef.current?.focus({ preventScroll: true })
        }

        useEffect(() => {
          if (panelOpen) setOpen(false)
        }, [panelOpen])
        useEffect(() => setOpen(false), [sessionId])

        useEffect(() => {
          if (!open || panelOpen) return undefined
          const onPointerDown = event => {
            if (popoverRef.current?.contains(event.target)) return
            if (triggerRef.current?.contains(event.target)) return
            setOpen(false)
          }
          const onKeyDown = event => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.preventDefault()
            event.stopPropagation()
            close(true)
          }
          const onResize = () => {
            const next = measure()
            if (next) setPosition(next)
          }
          document.addEventListener('pointerdown', onPointerDown)
          document.addEventListener('keydown', onKeyDown)
          window.addEventListener('resize', onResize)
          return () => {
            document.removeEventListener('pointerdown', onPointerDown)
            document.removeEventListener('keydown', onKeyDown)
            window.removeEventListener('resize', onResize)
          }
        }, [open, panelOpen])

        useEffect(() => {
          if (!open || panelOpen) return
          const first = popoverRef.current?.querySelector('[data-wf-actions] button:not(:disabled), [data-wf-actions] input:not(:disabled)')
          first?.focus({ preventScroll: true })
        }, [open, panelOpen])

        if (panelOpen || blank) return null
        const onPopoverKeyDown = event => {
          if (event.key !== 'Tab') return
          const root = popoverRef.current
          if (!root) return
          const focusable = [...root.querySelectorAll('button:not(:disabled), input:not(:disabled), [href], select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
            .filter(element => element.getClientRects().length > 0)
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (!first || !last) return
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        const popover = open && position && h(Portal, null,
          h('div', {
            ref: popoverRef, id: popoverId, className: 'wf-compact-popover', role: 'dialog',
            'aria-modal': 'false', 'aria-labelledby': headingId, 'data-wf-compact-popover': '',
            style: {
              left: position.left + 'px', bottom: position.bottom + 'px',
              width: position.width + 'px', maxHeight: position.maxHeight + 'px',
            },
            onKeyDown: onPopoverKeyDown,
          },
          h('style', null, css),
          h('div', { className: 'wf-compact-head' },
            h('h2', { id: headingId, className: 'wf-compact-title' }, t('title')),
            h('button', {
              type: 'button', className: 'wf-compact-close', 'data-wf-compact-close': '',
              'aria-label': t('close'), title: t('close'), onClick: () => close(true),
            }, '×'),
          ),
          h(WorkflowActions, { sessionId, key: sessionId, panelInstance: false })),
        )
        return h(React.Fragment, null,
          h('style', null, css),
          h('button', {
            ref: triggerRef, type: 'button', className: 'wf-btn wf-compact-trigger',
            'data-wf-compact-trigger': '', 'aria-label': t('title'), 'aria-haspopup': 'dialog',
            'aria-expanded': open, 'aria-controls': open ? popoverId : undefined, title: t('title'),
            onClick: () => {
              if (open) return close(false)
              const next = measure()
              if (!next) return
              setPosition(next)
              setOpen(true)
            },
          }, t('compactShort')),
          popover,
        )
      }

      ctx.effect(() => ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
        name: 'conversation.session.panel.section',
        id: 'workflow-actions',
        order: 10,
        label: () => t('title'),
      }, PanelWorkflowActions)), 'workflow-actions: section')
      ctx.effect(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left',
        id: 'workflow-actions-compact',
        order: 40,
        label: () => t('title'),
      }, CompactWorkflowActions)), 'workflow-actions: compact controls')

      if (typeof ctx.inject === 'function') {
        ctx.inject(['commandUi', 'uiWorkspace'], scope => {
          scope.effect(() => scope.commandUi.decorate({
            name: 'clear',
            available: () => typeof scope.uiWorkspace?.startSession === 'function',
            ui: { kind: 'action', run: () => { scope.uiWorkspace.startSession() } },
          }), 'workflow-actions: /clear decoration')
        })
      }
    }

    const plugin = { inject: ['slots', 'locale', 'remote', 'remote.commands'], apply }
    plugin._test = { parseChanges, parsePreview, parseState, clip }
    return plugin
  },
})

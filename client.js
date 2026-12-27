window.__ModuleLoader__.load({
  id: '@local/session-delete',
  factory(require) {
    const h = require('react').createElement
    const NS = 'session-delete'
    const ROUTE = 'api/session.delete'
    const dictionaries = {
      en: {
        session: 'Delete conversation permanently',
        workspace: 'Delete workspace and conversations permanently',
        details: 'Conversations (including subagents and archived): {count}. Open: {open}. Workspaces: {projects}.',
        confirmSession: 'Only this conversation and its subagent and side conversations will be permanently deleted, including their logs and unused attachments. Other conversations, workspaces, session memory and source folders stay untouched. This cannot be undone.',
        confirmWorkspace: 'Only this workspace and the conversations it owns will be permanently deleted, including their logs and unused attachments. Other workspaces, ungrouped conversations, session memory and source folders stay untouched. This cannot be undone.',
        deleted: 'Deleted conversations: {count}.',
        partial: 'Skipped: {skipped}. Cleanup warnings: {warnings}.',
        open: 'Some sessions are still open. No logs were deleted.',
        changed: 'History changed or confirmation expired. Open the menu again.',
        missing: 'The item no longer exists. Refreshing history.',
        failed: 'Could not verify deletion. Check the history before retrying.',
        busy: 'Another deletion is already in progress. Try again when it finishes.',
        invalid: 'This item cannot be deleted.',
        origin: 'Open the parent conversation to delete this subagent conversation.',
        unsupported: 'This DSH version cannot delete stored sessions.',
        storage: 'Session storage is unavailable or could not be verified.',
        refresh: 'Reload DSH to refresh the list.',
      },
      zh: {
        session: '永久删除会话',
        workspace: '永久删除工作区及其会话',
        details: '会话总数（包括子代理和归档）: {count}。打开: {open}。工作区: {projects}。',
        confirmSession: '仅永久删除此会话及其子代理和侧边会话，包括日志和未共享附件。其他会话、工作区、会话记忆和源代码目录保持不变。此操作不可撤销。',
        confirmWorkspace: '仅永久删除此工作区及其拥有的会话，包括日志和未共享附件。其他工作区、未分组会话、会话记忆和源代码目录保持不变。此操作不可撤销。',
        deleted: '已删除会话: {count}。',
        partial: '跳过: {skipped}。清理警告: {warnings}。',
        open: '部分会话仍打开。日志未删除。',
        changed: '历史记录已更改或确认已过期。请重新打开菜单。',
        missing: '目标已不存在。正在刷新。',
        failed: '无法确认删除结果。请先检查历史记录。',
        busy: '另一个删除操作正在进行。请在完成后重试。',
        invalid: '无法删除该项目。',
        origin: '请在父会话中删除此子代理会话。',
        unsupported: '当前 DSH 版本无法删除已存储的会话。',
        storage: '会话存储不可用或无法验证。',
        refresh: '请重新加载 DSH 以刷新列表。',
      },
    }

    function TrashIcon() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 36 36', fill: 'none',
        'aria-hidden': true, style: { display: 'block' },
      },
      h('path', { d: 'M9 12.5H27', stroke: '#E5534B', strokeWidth: 3, strokeLinecap: 'round' }),
      h('path', {
        d: 'M14.5 12.5V9.8C14.5 9.36 14.86 9 15.3 9H20.7C21.14 9 21.5 9.36 21.5 9.8V12.5',
        stroke: '#E5534B', strokeWidth: 3, strokeLinecap: 'round',
      }),
      h('path', {
        d: 'M11.5 12.5L12.4 26.2C12.44 26.9 13 27.5 13.7 27.5H22.3C23 27.5 23.56 26.9 23.6 26.2L24.5 12.5',
        stroke: '#E5534B', strokeWidth: 3, strokeLinejoin: 'round',
      }),
      h('path', { d: 'M15.5 17V23', stroke: '#E5534B', strokeWidth: 2.5, strokeLinecap: 'round' }),
      h('path', { d: 'M20.5 17V23', stroke: '#E5534B', strokeWidth: 2.5, strokeLinecap: 'round' }))
    }

    const format = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))

    async function remove(ctx, t, scope, target) {
      const params = new URLSearchParams({ scope })
      if (scope === 'workspace') params.set('workspaceId', target.workspaceId)
      else params.set('sessionId', target.sessionId)
      const send = async token => {
        const response = await fetch(ROUTE + '?' + params, {
          method: 'POST',
          headers: token ? { 'x-dsh-delete': token } : {},
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        return data
      }
      const notify = (text, success = false) => ctx.contextMenus.notify(text, success)
      try {
        const preview = await send()
        if (!preview.token) throw new Error('failed')
        const title = target.displayTitle || preview.title || (scope === 'session' ? target.sessionId : preview.path)
        const confirm = t(scope === 'session' ? 'confirmSession' : 'confirmWorkspace')
        const lines = [t(scope), title, format(t('details'), preview), confirm]
        if (!window.confirm(lines.filter(Boolean).join('\n\n'))) return
        const result = await send(preview.token)
        const message = format(t('deleted'), { count: result.deleted.length })
        const skipped = result.skipped.length
        const warnings = result.warnings.length
        if (skipped || warnings) {
          notify(message + ' ' + format(t('partial'), { skipped, warnings }) + ' ' + result.warnings.slice(0, 3).join(', '))
        } else {
          notify(message, true)
        }
      } catch (error) {
        const key = {
          'session-open': 'open', changed: 'changed', missing: 'missing',
          busy: 'busy', invalid: 'invalid', origin: 'origin', unsupported: 'unsupported', storage: 'storage',
        }[error.message]
        notify(t(key ?? 'failed'))
      }
      try {
        await ctx.get('sessions').refresh()
      } catch {
        notify(t('refresh'))
      }
    }

    return {
      inject: ['contextMenus', 'slots', 'locale', 'sessions', 'remoteAccess'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'session-delete: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: 'session-delete.trash',
        }, TrashIcon)), 'session-delete: icon')
        for (const target of ['session', 'workspace']) {
          ctx.effect(() => ctx.contextMenus.register({
            id: 'session-delete.' + target,
            target,
            order: target === 'session' ? 700 : 350,
            resolve: item => {
              const session = target === 'session'
              const permission = session ? 'workspace/archiveSession' : 'workspace/delete'
              const id = session ? item.sessionId : item.workspaceId
              if (!ctx.remoteAccess.source(target, id, permission).getSnapshot()) return []
              const scope = session ? 'session' : 'workspace'
              return [{
                id: 'deletePermanently',
                label: t(scope),
                icon: { key: 'session-delete.trash' },
                danger: true,
                failureLabel: t('failed'),
                run: () => remove(ctx, t, scope, item),
              }]
            },
          }), 'session-delete: ' + target)
        }
      },
    }
  },
})

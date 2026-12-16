import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'

export const AUTO_TYPES = Object.freeze(['user', 'feedback', 'project', 'reference'])
export const MAX_AUTO_ID = 64
export const MAX_AUTO_TITLE = 120
export const MAX_AUTO_DESCRIPTION = 180
export const MAX_AUTO_CONTENT_BYTES = 8192
export const MAX_AUTO_INDEX_LINES = 200
export const MAX_AUTO_INDEX_BYTES = 25 * 1024

const AUTO_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const SECRET_PATTERN = /(?:pass(?:word)?|api[_ -]?key|token|secret)\s*[:=]|bearer\s+|PRIVATE KEY|\bsk-[a-z0-9_-]{12,}/i

export function normalizeAutoId(value) {
  if (typeof value !== 'string' || !AUTO_ID.test(value)) {
    throw new Error('Auto memory id must be lowercase ASCII letters, digits or hyphens, at most 64 characters.')
  }
  return value
}

function normalized(value) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
}

export function slugifyAutoTitle(title) {
  const ascii = title.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase()
  const base = ascii.replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 48).replace(/-+$/u, '')
  return base || 'note-' + createHash('sha256').update(normalized(title)).digest('hex').slice(0, 12)
}

function requiredField(value, label, maximum) {
  if (typeof value !== 'string') throw new Error(`${label} must be text.`)
  const flat = value.trim().replace(/\s+/gu, ' ')
  if (!flat) throw new Error(`${label} is required.`)
  if (flat.length > maximum) throw new Error(`${label} must be at most ${maximum} characters.`)
  if (SECRET_PATTERN.test(flat)) throw new Error('Auto memory must not contain secrets or credentials.')
  return flat
}

function normalizeContent(value) {
  if (typeof value !== 'string') throw new Error('Auto memory content must be text.')
  const content = value.replace(/\r\n?/gu, '\n').trim()
  if (!content) throw new Error('Auto memory content is required.')
  if (Buffer.byteLength(content, 'utf8') > MAX_AUTO_CONTENT_BYTES) {
    throw new Error(`Auto memory content must be at most ${MAX_AUTO_CONTENT_BYTES} UTF-8 bytes.`)
  }
  if (SECRET_PATTERN.test(content)) throw new Error('Auto memory must not contain secrets or credentials.')
  return content
}

function descriptionFor(content) {
  const flat = content.replace(/\s+/gu, ' ').trim()
  return flat.length <= MAX_AUTO_DESCRIPTION ? flat : flat.slice(0, MAX_AUTO_DESCRIPTION - 1) + '…'
}

function checkType(type) {
  if (!AUTO_TYPES.includes(type)) throw new Error(`Auto memory type must be one of: ${AUTO_TYPES.join(', ')}.`)
  return type
}

export function serializeAutoNote(note) {
  return [
    '---',
    `id: ${note.id}`,
    `type: ${note.type}`,
    `title: ${note.title}`,
    `description: ${note.description}`,
    `modified: ${note.modified}`,
    '---',
    '',
    note.content,
    '',
  ].join('\n')
}

export function parseAutoNote(raw, fileId) {
  const text = String(raw).replace(/\r\n?/gu, '\n')
  const end = text.indexOf('\n---\n', 4)
  if (!text.startsWith('---\n') || end < 0) throw new Error('Invalid auto memory note frontmatter.')
  const fields = {}
  for (const line of text.slice(4, end).split('\n')) {
    if (!line) continue
    const colon = line.indexOf(': ')
    if (colon < 1) throw new Error('Invalid auto memory note frontmatter.')
    const key = line.slice(0, colon)
    if (key in fields) throw new Error('Invalid auto memory note frontmatter.')
    fields[key] = line.slice(colon + 2)
  }
  const allowed = ['id', 'type', 'title', 'description', 'modified']
  if (Object.keys(fields).length !== allowed.length || allowed.some(key => !(key in fields))) {
    throw new Error('Invalid auto memory note frontmatter.')
  }
  const id = normalizeAutoId(fields.id)
  if (id !== fileId) throw new Error('Auto memory note id does not match its file name.')
  const type = checkType(fields.type)
  const title = requiredField(fields.title, 'Auto memory title', MAX_AUTO_TITLE)
  const description = requiredField(fields.description, 'Auto memory description', MAX_AUTO_DESCRIPTION)
  const modified = fields.modified
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(modified) || !Number.isFinite(Date.parse(modified))) {
    throw new Error('Invalid auto memory modification time.')
  }
  const content = normalizeContent(text.slice(end + 5).replace(/^\n+/u, ''))
  return { id, type, title, description, modified, content }
}

export function planAutoSave(notes, input, now = new Date()) {
  if (!input || typeof input !== 'object') throw new Error('Auto memory input is required.')
  const title = requiredField(input.title, 'Auto memory title', MAX_AUTO_TITLE)
  const content = normalizeContent(input.content)
  const description = input.description === undefined || input.description === ''
    ? title
    : requiredField(input.description, 'Auto memory description', MAX_AUTO_DESCRIPTION)
  const explicitId = input.id === undefined || input.id === null || input.id === '' ? undefined : normalizeAutoId(input.id)
  const requestedType = input.type === undefined || input.type === '' ? undefined : checkType(input.type)

  let existing = explicitId === undefined ? undefined : notes.find(note => note.id === explicitId)
  let matchedBy = existing ? 'id' : undefined
  const sameTitle = notes.find(note => note !== existing && normalized(note.title) === normalized(title))
  const sameContent = notes.find(note => note !== existing && normalized(note.content) === normalized(content))
  if (new Set(notes.map(note => note.id)).size !== notes.length) throw Error('A note id already exists twice. Review the topics.')
  if (sameTitle || sameContent) {
    const duplicate = sameTitle ?? sameContent
    if (explicitId !== undefined || (sameTitle && sameContent && sameTitle !== sameContent)) {
      throw new Error(`An auto memory note with this title or content already exists as "${duplicate.id}". Pass that id to update it.`)
    }
    existing = duplicate
    matchedBy = sameTitle ? 'title' : 'content'
  }

  let id
  if (existing) id = existing.id
  else if (explicitId !== undefined) id = explicitId
  else {
    id = slugifyAutoTitle(title)
    if (notes.some(note => note.id === id)) {
      id = id.slice(0, 55).replace(/-+$/u, '') + '-' +
        createHash('sha256').update(normalized(title) + '\0' + normalized(content)).digest('hex').slice(0, 6)
    }
  }
  if (!existing && notes.some(item => item.id === id)) throw Error('Generated id already exists. Choose a unique id.')
  const type = checkType(requestedType ?? existing?.type ?? 'feedback')
  const note = { id, type, title, description, content, modified: now.toISOString() }
  const next = existing ? notes.map(item => item.id === id ? note : item) : [...notes, note]
  return { notes: next, note, created: !existing, updated: Boolean(existing), matchedBy: matchedBy ?? 'new' }
}

function summary(note) {
  // Older releases stored a flattened body prefix as the default description.
  if (note.description === note.title || (note.content && (note.description === descriptionFor(note.content) ||
      normalized(note.description) === normalized(note.content)))) return ''
  return ' - ' + note.description
}

export function renderAutoIndex(notes) {
  const rows = [...notes].sort((left, right) => left.id.localeCompare(right.id)).map(note =>
    `- \`${note.id}\` [${note.type}] ${note.title}${summary(note)} (modified ${note.modified.slice(0, 10)})`)
  return ['# Auto memory index', '', ...rows, ''].join('\n')
}

export function measureAutoIndex(index) {
  const body = index.endsWith('\n') ? index.slice(0, -1) : index
  return { lines: body ? body.split('\n').length : 0, bytes: Buffer.byteLength(index, 'utf8') }
}

export function autoIndexIssue(index) {
  const size = measureAutoIndex(index)
  if (size.lines <= MAX_AUTO_INDEX_LINES && size.bytes <= MAX_AUTO_INDEX_BYTES) return null
  return `Auto memory index limit exceeded (${size.lines}/${MAX_AUTO_INDEX_LINES} lines, ${size.bytes}/${MAX_AUTO_INDEX_BYTES} bytes). Shorten, update or forget notes before retrying.`
}

'use strict'

// Cordis replaces config as a unit. A separate id patch would discard command, args and env.
function fragment(argv) {
  const eager = argv[0] === '--eager'
  const ids = eager ? argv.slice(1) : argv
  if (!ids.length || ids.some(id => !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(id))) {
    throw Error('Usage: node tools/mcp-on-demand.cjs [--eager] <stdio-entry-id> [more-ids...]')
  }
  return [
    '# In each existing @deepseek-ai/dsh-mcp-client stdio entry listed below,',
    '# add or replace this field inside config, aligned with transport.',
    '# Keep all other fields. This is not a standalone top-level patch.',
    ...[...new Set(ids)].map(id => '# Entry: ' + id),
    'toolLoading: ' + (eager ? 'eager' : 'on-demand')
  ].join('\n')
}

module.exports = { fragment }
if (require.main === module) {
  try { console.log(fragment(process.argv.slice(2))) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}

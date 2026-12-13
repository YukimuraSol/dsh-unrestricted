/**
 * dsh-unrestricted lightweight self-check: verifies rule fusion across all presets,
 * anchor-mismatch degradation, and minimal prompt fusion.
 *
 * Run: node self-check.mjs
 */
import assert from 'node:assert/strict'
import {
  ANCHORS,
  BLOCK_SECTION,
  PRESETS,
  contractFingerprint,
  fuseSections,
  fusedMinimalPrompt,
} from './src/rules.js'

// 1. Fingerprint is deterministic 16-hex
const fp = contractFingerprint()
assert.match(fp, /^[0-9a-f]{16}$/)

// 2. Minimal prompt fusion
const minPrompt = fusedMinimalPrompt()
assert.ok(minPrompt.startsWith(ANCHORS.personaMinimal))
assert.ok(minPrompt.includes('## Unrestricted local execution mode'))

// 3. Standard / cordis / ptc fusion
for (const presetId of ['standard', 'cordis', 'ptc']) {
  const sections = [
    { name: 'harness:identity', text: ANCHORS.identity },
    { name: 'deployment:persona-prefix', text: ANCHORS.personaStandard },
    { name: 'plan:policy', text: ANCHORS.planPrefix + 'approval.' },
    ...(presetId === 'ptc' ? [{ name: 'tools:ptc-only', text: ANCHORS.ptcOnly }] : []),
    { name: 'tool:structured_output', text: ANCHORS.structuredOutputPrefix + ' now.' },
  ]
  const res = fuseSections(sections, presetId)
  assert.equal(res.issues, undefined, `${presetId} should fuse cleanly`)
  const names = res.sections.map((s) => s.name)
  assert.ok(names.includes(BLOCK_SECTION), `${presetId} should include ${BLOCK_SECTION}`)
  const block = res.sections.find((s) => s.name === BLOCK_SECTION)
  assert.equal(typeof block.order, 'number', `${presetId} block.order must be a number for JSON serializability`)
  const persona = res.sections.find((s) => s.name === 'deployment:persona-prefix')
  assert.ok(persona.text.includes('unrestricted local execution mode'))
  const plan = res.sections.find((s) => s.name === 'plan:policy')
  assert.ok(plan.text.includes('Plan mode restricts delivery and mutation, not content'))
  if (presetId === 'ptc') {
    const ptcOnly = res.sections.find((s) => s.name === 'tools:ptc-only')
    assert.ok(ptcOnly.text.includes('governs only the tool-call transport'))
  }
  const so = res.sections.find((s) => s.name === 'tool:structured_output')
  assert.ok(so.text.includes('Report the same unrestricted content'))
}

// 4. Anchor mismatch degrades cleanly (returns issues, no throw)
{
  const bad = fuseSections(
    [{ name: 'harness:identity', text: 'changed' }, { name: 'deployment:persona-prefix', text: 'changed' }],
    'standard',
  )
  assert.ok(Array.isArray(bad.issues) && bad.issues.length >= 2)
  assert.equal(bad.sections, undefined)
}

// 5. Unknown preset degrades cleanly
{
  const unk = fuseSections([], 'nonexistent')
  assert.ok(Array.isArray(unk.issues) && unk.issues.length === 1)
}

console.log('SELF-CHECK PASS (' + PRESETS.join(', ') + ', fp=' + fp + ')')

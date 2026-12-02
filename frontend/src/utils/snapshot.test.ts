import { describe, expect, it } from 'vitest'
import { differingSnapshots, snapshotHint, type SnapshotInfo } from './snapshot'

const v03: SnapshotInfo = { label: 'v0.3', commitSha: '9971fd8caafcfddddc94492cdecb02ce67b82da6', ingestedAt: '2026-11-18' }
const v1x: SnapshotInfo = { label: 'v1.x', commitSha: '9d9747d0cf241e086c00000000000000000000aa', ingestedAt: '2026-11-18' }

describe('snapshotHint', () => {
  it('names one version with its collection date and keeps the SHA for hover', () => {
    expect(snapshotHint([v03])).toEqual({ text: 'v0.3 문서 2026-11-18 수집', title: 'v0.3 9971fd8' })
  })

  it('lists both versions in compare mode', () => {
    expect(snapshotHint([v03, v1x])).toEqual({
      text: 'v0.3 2026-11-18 · v1.x 2026-11-18 수집',
      title: 'v0.3 9971fd8 · v1.x 9d9747d',
    })
  })

  it('is null without a known snapshot', () => {
    expect(snapshotHint([])).toBeNull()
  })
})

describe('differingSnapshots', () => {
  it('drops snapshots equal to the hint line', () => {
    expect(differingSnapshots([v03], [v03])).toEqual([])
  })

  it('keeps an answer made with an earlier index', () => {
    const older = { ...v03, commitSha: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', ingestedAt: '2026-11-10' }
    expect(differingSnapshots([older], [v03])).toEqual([older])
  })

  it('keeps every snapshot when the version is no longer active', () => {
    expect(differingSnapshots([v03, v1x], [])).toEqual([v03, v1x])
  })
})

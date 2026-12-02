// Index snapshot shown on the chat screen (policy §7 스냅샷 표시, design.md §4.2 입력창 안내 줄).

export interface SnapshotInfo {
  label: string
  commitSha: string
  ingestedAt: string
}

export interface SnapshotHint {
  /** "v0.3 문서 2026-11-18 수집" · compare: "v0.3 2026-11-18 · v1.x 2026-11-18 수집" */
  text: string
  /** commit SHAs, shown on hover: "v0.3 9971fd8 · v1.x 9d9747d" */
  title: string
}

/** Hint-line text for the snapshot the next question will use; null when none is known. */
export function snapshotHint(snapshots: SnapshotInfo[]): SnapshotHint | null {
  if (snapshots.length === 0) return null
  const title = snapshots.map((s) => `${s.label} ${s.commitSha.slice(0, 7)}`).join(' · ')
  if (snapshots.length === 1) {
    const [s] = snapshots
    return { text: `${s.label} 문서 ${s.ingestedAt} 수집`, title }
  }
  return { text: `${snapshots.map((s) => `${s.label} ${s.ingestedAt}`).join(' · ')} 수집`, title }
}

/**
 * Snapshots of an answer that differ from the hint line. Only those keep a line under the answer,
 * so a conversation that spans an index switch still shows which answer used which commit.
 */
export function differingSnapshots(answer: SnapshotInfo[], active: SnapshotInfo[]): SnapshotInfo[] {
  return answer.filter((s) => !active.some((a) => a.label === s.label && a.commitSha === s.commitSha))
}

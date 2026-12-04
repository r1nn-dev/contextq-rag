// "{버전} 문서를 다시 수집할까요?" (design.md §4.6, api-spec 5.2).

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import '@/styles/auth.css'

interface IngestConfirmDialogProps {
  versionLabel: string
  pending: boolean
  onConfirm: (acceptDrift: boolean) => void
  onClose: () => void
}

export function IngestConfirmDialog({ versionLabel, pending, onConfirm, onClose }: IngestConfirmDialogProps): JSX.Element {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [acceptDrift, setAcceptDrift] = useState(false)

  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="ingest-title" onClick={(e) => e.stopPropagation()}>
        <Icon name="refresh" size={28} className="state-icon" />
        <h2 id="ingest-title">{versionLabel} 문서를 다시 수집할까요?</h2>
        <p>새 인덱스를 만들고 검증까지 진행합니다. 서비스 중인 인덱스는 활성화하기 전까지 그대로입니다.</p>
        <label className="ingest-drift">
          <input type="checkbox" checked={acceptDrift} onChange={(e) => setAcceptDrift(e.target.checked)} />
          청크 수 차이 허용(직전 대비 ±30% 초과)
        </label>
        <button type="button" className="btn btn-primary btn-block" disabled={pending} onClick={() => onConfirm(acceptDrift)}>
          {pending ? '시작하는 중…' : '수집 시작'}
        </button>
        <button ref={cancelRef} type="button" className="btn btn-outline btn-block" onClick={onClose}>
          취소
        </button>
      </div>
    </div>
  )
}

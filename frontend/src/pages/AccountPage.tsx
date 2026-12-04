// Account screen (design.md §4.5, api-spec 1.5). Read only: no password change or withdrawal.

import { useCallback, useEffect, useState } from 'react'
import { fetchMe } from '@/api/auth'
import { ApiError } from '@/api/http'
import type { Me } from '@/types/auth'
import { formatDate } from '@/utils/format'
import { usageView } from '@/utils/usage'
import '@/styles/account.css'

export function AccountPage(): JSX.Element {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)

  // read again on open: the usage the session started with is stale after questions
  const load = useCallback(async () => {
    setError(null)
    try {
      setMe(await fetchMe())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '계정 정보를 불러오지 못했습니다.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="account">
      <header className="page-header">
        <h1>계정 정보</h1>
      </header>
      <div className="account-body">
        {error !== null && (
          <div className="form-alert" role="alert">
            {error}{' '}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
              다시 시도
            </button>
          </div>
        )}
        {me !== null && <AccountCard me={me} />}
      </div>
    </div>
  )
}

function AccountCard({ me }: { me: Me }): JSX.Element {
  const usage = usageView(me.usage)
  const admin = me.role === 'ROLE_ADMIN'
  return (
    <dl className="account-card">
      <div className="account-row">
        <dt>이메일</dt>
        <dd>{me.email}</dd>
      </div>
      <div className="account-row">
        <dt>역할</dt>
        <dd>
          <span className={admin ? 'tag tag-plain' : 'tag tag-muted'}>{admin ? '관리자' : '일반 회원'}</span>
        </dd>
      </div>
      <div className="account-row">
        <dt>가입일</dt>
        <dd>{formatDate(me.createdAt)}</dd>
      </div>
      <div className="account-row">
        <dt>오늘 이용량</dt>
        <dd className={usage.atLimit ? 'account-usage at-limit' : 'account-usage'}>
          <span className="account-usage-count">{usage.count}</span>
          <meter
            min={0}
            max={1}
            value={usage.ratio}
            aria-label={`오늘 질문 ${me.usage.dailyLimit}회 중 ${me.usage.usedToday}회 사용`}
          />
          <p className="account-usage-note">
            매일 0시(KST)에 초기화 · {usage.reset}
            <br />
            비교 모드 질문은 2회로 셉니다.
          </p>
        </dd>
      </div>
    </dl>
  )
}

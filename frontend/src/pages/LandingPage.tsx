import { Link } from 'react-router-dom'
import { Logo } from '@/components/common/Logo'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { displayName, useAuth } from '@/hooks/useAuth'
import { frameworkName, useSources, versionTone } from '@/hooks/useSources'
import '@/styles/landing.css'

// Home page (docs/ui/design.md §4.4): description first, sections are data so new features
// can be added as rows without changing the layout.
const FEATURES = [
  {
    title: '버전별 문서 분리',
    body: '버전마다 공식 문서를 따로 색인합니다. 질문한 버전의 문서에서만 찾으므로 다른 버전의 API가 답에 섞이지 않습니다.',
  },
  {
    title: '출처 먼저 표시',
    body: '답변을 만들기 전에 참고한 문서를 먼저 보여 줍니다. 본문의 인용 번호를 누르면 해당 문서와 수집 시점을 확인할 수 있습니다.',
  },
  {
    title: '근거가 없으면 답하지 않음',
    body: '질문과 가까운 문서를 찾지 못하면 답변을 만들지 않고 그 사실을 알립니다. 문서에 없는 내용을 지어내지 않습니다.',
  },
  {
    title: '두 버전 비교',
    body: '같은 질문을 두 버전 문서에 함께 묻고 결과를 나란히 보여 줍니다. 버전을 옮길 때 달라진 점을 확인할 수 있습니다.',
  },
] as const

// "same question, answer per version": one line of code and one source per version,
// in catalog order (older first). Version names come from the catalog (UI-01).
const SAMPLE_QUESTION = '체인은 어떻게 실행해?'
const SAMPLE_ANSWERS = [
  { code: 'chain.run("질문")', source: 'Chains › LLMChain' },
  { code: 'chain.invoke({"input": "질문"})', source: 'Runnable 인터페이스 › invoke' },
] as const

export function LandingPage(): JSX.Element {
  const { sources } = useSources()
  const { status, user, logout } = useAuth()
  const framework = frameworkName(sources) ?? '기술'
  const labels = sources.map((s) => s.versionLabel).join(' · ')

  return (
    <div className="landing">
      <nav className="landing-nav">
        <Link to="/" className="brand" aria-label="ContextQ-RAG 홈">
          <Logo />
        </Link>
        <span className="spacer" />
        <a href="#features" className="btn btn-ghost btn-sm">
          기능
        </a>
        <ThemeToggle />
        {/* nothing while the startup check runs, so the login buttons do not flash for a member */}
        {status === 'user' && user !== null && (
          <>
            <span className="landing-user">{displayName(user.email)}</span>
            <Link to="/chat" className="btn btn-primary btn-sm">
              채팅으로 가기
            </Link>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void logout()}>
              로그아웃
            </button>
          </>
        )}
        {status === 'guest' && (
          <>
            <Link to="/login" className="btn btn-outline btn-sm">
              로그인
            </Link>
            <Link to="/signup" className="btn btn-primary btn-sm">
              회원가입
            </Link>
          </>
        )}
      </nav>

      <section className="hero">
        <div className="hero-copy">
          <div className="hero-label">
            {framework} {labels} 공식 문서 Q&amp;A
          </div>
          <h1>질문한 버전의 공식 문서로만 답합니다</h1>
          <p className="hero-lead">
            버전마다 공식 문서를 나눠 색인하고, 답변마다 근거 문서를 함께 보여 줍니다. 근거가 부족하면 답하지
            않습니다.
          </p>
          <div className="hero-actions">
            <Link to="/chat" className="btn btn-primary btn-lg">
              질문하기
            </Link>
            <a href="#features" className="btn btn-outline btn-lg">
              기능 보기
            </a>
          </div>
          {status === 'guest' && <p className="hero-note">로그인하지 않아도 5회까지 질문할 수 있습니다.</p>}
        </div>

        <figure className="sample" aria-label="같은 질문, 버전별 답 예시">
          <figcaption className="sample-title">같은 질문, 버전별 답</figcaption>
          <div className="sample-question">{SAMPLE_QUESTION}</div>
          <div className="sample-rows">
            {SAMPLE_ANSWERS.map((answer, i) => {
              const source = sources[i]
              return (
                <div key={answer.code} className="sample-row">
                  <span className={`tag ${versionTone(sources, source?.sourceKey)}`}>
                    {source?.versionLabel ?? '…'}
                  </span>
                  <div className="sample-answer">
                    <code>{answer.code}</code>
                    <span className="sample-source">출처 · {answer.source}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </figure>
      </section>

      <section className="features" id="features">
        <h2>주요 기능</h2>
        <p className="muted">버전이 섞여 생기는 잘못된 답을 줄이기 위한 장치입니다.</p>
        <ol className="features-grid">
          {FEATURES.map((f, i) => (
            <li key={f.title} className="feature-card">
              <span className="feature-no">{i + 1}</span>
              <div>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <footer className="landing-footer">
        <Logo size={22} />
        <span className="faint">
          {framework} {labels} 공식 문서를 근거로 답하는 Q&amp;A
        </span>
      </footer>
    </div>
  )
}

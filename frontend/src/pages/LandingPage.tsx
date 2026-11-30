import { Link } from 'react-router-dom'
import { Logo } from '@/components/common/Logo'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { frameworkName, useSources, versionTone } from '@/hooks/useSources'
import '@/styles/chat.css'
import '@/styles/landing.css'

// Plain descriptions of what the service does (design.md §6: no hype, no emoji, Korean labels).
const FEATURES = [
  {
    title: '버전별 문서 분리',
    body: '버전마다 공식 문서를 따로 색인합니다. 질문한 버전의 문서에서만 검색하므로 다른 버전의 API가 답에 섞이지 않습니다.',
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

export function LandingPage(): JSX.Element {
  const { sources } = useSources()
  const framework = frameworkName(sources) ?? '기술'
  const labels = sources.map((s) => s.versionLabel).join(' · ')
  const demo = sources.length > 0 ? sources[sources.length - 1] : null

  return (
    <div className="landing">
      <nav className="landing-nav">
        <Link to="/" className="brand">
          <Logo />
        </Link>
        <span className="spacer" />
        <a href="#features" className="btn btn-ghost btn-sm">
          기능
        </a>
        <ThemeToggle />
        <Link to="/login" className="btn btn-outline btn-sm">
          로그인
        </Link>
        <Link to="/signup" className="btn btn-primary btn-sm">
          회원가입
        </Link>
      </nav>

      <section className="hero">
        <div>
          <div className="hero-label">
            {framework} {labels !== '' ? labels : ''} 공식 문서 Q&amp;A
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
          <p className="hero-note">로그인하지 않아도 5회까지 질문할 수 있습니다.</p>
        </div>

        {/* a static example in the same form as the chat screen (design.md §6-5) */}
        <figure className="sample" aria-label="답변 예시">
          <div className="sample-head">
            {demo !== null && <span className={`tag ${versionTone(sources, demo.sourceKey)}`}>{demo.versionLabel}</span>}
            <span className="tag tag-plain">단일 모드</span>
          </div>
          <div className="sample-body">
            <div className="user-bubble">run()과 invoke()의 차이가 뭐야?</div>
            <div className="sample-answer">
              <p>
                invoke()는 체인과 모델에 공통인 실행 메서드입니다<sup className="cite">[1]</sup>. run()은 이전 체인
                방식의 메서드이고, 새 코드에서는 invoke()를 씁니다<sup className="cite">[2]</sup>.
              </p>
            </div>
            <ol className="sample-sources">
              <li>
                <span className="source-rank">[1]</span> Runnable 인터페이스 — invoke
              </li>
              <li>
                <span className="source-rank">[2]</span> 마이그레이션 가이드 — run()에서 invoke()로
              </li>
            </ol>
          </div>
          <figcaption className="faint">예시 화면</figcaption>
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
    </div>
  )
}

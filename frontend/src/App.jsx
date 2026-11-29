import { useState, useEffect, useRef } from 'react'
import Navbar from './components/Navbar.jsx'
import HeroSection from './components/HeroSection.jsx'
import ModeSelector from './components/ModeSelector.jsx'
import PrivacySection from './components/PrivacySection.jsx'
import SendPanel from './components/SendPanel.jsx'
import ReceivePanel from './components/ReceivePanel.jsx'
import Footer from './components/Footer.jsx'

function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export default function App() {
  // 'landing' | 'send' | 'receive'
  const [view, setView] = useState('landing')
  const pendingSection = useRef(null)

  // Scroll to top when leaving the landing page. A Product link waits until
  // the landing sections are mounted, then scrolls to that section.
  useEffect(() => {
    if (view !== 'landing') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return undefined
    }
    const id = pendingSection.current
    if (!id) return undefined
    pendingSection.current = null
    const timer = window.setTimeout(() => scrollToSection(id), 80)
    return () => window.clearTimeout(timer)
  }, [view])

  const goSend = () => setView('send')
  const goReceive = () => setView('receive')
  const goLanding = () => setView('landing')
  const goSection = (id) => {
    pendingSection.current = id
    if (view !== 'landing') {
      setView('landing')
      return
    }
    pendingSection.current = null
    scrollToSection(id)
  }

  return (
    <div className="flex min-h-screen flex-col text-gray-100">
      <Navbar onSend={goSend} onReceive={goReceive} onNavigate={goSection} />

      <main className="flex-1">
        {view === 'landing' && (
          <>
            <HeroSection onSend={goSend} onReceive={goReceive} />
            <ModeSelector onSelect={(mode) => setView(mode)} />
            <PrivacySection />
          </>
        )}

        {view === 'send' && <SendPanel onBack={goLanding} />}

        {view === 'receive' && <ReceivePanel onBack={goLanding} />}
      </main>

      <Footer onSend={goSend} onReceive={goReceive} onNavigate={goSection} />
    </div>
  )
}

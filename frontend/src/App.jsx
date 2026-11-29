import { useState, useEffect } from 'react'
import Navbar from './components/Navbar.jsx'
import HeroSection from './components/HeroSection.jsx'
import ModeSelector from './components/ModeSelector.jsx'
import SendPanel from './components/SendPanel.jsx'
import ReceivePanel from './components/ReceivePanel.jsx'
import Footer from './components/Footer.jsx'

export default function App() {
  // 'landing' | 'send' | 'receive'
  const [view, setView] = useState('landing')

  // Scroll to top when switching views
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [view])

  const goSend = () => setView('send')
  const goReceive = () => setView('receive')
  const goLanding = () => setView('landing')

  return (
    <div className="flex min-h-screen flex-col text-gray-100">
      <Navbar onSend={goSend} onReceive={goReceive} />

      <main className="flex-1">
        {view === 'landing' && (
          <>
            <HeroSection onSend={goSend} onReceive={goReceive} />
            <ModeSelector onSelect={(mode) => setView(mode)} />
          </>
        )}

        {view === 'send' && <SendPanel onBack={goLanding} />}

        {view === 'receive' && <ReceivePanel onBack={goLanding} />}
      </main>

      <Footer onSend={goSend} onReceive={goReceive} />
    </div>
  )
}

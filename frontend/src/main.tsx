import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

// Reveals start hidden; gate that on JS so a no-JS render shows everything.
if (typeof document !== 'undefined') document.documentElement.classList.add('js')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

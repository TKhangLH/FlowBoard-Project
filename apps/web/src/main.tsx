// Anti-flash: áp dụng theme trước khi React render để tránh nháy sai màu
;(function () {
  const saved = localStorage.getItem('fb-theme')
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const theme = saved ?? (prefersDark ? 'dark' : 'light')
  // Dùng class 'light' trên <html>; mặc định là dark (không cần class)
  if (theme === 'light') {
    document.documentElement.classList.add('light')
  }
})()

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

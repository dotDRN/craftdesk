import { useState, useEffect } from 'react'
import './App.css'

function App() {
  const [message, setMessage] = useState<string>("Loading...")

  useEffect(() => {
    fetch('http://localhost:8000/api/hello')
      .then(res => res.json())
      .then(data => setMessage(data.message))
      .catch(err => setMessage("Error connecting to backend: " + err.message))
  }, [])

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 text-gray-900 font-sans">
      <div className="p-8 max-w-md w-full bg-white shadow rounded-xl">
        <h1 className="text-2xl font-bold mb-4">Local AI Writing Studio</h1>
        <p className="text-lg">Backend Status: <span className="font-semibold text-blue-600">{message}</span></p>
      </div>
    </div>
  )
}

export default App

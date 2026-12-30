import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import '@fontsource/silkscreen/400.css'
import '@fontsource/silkscreen/700.css'
import './index.css'
import './studio.css'

createRoot(document.getElementById("root")!).render(<App />);

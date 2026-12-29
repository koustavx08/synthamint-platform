import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import '@fontsource-variable/source-serif-4/standard.css'
import '@fontsource-variable/source-serif-4/standard-italic.css'
import '@fontsource-variable/figtree'
import './index.css'
import './studio.css'

createRoot(document.getElementById("root")!).render(<App />);

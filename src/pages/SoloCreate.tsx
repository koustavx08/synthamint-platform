import { useLocation } from 'react-router-dom';
import ImageGenerator from '@/components/ImageGenerator';

export default function SoloCreate() {
  const { state } = useLocation();
  return (
    <main className="wrap studio" id="content">
      <h1>Solo Create</h1>
      <p>Describe a scene, then review the illustration before you decide to mint.</p>
      <ImageGenerator initialPrompt={typeof state?.prompt === 'string' ? state.prompt : ''} />
    </main>
  );
}

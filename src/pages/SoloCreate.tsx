import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ImageGenerator from '@/components/ImageGenerator';

export default function SoloCreate() {
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [drawNow] = useState(state?.draw === true);
  // Forget the request so a reload does not draw again.
  useEffect(() => {
    if (state?.draw) navigate(pathname, { replace: true, state: { prompt: state.prompt } });
  }, [state, pathname, navigate]);
  return (
    <main className="wrap studio" id="content" data-title="solo.art">
      <h1>Solo Create</h1>
      <p>Describe a scene, then review the illustration before you decide to mint.</p>
      <ImageGenerator drawNow={drawNow} initialPrompt={typeof state?.prompt === 'string' ? state.prompt : ''} />
    </main>
  );
}

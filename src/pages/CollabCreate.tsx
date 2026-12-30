import CollabMode from '@/components/CollabMode';

export default function CollabCreate() {
  return (
    <main className="wrap studio" id="content" data-title="together">
      <h1>Collab Create</h1>
      <p>Blend two prompts into one artwork. Both artists review the result.</p>
      <CollabMode />
    </main>
  );
}

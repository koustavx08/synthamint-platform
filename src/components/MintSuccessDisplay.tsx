import { CheckCircle } from 'lucide-react';

export default function MintSuccessDisplay() {
  return (
    <section className="mint-review" role="status">
      <CheckCircle size={30} />
      <h2>Artwork minted</h2>
      <p>Your NFT is now in your wallet on Avalanche Fuji.</p>
      <button className="action" onClick={() => window.location.reload()}>
        Create another illustration
      </button>
    </section>
  );
}

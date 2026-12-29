import { useMintPriceLabel } from '@/services/fuji';

import { useState } from 'react';
import NFTMetadataForm from './NFTMetadataForm';
import { usePinataConfig } from '@/hooks/usePinataConfig';
import { rustStorage } from '@/services/rustApi';
import { useNFTMinting } from '@/hooks/useNFTMinting';
import IPFSConfigModal from './IPFSConfigModal';
import MintSuccessDisplay from './MintSuccessDisplay';
import TransactionHash from './TransactionHash';

interface NFTMinterProps {
  imageUrl: string;
  prompt: string;
}

const NFTMinter = ({ imageUrl, prompt }: NFTMinterProps) => {
  const price = useMintPriceLabel();
  const [nftName, setNftName] = useState('');
  const [nftDescription, setNftDescription] = useState('');
  const [showConfigModal, setShowConfigModal] = useState(false);

  const { pinataApiKey, pinataSecretKey, hasCredentials, saveConfig } = usePinataConfig();

  const { mintNFT, isLoading, isUploading, isPending, isSuccess, hash } = useNFTMinting({
    imageUrl,
    prompt,
    pinataApiKey,
    pinataSecretKey,
    nftName,
    nftDescription,
    onConfigRequired: () => setShowConfigModal(true),
  });

  if (isSuccess) {
    return <MintSuccessDisplay />;
  }

  return (
    <>
      <section className="mint-review">
        <h2>Mint on Fuji</h2>
        {!rustStorage && (
          <button className="text-action" onClick={() => setShowConfigModal(true)}>
            {hasCredentials ? 'Update' : 'Configure'} IPFS
          </button>
        )}
        <NFTMetadataForm
          nftName={nftName}
          nftDescription={nftDescription}
          onNameChange={setNftName}
          onDescriptionChange={setNftDescription}
        />
        <p>
          This publishes the artwork, prompt and details to IPFS before the wallet opens. Cancelling in
          your wallet leaves them public.
        </p>
        <button onClick={mintNFT} disabled={isLoading || !hasCredentials} className="action">
          {isPending
            ? 'Check your wallet…'
            : isUploading
              ? 'Preparing mint…'
              : isLoading
                ? 'Confirming…'
                : 'Publish and mint · ' + price}
        </button>
        {hash && <TransactionHash hash={hash} />}
      </section>
      <IPFSConfigModal
        isOpen={showConfigModal}
        onClose={() => setShowConfigModal(false)}
        onSave={saveConfig}
        initialApiKey={pinataApiKey}
        initialSecretKey={pinataSecretKey}
      />
    </>
  );
};

export default NFTMinter;

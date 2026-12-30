import { Input } from '@/components/ui/input';

interface NFTMetadataFormProps {
  nftName: string;
  nftDescription: string;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
}

const NFTMetadataForm = ({
  nftName,
  nftDescription,
  onNameChange,
  onDescriptionChange,
}: NFTMetadataFormProps) => {
  return (
    <div className="space-y-3">
      <Input
        aria-label="NFT Name (optional)"
        placeholder="NFT Name (optional)"
        value={nftName}
        onChange={(e) => onNameChange(e.target.value)}
        className=""
      />
      <Input
        aria-label="NFT Description (optional)"
        placeholder="NFT Description (optional)"
        value={nftDescription}
        onChange={(e) => onDescriptionChange(e.target.value)}
        className=""
      />
    </div>
  );
};

export default NFTMetadataForm;

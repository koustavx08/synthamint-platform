import { useState, useEffect } from 'react';
import { useAccount, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { parseEther } from 'viem';
import { useToast } from '@/hooks/use-toast';
import { NFT_CONTRACT_ADDRESS, NFT_CONTRACT_ABI } from '@/config/contract';
import { avalancheFuji } from 'viem/chains';
import { uploadToIPFS } from '@/utils/ipfsUtils';
import { rustStorage } from '@/services/rustApi';


interface UseNFTMintingProps {
  imageUrl: string;
  prompt: string;
  pinataApiKey: string;
  pinataSecretKey: string;
  nftName: string;
  nftDescription: string;
  onConfigRequired: () => void;
  extraMetadata?: Record<string, any>;
}

export const useNFTMinting = ({
  imageUrl,
  prompt,
  pinataApiKey,
  pinataSecretKey,
  nftName,
  nftDescription,
  onConfigRequired,
  extraMetadata = {},
}: UseNFTMintingProps) => {
  const [isUploading, setIsUploading] = useState(false);
  
  const { address } = useAccount();
  const { toast } = useToast();

  const { writeContract, data: hash, isPending, error: writeError } = useWriteContract();
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({
    hash,
  });

  // Add useEffect to monitor transaction states
  useEffect(() => {
    if (hash) {
      console.log('Transaction hash received:', hash);
      toast({
        title: "Transaction Submitted",
        description: "Your NFT minting transaction has been submitted to the blockchain.",
      });
    }
  }, [hash, toast]);

  useEffect(() => {
    if (isSuccess) {
      console.log('Transaction confirmed successfully');
      toast({
        title: "NFT Minted Successfully!",
        description: "Your NFT has been minted successfully.",
      });
    }
  }, [isSuccess, toast]);

  useEffect(() => {
    if (writeError) {
      console.error('Write contract error detected:', writeError);
    }
  }, [writeError]);

  const uploadToIPFSReal = async () => {
    if (!rustStorage && (!pinataApiKey || !pinataSecretKey)) {
      toast({
        title: "Configuration Required",
        description: "Please configure your Pinata API credentials first.",
        variant: "destructive",
      });
      onConfigRequired();
      throw new Error('API credentials not configured');
    }

    setIsUploading(true);
    console.log('Uploading to IPFS via Pinata...');

    try {

      const metadata = {
        name: nftName || 'AI Generated NFT',
        description: nftDescription || `AI generated image from prompt: "${prompt}"`,
        attributes: [
          {
            trait_type: 'Generation Method',
            value: 'AI Generated'
          },
          {
            trait_type: 'Prompt',
            value: prompt
          },
          ...(extraMetadata?.type ? [{ trait_type: 'Type', value: extraMetadata.type }] : [])
        ],
        ...extraMetadata,
      };

      const { metadataHash } = await uploadToIPFS(imageUrl, metadata, pinataApiKey, pinataSecretKey);
      
      toast({
        title: "Success!",
        description: "Image and metadata uploaded to IPFS",
      });

      return `ipfs://${metadataHash}`;
    } catch (error) {
      console.error('Error uploading to IPFS:', error);
      toast({
        title: "Upload Failed",
        description: error instanceof Error ? error.message : "Failed to upload to IPFS",
        variant: "destructive",
      });
      throw error;
    } finally {
      setIsUploading(false);
    }
  };

  const mintNFT = async () => {
    if (!address) {
      toast({
        title: "Error",
        description: "Please connect your wallet",
        variant: "destructive",
      });
      return;
    }

    try {
      console.log('Starting minting process...');
      const tokenURI = await uploadToIPFSReal();
      console.log('IPFS upload completed, token URI:', tokenURI);
      
      console.log('Initiating smart contract transaction...');
      console.log('Contract address:', NFT_CONTRACT_ADDRESS);
      console.log('User address:', address);
      console.log('Prompt:', prompt);
      console.log('Token URI:', tokenURI);
      
      writeContract({
        address: NFT_CONTRACT_ADDRESS as `0x${string}`,
        abi: NFT_CONTRACT_ABI,
        functionName: 'mintNFT',
        args: [address, prompt, tokenURI],
        value: parseEther('0.01'),
        chain: avalancheFuji,
        account: address,
      });
      
      console.log('Contract write initiated successfully');
      
      if (writeError) {
        console.error('Write contract error:', writeError);
        toast({
          title: "Transaction Error",
          description: `Transaction failed: ${writeError.message}`,
          variant: "destructive",
        });
      }
      
    } catch (error) {
      console.error('Error in mintNFT process:', error);
      if (error instanceof Error && !error.message.includes('API credentials')) {
        toast({
          title: "Error",
          description: `Failed to mint NFT: ${error.message}`,
          variant: "destructive",
        });
      }
    }
  };

  const isLoading = isPending || isConfirming || isUploading;

  return {
    mintNFT,
    isLoading,
    isUploading,
    isPending,
    isConfirming,
    isSuccess,
    hash,
  };
};

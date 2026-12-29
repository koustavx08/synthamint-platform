import type { RustSessions } from '@/services/rustSessions';
import { useMintPriceLabel } from '@/services/fuji';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAccount, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { fuji, mintPrice, requireFuji } from '@/services/fuji';
import { Loader, Users, ExternalLink } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { NFT_CONTRACT_ADDRESS, NFT_CONTRACT_ABI } from '../config/contract';
import { avalancheFuji } from 'viem/chains';
import { uploadToIPFS, PINATA_GATEWAY } from '../utils/ipfsUtils';
import { collabSocket } from '../services/collabSocket';
import { rustStorage } from '../services/rustApi';

interface CollabNFTMinterProps {
  imageUrl: string;
  hostPrompt: string;
  guestPrompt: string;
  hostAddress: string;
  guestAddress: string;
  sessionId?: string;
  rustClient?: RustSessions;
  blendingStrategy?: string;
}

const CollabNFTMinter = ({ 
  imageUrl, 
  hostPrompt, 
  guestPrompt, 
  hostAddress, 
  guestAddress,
  sessionId, rustClient,
  blendingStrategy = 'fusion'
}: CollabNFTMinterProps) => {
  const price = useMintPriceLabel();
  const [retry, setRetry] = useState(false);
  const [nftName, setNftName] = useState('');
  const [nftDescription, setNftDescription] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [pinataApiKey, setPinataApiKey] = useState('');
  const [pinataSecretKey, setPinataSecretKey] = useState('');
  
  const { chainId, address } = useAccount();
  const { toast } = useToast();

  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const { isLoading: isConfirming, data: receipt } = useWaitForTransactionReceipt({
    hash, chainId: avalancheFuji.id,
  });
  const isSuccess = receipt?.status === 'success';

  useEffect(() => {
    if (rustStorage) return;
    // Load saved API keys from localStorage
    const savedApiKey = localStorage.getItem('pinata_api_key');
    const savedSecretKey = localStorage.getItem('pinata_secret_key');
    if (savedApiKey) setPinataApiKey(savedApiKey);
    if (savedSecretKey) setPinataSecretKey(savedSecretKey);
  }, []);

  useEffect(() => {
    // Complete the session when minting is successful
    if (isSuccess && hash && sessionId) {
      if (rustClient) {
        void rustClient.confirm(hash).catch(() => setRetry(true));
      } else collabSocket.completeSession(sessionId, hash);
    }
  }, [isSuccess, hash, sessionId, rustClient]);

  const uploadCollabMetadata = async () => {
    if (!rustStorage && (!pinataApiKey || !pinataSecretKey)) {
      toast({
        title: "Configuration Required",
        description: "Please configure your Pinata API credentials first.",
        variant: "destructive",
      });
      throw new Error('API credentials not configured');
    }

    setIsUploading(true);
    console.log('Uploading collaborative NFT to IPFS...');

    try {
      const metadata = {
        name: nftName || 'Collaborative AI NFT',
        description: nftDescription || `Collaborative AI generated artwork created by two artists using ${blendingStrategy} blending strategy`,
        attributes: [
          {
            trait_type: 'Generation Method',
            value: 'Collaborative AI'
          },
          {
            trait_type: 'Blending Strategy',
            value: blendingStrategy
          },
          {
            trait_type: 'Host Prompt',
            value: hostPrompt
          },
          {
            trait_type: 'Guest Prompt',
            value: guestPrompt
          },
          {
            trait_type: 'Host Artist',
            value: hostAddress
          },
          {
            trait_type: 'Guest Artist',
            value: guestAddress
          },
          {
            trait_type: 'Collaboration Type',
            value: 'Dual Ownership'
          },
          {
            trait_type: 'Creation Date',
            value: new Date().toISOString()
          }
        ]
      };

      if (rustClient) return (await rustClient.pin(metadata.name, metadata.description)).uri;
      const { metadataHash } = await uploadToIPFS(imageUrl, metadata, pinataApiKey, pinataSecretKey);
      
      toast({
        title: "Success!",
        description: "Collaborative NFT metadata uploaded to IPFS",
      });

      return PINATA_GATEWAY + metadataHash;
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

  const mintCollabNFT = async () => {
    if (!address) {
      toast({
        title: "Error",
        description: "Please connect your wallet",
        variant: "destructive",
      });
      return;
    }

    try {
      requireFuji(chainId);
      const tokenURI = await uploadCollabMetadata();
      setIsUploading(true);
      
      // Call the mintCollaborativeNFT function with both addresses and prompts
      const {request} = await fuji.simulateContract({
        address: NFT_CONTRACT_ADDRESS as `0x${string}`,
        abi: NFT_CONTRACT_ABI,
        functionName: 'mintCollaborativeNFT',
        args: [hostAddress as `0x${string}`, guestAddress as `0x${string}`, hostPrompt, guestPrompt, tokenURI],
        value: await mintPrice(chainId),
        account: address,
      });
      await writeContractAsync({...request, chain: avalancheFuji});
    } catch (error) {

      if (error instanceof Error && !error.message.includes('API credentials')) {
        toast({
          title: "Error",
          description: "Failed to mint collaborative NFT",
          variant: "destructive",
        });
      }
    } finally {
      setIsUploading(false);
    }
  };

  const isLoading = isPending || isConfirming || isUploading;
  const hasCredentials = rustStorage || (pinataApiKey && pinataSecretKey);

  if (isSuccess) {
    return (
      <div className="text-center py-6">
        <div className="bg-green-500/20 border border-green-500/30 rounded-lg p-4 mb-4">
          <h4 className="text-green-400 font-semibold">Collaborative NFT minted</h4>
          <p className="text-green-300 text-sm mt-1">
            Both artists are credited in the metadata.
          </p>
          {retry && rustClient && hash && (
            <Button onClick={() => {
              setRetry(false);
              void rustClient.confirm(hash).catch(() => setRetry(true));
            }}>Retry session confirmation without minting again</Button>
          )}
          {hash && (
            <div className="mt-3 flex items-center justify-center space-x-2">
              <a 
                href={`https://testnet.snowtrace.io/tx/${hash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center text-green-400 hover:text-green-300 text-sm"
              >
                <ExternalLink className="w-4 h-4 mr-1" />
                View on Snowtrace
              </a>
            </div>
          )}
        </div>
        <Button
          onClick={() => window.location.reload()}
          className="action"
        >
          Create Another Collab
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-center space-x-2 mb-4">
        <Users className="w-5 h-5 text-primary" />
        <h3 className="text-lg font-semibold text-white">Mint Collaborative NFT</h3>
      </div>

      {!hasCredentials && (
        <div className="bg-yellow-500/20 border border-yellow-500/30 rounded-lg p-3">
          <p className="text-yellow-300 text-sm">
            Configure your Pinata API credentials in the main NFT section first
          </p>
        </div>
      )}

      <div className="space-y-3">
        <Input
          aria-label="Collaborative NFT Name (optional)" placeholder="Collaborative NFT Name (optional)"
          value={nftName}
          onChange={(e) => setNftName(e.target.value)}
          className="bg-slate-700/50 border-slate-600 text-white placeholder-gray-400"
        />
        <Input
          aria-label="Collaborative NFT Description (optional)" placeholder="Collaborative NFT Description (optional)"
          value={nftDescription}
          onChange={(e) => setNftDescription(e.target.value)}
          className="bg-slate-700/50 border-slate-600 text-white placeholder-gray-400"
        />
      </div>

      <div className="text-sm">
        <p className="text-gray-300 mb-2"><strong>Collaboration Details:</strong></p>
        <p className="text-muted-foreground">Host: {hostAddress.slice(0, 6)}...{hostAddress.slice(-4)}</p>
        <p className="text-muted-foreground">Guest: {guestAddress.slice(0, 6)}...{guestAddress.slice(-4)}</p>
        <p className="text-muted-foreground mt-2">Both artists will be credited in the NFT metadata</p>
      </div>

      <p>This publishes the artwork, both prompts and artist addresses to IPFS before the wallet opens. Cancelling in your wallet leaves them public.</p>
      <Button
        onClick={mintCollabNFT}
        disabled={isLoading || !hasCredentials}
        className="action"
      >
        {isLoading ? (
          <>
            <Loader className="w-4 h-4 mr-2 animate-spin" />
            {isPending ? 'Check your wallet…' : isUploading ? 'Preparing mint…' : 'Minting...'}
          </>
        ) : (
          <>
            <Users className="w-4 h-4 mr-2" />
            Publish and mint · {price}
          </>
        )}
      </Button>

      {hash && (
        <div className="text-center">
          <p className="text-sm text-muted-foreground">
            Transaction Hash: 
            <a 
              href={`https://testnet.snowtrace.io/tx/${hash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-400 hover:text-blue-300 ml-1"
            >
              {hash.slice(0, 10)}...{hash.slice(-8)}
            </a>
          </p>
        </div>
      )}
    </div>
  );
};

export default CollabNFTMinter;

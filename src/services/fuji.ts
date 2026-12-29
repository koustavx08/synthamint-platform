import { createPublicClient, formatEther, getAddress, http, keccak256 } from 'viem';
import { avalancheFuji } from 'viem/chains';
import { NFT_CONTRACT_ABI, NFT_CONTRACT_ADDRESS } from '@/config/contract';
import { useQuery } from '@tanstack/react-query';

export const rustFuji = import.meta.env.VITE_RUST_FUJI === 'true';
const contract = '0x75123e5ff2efb0eca8b8dabe532c0f4844bba439';
const codeHash = '0xecbbdafac2ab2e3ee62cded34abc10b7a4e86b18c3c42833e2f5d17837dd4bf9';
export const fuji = createPublicClient({ chain: avalancheFuji, transport: http() });

export function requireFuji(chainId?: number) {
  if (chainId !== avalancheFuji.id || NFT_CONTRACT_ADDRESS.toLowerCase() !== contract) {
    throw new Error('Connect to the verified Avalanche Fuji deployment.');
  }
}

export async function mintPrice(chainId?: number) {
  requireFuji(chainId);
  const address = getAddress(contract);
  const [network, code, price] = await Promise.all([
    fuji.getChainId(), fuji.getCode({address}),
    fuji.readContract({ authorizationList: undefined, address, abi: NFT_CONTRACT_ABI, functionName: 'mintPrice' }),
  ]);
  requireFuji(network);
  if (!code || keccak256(code) !== codeHash) throw new Error('Unverified contract code.');
  if (rustFuji) {
    const response = await fetch('/api/v1/fuji/price', {
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error('Price verification unavailable.');
    const quote = await response.json();
    if (quote.chainId !== chainId || quote.address !== contract || quote.codeHash !== codeHash ||
        quote.priceWei !== price.toString()) throw new Error('Price verification failed. Retry before signing.');
  }
  return price;
}

export function useMintPriceLabel() {
  const query = useQuery({queryKey:['fuji', 'mintPrice'], queryFn: () => mintPrice(avalancheFuji.id),
    staleTime: 30000, retry: 1});
  return query.data === undefined ? 'Check price in wallet' : formatEther(query.data) + ' AVAX';
}

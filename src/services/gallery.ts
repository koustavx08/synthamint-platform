import { getAddress } from 'viem';
import { z } from 'zod';
import { NFT_CONTRACT_ABI, NFT_CONTRACT_ADDRESS } from '@/config/contract';
import { fuji, mintPrice } from './fuji';
import { PINATA_GATEWAY } from '@/utils/ipfsUtils';

const entries = z.array(z.object({
  tokenId: z.string().regex(/^[1-9][0-9]{0,18}$/),
  uri: z.string().max(165),
})).max(100);
type Entry = z.infer<typeof entries>[number];
export interface Comic {
  tokenId: string;
  name: string;
  description: string;
  story: string;
  image: string;
}

function gateway(uri: unknown) {
  const match = typeof uri === 'string' &&
    /^(ipfs:\/\/|https:\/\/gateway\.pinata\.cloud\/ipfs\/)(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,127})$/.exec(uri);
  if (!match) throw new Error('Invalid IPFS URI');
  return (match[1] === 'ipfs://' ? 'https://ipfs.io/ipfs/' : PINATA_GATEWAY) + match[2];
}

async function json(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
  });
  if (!response.ok || !response.body) throw new Error('Gallery data unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.length;
    if (size > 256 * 1024) {
      await reader.cancel();
      throw new Error('Oversized metadata');
    }
    text += decoder.decode(value, {stream:true});
  }
}

async function comic(entry: Entry, signal: AbortSignal): Promise<Comic | null> {
  const meta = await json(gateway(entry.uri), signal);
  if (meta.type !== 'ComicNFT' && !(Array.isArray(meta.attributes) &&
    meta.attributes.some((a: unknown) => z.object({trait_type:z.literal('Type'),value:z.literal('ComicNFT')}).safeParse(a).success))) {
    return null;
  }
  return {
    tokenId: entry.tokenId,
    name: typeof meta.name === 'string' ? meta.name : 'Comic NFT #' + entry.tokenId,
    description: typeof meta.description === 'string' ? meta.description : 'AI-generated comic NFT',
    story: typeof meta.story === 'string' ? meta.story : 'No story available',
    image: gateway(meta.image),
  };
}

export async function loadGallery(signal: AbortSignal) {
  const indexed = import.meta.env.VITE_RUST_INDEX === 'true';
  const deployment = {
    address:getAddress(NFT_CONTRACT_ADDRESS), abi:NFT_CONTRACT_ABI, authorizationList:undefined,
  };
  const list: Entry[] = [];
  if (indexed) {
    list.push(...entries.parse(await json('/api/v1/fuji/gallery', signal)));
  } else {
    // This verified deployment starts at 1 and has no tokenByIndex.
    await mintPrice(fuji.chain.id);
    const total = await fuji.readContract({...deployment, functionName:'totalSupply'});
    for (let id=total; id>0n && list.length<100; id--) list.push({tokenId:String(id),uri:''});
  }
  const comics: Comic[] = [];
  for (let i=0; i<list.length; i+=6) {
    signal.throwIfAborted();
    const batch = await Promise.allSettled(list.slice(i,i+6).map(async entry => {
      const uri = indexed ? entry.uri : await fuji.readContract({
        ...deployment, functionName:'tokenURI', args:[BigInt(entry.tokenId)],
      });
      return comic({...entry,uri},signal);
    }));
    for (const item of batch) if (item.status === 'fulfilled' && item.value) comics.push(item.value);
  }
  return comics;
}

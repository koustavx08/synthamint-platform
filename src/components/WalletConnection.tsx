import { useState } from 'react';
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';
import { avalancheFuji } from 'viem/chains';
import { Wallet, LogOut } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export default function WalletConnection({ label: custom }: { label?: string }) {
  const { address, chainId } = useAccount();
  const { connect, connectors, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, error: switchError } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const label = address ? address.slice(0, 6) + '…' + address.slice(-4) : custom || 'Connect Wallet';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="wallet-trigger" aria-label={label}>
        <Wallet size={18} aria-hidden />
        {address || custom ? (
          label
        ) : (
          <>
            Connect<span> Wallet</span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="wallet-options">
        {address ? (
          <>
            <strong>
              {chainId === avalancheFuji.id ? 'Avalanche Fuji' : 'Switch networks to mint'}
            </strong>
            <p>{address}</p>
            {chainId !== avalancheFuji.id && (
              <button onClick={() => switchChain({ chainId: avalancheFuji.id })}>Switch to Fuji</button>
            )}
            {switchError && <p role="alert">Check your wallet and retry the switch.</p>}
            <button
              onClick={() => {
                disconnect();
                setOpen(false);
              }}
            >
              <LogOut size={16} /> Disconnect
            </button>
          </>
        ) : (
          <>
            <strong>Choose your wallet</strong>
            <p>Connect to collaborate or mint. You can make art and comics without connecting.</p>
            {connectors.map((connector) => (
              <button
                key={connector.uid}
                disabled={isPending}
                onClick={() => connect({ connector }, { onSuccess: () => setOpen(false) })}
              >
                {connector.name}
              </button>
            ))}
            {isPending && <p role="status">Continue in your wallet.</p>}
            {!connectors.length && <p>Install a compatible browser wallet and reload.</p>}
            {error && <p role="alert">Connection cancelled or unavailable. Please try again.</p>}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

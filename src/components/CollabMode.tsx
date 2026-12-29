import sky from '@/assets/sky.webp';
import { rustStorage } from '@/services/rustApi';
import { rustFuji } from '@/services/fuji';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { useAccount } from 'wagmi';
import { Info, AlertCircle, Copy, Users, Loader, Check, X, Palette, Sparkles } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import WalletConnection from './WalletConnection';
import { collabSocket, CollabSession } from '../services/collabSocket';
import { aiImageService } from '@/services/aiImageService';
import CollabNFTMinter from './CollabNFTMinter';
import { useRustTransport, type Strategy } from '@/services/rustSessions';
import { useRustSession } from '@/hooks/useRustSession';

const CollabMode = () => {
  const { address } = useAccount();
  return <CollabPanel key={useRustTransport ? address : 'legacy'} />;
};

const CollabPanel = () => {
  const { address } = useAccount();
  const rust = useRustSession(useRustTransport ? address : undefined);
  const [legacyMode, setMode] = useState<'menu' | 'host' | 'guest'>('menu');
  const [legacySession, setSession] = useState<CollabSession | null>(null);
  const [legacyLink, setSessionLink] = useState('');
  const [joinSessionId, setJoinSessionId] = useState(useRustTransport ? rust.invite : '');
  const [legacyPrompt, setMyPrompt] = useState('');
  const [legacyConnecting, setIsConnecting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  
  // Enhanced collaboration options
  const [legacyStrategy, setBlendingStrategy] = useState<Strategy>('fusion');
  const [legacyWeight, setPromptWeight] = useState([50]);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  
  const mode = useRustTransport ? rust.mode : legacyMode;
  const session = useRustTransport ? rust.session : legacySession;
  const sessionLink = useRustTransport ? rust.link : legacyLink;
  const myPrompt = useRustTransport ? rust.prompt : legacyPrompt;
  const blendingStrategy = useRustTransport ? rust.strategy : legacyStrategy;
  const promptWeight = useRustTransport ? rust.weight : legacyWeight;
  const isConnecting = useRustTransport ? rust.joining : legacyConnecting;
  const { toast } = useToast();


  useEffect(() => {
    if (useRustTransport) return;
    if (address) {
      initializeSocket();
    }
    
    // Check for collaboration session ID in URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    const collabId = urlParams.get('collab');
    if (collabId && collabId.trim() !== '') {
      setJoinSessionId(collabId);
      // Auto-join after socket initializes
      setTimeout(() => {
        if (address && collabId) {
          joinSession(collabId);
        }
      }, 1000);
    }
    
    return () => {
      collabSocket.disconnect();
    };
  }, [address]);

  useEffect(() => {
    if (useRustTransport) return;
    collabSocket.onSessionUpdate((updatedSession) => {
      setSession(updatedSession);
      
      if (updatedSession.status === 'generating') {
        generateCollabImage(updatedSession);
      }
      
      // Sync blending options from other user
      if (updatedSession.blendingStrategy && updatedSession.blendingStrategy !== blendingStrategy) {
        setBlendingStrategy(updatedSession.blendingStrategy);
      }
      if (updatedSession.promptWeights && JSON.stringify(updatedSession.promptWeights) !== JSON.stringify(promptWeight)) {
        setPromptWeight([updatedSession.promptWeights[0] * 100]);
      }
    });
  }, []);

  const initializeSocket = async () => {
    // Check if socket URL is configured using the same logic as collabSocket service
    const socketUrlProd = import.meta.env.VITE_SOCKET_URL_PRODUCTION;
    const socketUrlDev = import.meta.env.VITE_SOCKET_URL_DEVELOPMENT;
    const nodeEnv = import.meta.env.NODE_ENV || import.meta.env.MODE;
    const socketUrl = nodeEnv === 'production' ? socketUrlProd : socketUrlDev || import.meta.env.VITE_SOCKET_URL || '';
    
    if (!socketUrl || socketUrl.trim() === '' || socketUrl.includes('your-socket') || socketUrl.includes('your-production')) {
      // Socket not configured - collaboration is disabled
      setSocketError('Collaboration server not configured');
      return;
    }

    try {
      setIsConnecting(true);
      setSocketError(null);
      setIsDemoMode(false);
      
      console.log('Initializing socket connection...');
      await collabSocket.connect();
      
      toast({
        title: "Connected",
        description: "Ready for real-time collaboration!",
      });
    } catch (error) {
      console.error('Socket connection failed:', error);
      
      // Check if it's a configuration issue
      if (error?.message?.includes('not configured')) {
        setSocketError('Collaboration server not configured');
        setIsDemoMode(false);
      } else {
        // It's a connection issue - the service will fall back to mock mode
        setSocketError(`Connection failed: ${error?.message || 'Unknown error'}`);
        setIsDemoMode(true);
        toast({
          title: "Connection Failed",
          description: "Cannot connect to collaboration server. Please check if the server is running.",
          variant: "destructive",
        });
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const createSession = async () => {
    if (useRustTransport) return rust.enter();
    if (!address) return;
    
    try {
      setIsConnecting(true);
      const sessionId = await collabSocket.createSession(address);
      const link = `${window.location.origin}?collab=${sessionId}`;
      setSessionLink(link);
      setMode('host');
      setSession({
        id: sessionId,
        host: address,
        status: 'waiting'
      });
      
      toast({
        title: "Session Created!",
        description: "Share the link with your collaborator",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to create session",
        variant: "destructive",
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const joinSession = async (sessionId?: string) => {
    const targetSessionId = sessionId || joinSessionId.trim();
    if (!address || !targetSessionId) return;
    if (useRustTransport) return rust.enter(targetSessionId);
    
    try {
      setIsConnecting(true);
      const sessionData = await collabSocket.joinSession(targetSessionId, address);
      setSession(sessionData);
      setMode('guest');
      
      toast({
        title: "Joined Session!",
        description: "Connected with your collaborator",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to join session",
        variant: "destructive",
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const updatePrompt = (prompt: string) => {
    if (useRustTransport) return rust.editPrompt(prompt);
    setMyPrompt(prompt);
    if (session) {
      collabSocket.updatePrompt(session.id, prompt, mode === 'host');
    }
  };

  const updateBlendingOptions = (strategy: Strategy, weights?: number[]) => {
    if (useRustTransport) return rust.editBlend(strategy, weights ?? [0.5, 0.5]);
    setBlendingStrategy(strategy);
    if (weights) setPromptWeight(weights);
    if (session) {
      collabSocket.updateBlendingStrategy(session.id, strategy, weights);
    }
  };

  const generateCollabImage = async (sessionData: CollabSession) => {
    if (useRustTransport) return rust.submit({type:'generate'});
    if (!sessionData.hostPrompt || !sessionData.guestPrompt) return;
    
    setIsGenerating(true);
    
    try {
      // Calculate weights based on slider (convert 0-100 to weights that sum to 1)
      const hostWeight = promptWeight[0] / 100;
      const guestWeight = 1 - hostWeight;
      
      // Use enhanced collaborative image generation
      const result = await aiImageService.generateCollaborativeImage(
        sessionData.hostPrompt,
        sessionData.guestPrompt,
        {
          blendingStrategy,
          weights: [hostWeight, guestWeight],
          style: "vivid",
          quality: "hd",
          size: "1024x1024"
        }
      );
      
      // Update session with generated image
      const updatedSession = {
        ...sessionData,
        generatedImage: result.url,
        status: 'approving' as const
      };
      setSession(updatedSession);
      
      toast({
        title: "Collaborative Masterpiece Created! ✨",
        description: `Prompts blended using ${blendingStrategy} strategy with ${Math.round(hostWeight * 100)}%/${Math.round(guestWeight * 100)}% weighting`,
      });
    } catch (error) {
      console.error('Error generating collaborative image:', error);
      toast({
        title: "Generation Failed",
        description: error instanceof Error ? error.message : "Failed to generate collaborative image",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApproval = (approved: boolean) => {
    if (useRustTransport) return rust.submit({type:'approval', approved});
    if (!session) return;
    
    collabSocket.updateApproval(session.id, approved, mode === 'host');
    
    const updatedSession = {
      ...session,
      [mode === 'host' ? 'hostApproved' : 'guestApproved']: approved
    };
    setSession(updatedSession);
  };

  const copySessionLink = () => {
    navigator.clipboard.writeText(sessionLink);
    toast({
      title: "Copied!",
      description: "Session link copied to clipboard",
    });
  };

  const isHost = mode === 'host';
  const canGenerate = session?.hostPrompt && session?.guestPrompt && 
                     session.status === 'prompting';
  const hostMint = useRustTransport && session?.status === 'minting' && !rust.preview &&
    rustFuji && rustStorage && mode === 'host' && !!rust.client;
  const bothApproved = session?.hostApproved && session?.guestApproved;

  if (!address) {
    return <section className="workbench invitation">
      <div>
        <h2>{joinSessionId ? 'Join your collaborator' : 'Make something together'}</h2>
        <ol>
          <li>Connect a wallet to identify yourself.</li>
          <li>Share an invitation or join an existing session.</li>
          <li>Write a prompt each and choose a blend.</li>
        </ol>
        <WalletConnection label="Connect to collaborate"/>
        <p>Connecting doesn’t send a transaction.</p>
      </div>
      <figure className="preview"><img src={sky} alt="A painted whale soaring into the sunset"/>
        <figcaption>Example · Whale + sunset sky</figcaption></figure>
    </section>;
  }

  if (mode === 'menu') {
    return (
      <section className="session-start">
        <h2>Share a canvas</h2>
        <div className="space-y-6">
          {useRustTransport && (
            <p className="text-sm text-muted-foreground">
              Sign a message to verify your wallet. This won't send a transaction.
            </p>
          )}
          {useRustTransport && rust.error && <p role="alert">{rust.error}</p>}
          {isDemoMode && <p className="flex gap-3"><Info size={20} />Demo mode simulates real-time sync.</p>}
          {joinSessionId.trim() && <p>Collaboration invitation for <code>{joinSessionId}</code></p>}
          {socketError && <p role="alert" className="flex gap-3">
            <AlertCircle size={20} />Collaboration is unavailable. Check the session service and try again.
          </p>}
          <Button
            onClick={createSession}
            disabled={isConnecting || !!socketError}
            size="lg"
            className="action w-full"
          >
            {isConnecting ? (
              <>
                <Loader className="w-5 h-5 mr-3 animate-spin" />
                Connecting...
              </>
            ) : socketError ? (
              <>
                <Users className="w-5 h-5 mr-3" />
                Collaboration Unavailable
              </>
            ) : (
              <>
                <Users className="w-5 h-5 mr-3" />
                {isDemoMode ? 'Start Demo Collaboration' : 'Start New Collaboration'}
              </>
            )}
          </Button>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-background px-3 text-muted-foreground font-medium">Or join existing</span>
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-semibold text-foreground">
              Session ID
            </label>
            <Input
              aria-label="Session ID"
              placeholder="Enter session ID to join collaboration"
              value={joinSessionId}
              onChange={(e) => setJoinSessionId(e.target.value)}
              className="border-border focus:border-ring focus:ring-ring"
              disabled={!!socketError}
            />
            <Button
              onClick={() => joinSession()}
              disabled={isConnecting || !joinSessionId.trim() || !!socketError}
              variant="outline"
              size="lg"
              className="action secondary w-full"
            >
              Join Collaboration
            </Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8 session-active">
      {useRustTransport && (
        <div className="p-4 rounded-xl bg-card text-sm text-foreground">
          <p role="status">{rust.status === 'online' ? 'Live session' : 'Reconnecting…'} · {rust.preview
            ? 'Review a shared test image. AI generation and minting are off in preview mode.'
            : rust.ai ? 'Shared AI generation enabled.' : 'Prompt editing only. Image generation is disabled.'}</p>
          {rust.error && <p role="alert" className="mt-2 text-red-500">{rust.error}</p>}
        </div>
      )}
      {/* Session Info */}
      <Card className="session-block">
        <div className="session-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-white text-lg">
                {isHost ? 'Hosting Collaboration' : 'Joined Collaboration'}
              </h4>
              <p className="text-emerald-100 dark:text-emerald-200 text-sm">
                Session ID: {session?.id}
              </p>
            </div>
            <div className="flex items-center space-x-3">
              <div className={`w-3 h-3 rounded-full ${
                session?.guest ? 'bg-green-300 dark:bg-green-400' : 'bg-yellow-300 dark:bg-yellow-400'
              }`} />
              <span className="text-emerald-100 dark:text-emerald-200 text-sm font-medium">
                {session?.guest ? (useRustTransport ? '2/2 Joined' : '2/2 Connected') : '1/2 Waiting'}
              </span>
            </div>
          </div>
        </div>
        
        {isHost && sessionLink && (
          <div className="p-4 bg-muted/50">
            <label className="block text-sm font-semibold text-foreground mb-2">
              Share this link with your collaborator
            </label>
            <div className="flex items-center space-x-2">
              <Input
                value={sessionLink}
                readOnly
                className="border-border text-foreground bg-background text-sm"
              />
              <Button
                onClick={copySessionLink}
                size="sm"
                variant="outline"
                className="border-border text-foreground hover:bg-accent"
              >
                <Copy className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {useRustTransport && session?.status === 'generating' && <p role="status">Generating shared artwork…</p>}
      {useRustTransport && session?.status === 'minting' && !hostMint && <p role="status">Both participants approved. Waiting for the host to mint on Fuji.</p>}
      {/* Prompting Phase */}
      {session?.status === 'waiting' || session?.status === 'prompting' ? (
      <Card className="session-block">
        <div className="session-heading">
            <h4 className="text-2xl font-bold text-white">Creative Collaboration</h4>
            <p className="text-blue-100 dark:text-blue-200 mt-1">Share your creative vision</p>
          </div>
          
          <div className="p-6 space-y-6">
            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                Your Creative Prompt
              </label>
              <Textarea
                aria-label="Your creative prompt"
                placeholder="Describe your artistic vision in detail..."
                value={myPrompt}
                onChange={(e) => updatePrompt(e.target.value)}
                className="border-border focus:border-ring focus:ring-ring min-h-[120px]"
              />
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-muted/50 rounded-lg p-4">
                <p className="font-semibold text-foreground mb-2 flex items-center">
                  <div className="w-2 h-2 bg-blue-500 dark:bg-blue-400 rounded-full mr-2"></div>
                  Host Prompt
                </p>
                <p className="text-muted-foreground text-sm bg-background p-3 rounded border border-border">
                  {session?.hostPrompt || 'Waiting for host prompt...'}
                </p>
              </div>
              <div className="bg-muted/50 rounded-lg p-4">
                <p className="font-semibold text-foreground mb-2 flex items-center">
                  <div className="w-2 h-2 bg-purple-500 dark:bg-purple-400 rounded-full mr-2"></div>
                  Guest Prompt
                </p>
                <p className="text-muted-foreground text-sm bg-background p-3 rounded border border-border">
                  {session?.guestPrompt || 'Waiting for guest prompt...'}
                </p>
              </div>
            </div>

            {/* Advanced Blending Options */}
            {canGenerate && (
        <section className="blend-tools">
                <div className="p-4">
                  <div className="flex items-center justify-between mb-4">
                    <h5 className="font-semibold text-foreground flex items-center">
                      <Palette className="w-4 h-4 mr-2 text-blue-600 dark:text-blue-400" />
                      AI Blending Controls
                    </h5>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAdvancedOptions(!showAdvancedOptions)}
                      className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                    >
                      <Sparkles className="w-4 h-4 mr-1" />
                      {showAdvancedOptions ? 'Hide' : 'Show'} Advanced
                    </Button>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-2">
                        Blending Strategy
                      </label>
                      <Select value={blendingStrategy} onValueChange={(value: any) => {
                        updateBlendingOptions(value, [promptWeight[0] / 100, 1 - promptWeight[0] / 100]);
                      }}>
                        <SelectTrigger aria-label="Blending strategy" className="border-blue-200 dark:border-blue-700 focus:border-blue-400 dark:focus:border-blue-500">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="fusion">Fusion - Harmonious blend</SelectItem>
                          <SelectItem value="merge">Merge - Direct combination</SelectItem>
                          <SelectItem value="style-transfer">Style Transfer - Content + Style</SelectItem>
                          <SelectItem value="weighted">Weighted - Custom balance</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {(blendingStrategy === 'weighted' || showAdvancedOptions) && (
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-2">
                          Prompt Balance: Host {promptWeight[0]}% - Guest {100 - promptWeight[0]}%
                        </label>
                        <Slider
                          value={promptWeight}
                          onValueChange={(value) => {
                            setPromptWeight(value);
                            updateBlendingOptions(blendingStrategy, [value[0] / 100, 1 - value[0] / 100]);
                          }}
                          max={100}
                          min={0}
                          step={5}
                          className="w-full"
                        />
                        <div className="flex justify-between text-xs text-muted-foreground mt-1">
                          <span>More Host Influence</span>
                          <span>More Guest Influence</span>
                        </div>
                      </div>
                    )}

                    {showAdvancedOptions && (
                      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-blue-200 dark:border-blue-700">
                        <div className="text-xs text-muted-foreground">
                          <strong>Fusion:</strong> Creates harmonious artistic synthesis
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <strong>Style Transfer:</strong> Uses host as content, guest as style
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <strong>Merge:</strong> Simple prompt concatenation
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <strong>Weighted:</strong> Custom attention weights
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {canGenerate && (
              <Button
                onClick={() => generateCollabImage(session)}
                disabled={isGenerating || (useRustTransport && (rust.busy || !(rust.preview || rust.ai)))}
                size="lg"
                className="action w-full"
              >
                {isGenerating ? (
                  <>
                    <Loader className="w-5 h-5 mr-3 animate-spin" />
                    Creating collaborative masterpiece using {blendingStrategy} blending...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-5 h-5 mr-3" />
                    {useRustTransport && rust.preview ? 'Generate shared preview' : 'Generate Collaborative Artwork'}
                  </>
                )}
              </Button>
            )}
          </div>
        </Card>
      ) : null}

      {/* Image Approval Phase */}
      {session?.generatedImage && (session.status === 'approving' || hostMint || (useRustTransport && session.status === 'completed')) && (
        <Card className="session-block">
          <div className="session-heading">
            <h4 className="text-2xl font-bold text-white">Review & Approve</h4>
            <p className="text-amber-100 dark:text-amber-200 mt-1">Both collaborators must approve to proceed</p>
          </div>
          
          <div className="p-6 space-y-6">
            <div className="flex justify-center">
              <div className="relative group max-w-lg">
                <img
                  src={session.generatedImage}
                  alt={useRustTransport && rust.preview ? 'Shared preview' : 'Collaborative AI artwork'}
                  className="w-full rounded-xl shadow-2xl transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent rounded-xl opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              </div>
            </div>

            <div className="bg-muted/50 rounded-lg p-4">
              <h5 className="font-semibold text-foreground mb-3 text-center">Approval Status</h5>
              <div className="flex items-center justify-center space-x-8">
                <div className="text-center">
                  <div className={`w-4 h-4 rounded-full mx-auto mb-2 ${
                    session.hostApproved ? 'bg-green-500 dark:bg-green-400' : 'bg-muted dark:bg-muted'
                  }`} />
                  <p className="text-sm font-medium text-foreground">Host</p>
                  {session.hostApproved && <p className="text-xs text-green-600 dark:text-green-400">Approved</p>}
                </div>
                <div className="text-center">
                  <div className={`w-4 h-4 rounded-full mx-auto mb-2 ${
                    session.guestApproved ? 'bg-green-500 dark:bg-green-400' : 'bg-muted dark:bg-muted'
                  }`} />
                  <p className="text-sm font-medium text-foreground">Guest</p>
                  {session.guestApproved && <p className="text-xs text-green-600 dark:text-green-400">Approved</p>}
                </div>
              </div>
            </div>

            {!session[mode === 'host' ? 'hostApproved' : 'guestApproved'] && (
              <div className="flex space-x-4">
                <Button
                  disabled={useRustTransport && rust.busy}
                  onClick={() => handleApproval(false)}
                  variant="outline"
                  size="lg"
                  className="flex-1 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-800 dark:hover:text-red-300"
                >
                  <X className="w-5 h-5 mr-2" />
                  Reject Artwork
                </Button>
                <Button
                  disabled={useRustTransport && rust.busy}
                  onClick={() => handleApproval(true)}
                  size="lg"
                  className="action flex-1"
                >
                  <Check className="w-5 h-5 mr-2" />
                  Approve Artwork
                </Button>
              </div>
            )}

            {useRustTransport && session.mintTransactionHash && (
              <a href={'https://testnet.snowtrace.io/tx/' + session.mintTransactionHash}>View confirmed mint on Snowtrace</a>
            )}
            {bothApproved && useRustTransport && rust.preview && (
              <p role="status" className="text-center">Both participants approved the preview. No transaction was sent.</p>
            )}
            {bothApproved && (!useRustTransport || hostMint) && (
              <div className="bg-green-50 dark:bg-green-950/30 rounded-xl p-1">
                <CollabNFTMinter
                  rustClient={hostMint ? rust.client : undefined}
                  imageUrl={session.generatedImage}
                  hostPrompt={session.hostPrompt!}
                  guestPrompt={session.guestPrompt!}
                  hostAddress={session.host}
                  guestAddress={session.guest!}
                  sessionId={session.id}
                  blendingStrategy={blendingStrategy}
                />
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
};

export default CollabMode;

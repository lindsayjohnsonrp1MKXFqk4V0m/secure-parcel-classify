import { useState, useEffect, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Wallet, ArrowLeft, Package, Lock, CheckCircle2, Loader2 } from "lucide-react";
import type { ContractTransactionResponse } from "ethers";
import { useToast } from "@/hooks/use-toast";
import {
  connectWallet,
  getWalletAddress,
  formatAddress,
  getParcelShieldContract,
  getParcelShieldAddress,
  switchToSepolia,
} from "@/lib/wallet";
import {
  initializeFHE,
  encryptWeight,
  decryptClassification,
  classificationToLabel,
  getWeightRange
} from "@/lib/fhe";

interface DashboardProps {
  onBack: () => void;
}

type Step = 'input' | 'encrypting' | 'generating-proof' | 'submitting' | 'completed';
type Classification = 'S' | 'M' | 'L' | 'XL' | null;
const CONTRACT_ADDRESS_ERROR =
  "ParcelShield contract address is not configured. Update VITE_PARCEL_SHIELD_ADDRESS in your .env file after deploying the contract.";

const getErrorMessage = (error: unknown, fallback = "Unknown error"): string => {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") {
      return message;
    }
  }
  return fallback;
};

export const Dashboard = ({ onBack }: DashboardProps) => {
  const [walletConnected, setWalletConnected] = useState(false);
  const [walletAddress, setWalletAddress] = useState("");
  const [weight, setWeight] = useState("");
  const [currentStep, setCurrentStep] = useState<Step>('input');
  const [classification, setClassification] = useState<Classification>(null);
  const [fheInitialized, setFheInitialized] = useState(false);
  const [contractError, setContractError] = useState<string | null>(() => {
    try {
      getParcelShieldAddress();
      return null;
    } catch (error) {
      return getErrorMessage(error, CONTRACT_ADDRESS_ERROR);
    }
  });
  const { toast } = useToast();

  // Check if wallet is already connected on mount
  useEffect(() => {
    const checkWallet = async () => {
      const address = await getWalletAddress();
      if (address) {
        setWalletAddress(address);
        setWalletConnected(true);
      }
    };
    checkWallet();

    // Initialize FHE SDK in background
    initializeFHE()
      .then(() => {
        setFheInitialized(true);
        console.log('[Dashboard] FHE SDK initialized');
      })
      .catch((error) => {
        console.error('[Dashboard] FHE initialization failed:', error);
        toast({
          title: "Initialization Error",
          description: "Failed to initialize FHE SDK. Please refresh the page.",
          variant: "destructive",
        });
      });
  }, [toast]);

  const handleConnectWallet = async () => {
    try {
      // Switch to Sepolia first
      await switchToSepolia();

      // Connect wallet
      const address = await connectWallet();
      setWalletAddress(address);
      setWalletConnected(true);

      toast({
        title: "Wallet Connected",
        description: `Connected to ${formatAddress(address)}`,
      });
    } catch (error) {
      console.error('[Dashboard] Wallet connection failed:', error);
      toast({
        title: "Connection Failed",
        description: getErrorMessage(error, "Failed to connect wallet"),
        variant: "destructive",
      });
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!walletConnected) {
      toast({
        title: "Wallet Not Connected",
        description: "Please connect your wallet first",
        variant: "destructive",
      });
      return;
    }

    if (!fheInitialized) {
      toast({
        title: "FHE Not Ready",
        description: "FHE SDK is still initializing. Please wait a moment.",
        variant: "destructive",
      });
      return;
    }

    if (contractError) {
      toast({
        title: "Contract Not Configured",
        description: contractError,
        variant: "destructive",
      });
      return;
    }

    const weightNum = parseFloat(weight);
    if (!weight || weightNum <= 0) {
      toast({
        title: "Invalid Weight",
        description: "Please enter a valid weight value (in kg)",
        variant: "destructive",
      });
      return;
    }

    let contractAddress: string;
    try {
      contractAddress = getParcelShieldAddress();
      if (contractError) {
        setContractError(null);
      }
    } catch (error) {
      const message = getErrorMessage(error, CONTRACT_ADDRESS_ERROR);
      setContractError(message);
      toast({
        title: "Contract Not Configured",
        description: message,
        variant: "destructive",
      });
      return;
    }

    try {
      // Step 1: Encrypting weight
      setCurrentStep('encrypting');
      const weightInGrams = Math.floor(weightNum * 1000); // Convert kg to grams

      const { handles, inputProof } = await encryptWeight(
        weightInGrams,
        contractAddress,
        walletAddress
      );

      console.log('[Dashboard] Weight encrypted:', { weightInGrams, handle: handles[0] });

      // Step 2: Generating ZK proof (already done in encrypt step)
      setCurrentStep('generating-proof');
      await new Promise(resolve => setTimeout(resolve, 500)); // Brief pause for UX

      // Step 3: Submitting to blockchain
      setCurrentStep('submitting');
      const contract = await getParcelShieldContract(true);

      const tx = await contract.classifyParcelPublic(handles[0], inputProof) as ContractTransactionResponse;
      console.log('[Dashboard] Transaction sent:', tx.hash);

      toast({
        title: "Transaction Submitted",
        description: "Waiting for confirmation...",
      });

      const receipt = await tx.wait();
      if (!receipt) {
        throw new Error('Transaction was not mined');
      }
      console.log('[Dashboard] Transaction confirmed:', receipt);

      // Step 4: Decrypt and display result
      let classificationHandle: string | undefined;
      for (const log of receipt.logs) {
        try {
          const parsed = contract.interface.parseLog(log);
          if (parsed?.name === 'ParcelClassified') {
            const handle = parsed.args?.classificationHandle;
            if (typeof handle === "string") {
              classificationHandle = handle;
              break;
            }
          }
        } catch {
          // Ignore logs that do not belong to the ParcelShield contract
        }
      }

      if (!classificationHandle) {
        throw new Error('Classification event not found');
      }

      // Decrypt classification
      const classificationValue = await decryptClassification(
        classificationHandle,
        contractAddress
      );

      const result = classificationToLabel(classificationValue);
      setClassification(result);
      setCurrentStep('completed');

      toast({
        title: "Classification Complete",
        description: `Your parcel has been classified as size ${result}`,
      });

    } catch (error) {
      console.error('[Dashboard] Classification failed:', error);

      setCurrentStep('input');

      toast({
        title: "Classification Failed",
        description: getErrorMessage(error, "An error occurred during classification"),
        variant: "destructive",
      });
    }
  };

  const reset = () => {
    setWeight("");
    setCurrentStep('input');
    setClassification(null);
  };

  return (
    <div className="min-h-screen bg-gradient-hero px-4 py-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <Button
            variant="ghost"
            onClick={onBack}
            className="text-foreground hover:text-primary"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>
          
          {!walletConnected ? (
            <Button
              onClick={handleConnectWallet}
              className="bg-gradient-primary hover:opacity-90 text-primary-foreground"
            >
              <Wallet className="w-4 h-4 mr-2" />
              Connect Wallet
            </Button>
          ) : (
            <div className="px-4 py-2 rounded-lg bg-secondary/50 backdrop-blur-sm border border-primary/20">
              <p className="text-sm text-muted-foreground">Connected</p>
              <p className="text-sm font-mono text-foreground">
                {formatAddress(walletAddress)}
              </p>
            </div>
          )}
        </div>

        <div className="text-center mb-8 animate-fade-in">
          <h2 className="text-3xl md:text-4xl font-bold mb-2 text-foreground">
            Classify Your Parcel
          </h2>
          <p className="text-muted-foreground">
            Enter your parcel weight to receive a private classification
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-2">
          <Card className="bg-card/50 backdrop-blur-sm border-border animate-slide-up">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <Package className="w-5 h-5 text-primary" />
                Parcel Information
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                Input your parcel weight for classification
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="weight" className="text-foreground">Weight (kg)</Label>
                  <Input
                    id="weight"
                    type="number"
                    step="0.01"
                    placeholder="Enter weight in kilograms"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    disabled={currentStep !== 'input'}
                    className="bg-secondary/50 border-border text-foreground placeholder:text-muted-foreground"
                  />
                </div>
                
                {currentStep === 'input' && (
                  <>
                    <Button 
                      type="submit" 
                      className="w-full bg-gradient-primary hover:opacity-90 text-primary-foreground"
                      disabled={!walletConnected || !!contractError}
                    >
                      <Lock className="w-4 h-4 mr-2" />
                      Encrypt & Submit
                    </Button>
                    {contractError && (
                      <p className="text-sm text-destructive mt-2">
                        {contractError}
                      </p>
                    )}
                  </>
                )}

                {currentStep === 'completed' && (
                  <Button 
                    type="button"
                    onClick={reset}
                    className="w-full bg-accent hover:opacity-90 text-accent-foreground"
                  >
                    Classify Another Parcel
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>

          <Card className="bg-card/50 backdrop-blur-sm border-border animate-slide-up" style={{ animationDelay: '0.1s' }}>
            <CardHeader>
              <CardTitle className="text-foreground">Process Status</CardTitle>
              <CardDescription className="text-muted-foreground">
                Track your classification workflow
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ProcessStep
                title="Encrypting Weight"
                description="Converting plaintext to FHE encrypted data"
                active={currentStep === 'encrypting'}
                completed={['generating-proof', 'submitting', 'completed'].includes(currentStep)}
              />
              <ProcessStep
                title="Generating ZK Proof"
                description="Creating zero-knowledge proof for verification"
                active={currentStep === 'generating-proof'}
                completed={['submitting', 'completed'].includes(currentStep)}
              />
              <ProcessStep
                title="Submitting to Contract"
                description="Sending encrypted data to blockchain"
                active={currentStep === 'submitting'}
                completed={currentStep === 'completed'}
              />

              {currentStep === 'completed' && classification && (
                <div className="mt-6 p-6 rounded-lg bg-gradient-secondary border border-accent/50 animate-fade-in">
                  <div className="flex items-center gap-3 mb-2">
                    <CheckCircle2 className="w-6 h-6 text-accent" />
                    <h3 className="text-xl font-semibold text-foreground">Classification Result</h3>
                  </div>
                  <div className="text-center mt-4">
                    <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-accent/20 border-2 border-accent mb-3">
                      <span className="text-4xl font-bold text-accent">{classification}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Your parcel has been classified as size <span className="font-semibold text-accent">{classification}</span>
                    </p>
                    <p className="text-xs text-accent/80 mt-1">
                      Weight range: {getWeightRange(classification)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-2">
                      Original weight remains encrypted on-chain
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="mt-8 bg-secondary/30 backdrop-blur-sm border-border/50 animate-slide-up" style={{ animationDelay: '0.2s' }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-foreground">
              <Lock className="w-5 h-5 text-primary" />
              Security & Privacy
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <SecurityFeature
              title="End-to-End Encryption"
              description="Weight data encrypted using FHE before leaving your device"
            />
            <SecurityFeature
              title="Zero-Knowledge Verification"
              description="Proof generated without revealing actual weight values"
            />
            <SecurityFeature
              title="Private Results"
              description="Only classification label exposed, weight stays encrypted"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

interface ProcessStepProps {
  title: string;
  description: string;
  active: boolean;
  completed: boolean;
}

const ProcessStep = ({ title, description, active, completed }: ProcessStepProps) => {
  return (
    <div className="flex items-start gap-3 p-3 rounded-lg transition-colors duration-300">
      <div className="flex-shrink-0 mt-1">
        {completed ? (
          <CheckCircle2 className="w-5 h-5 text-accent" />
        ) : active ? (
          <Loader2 className="w-5 h-5 text-primary animate-spin" />
        ) : (
          <div className="w-5 h-5 rounded-full border-2 border-border" />
        )}
      </div>
      <div className="flex-1">
        <h4 className={`font-semibold mb-1 ${active || completed ? 'text-foreground' : 'text-muted-foreground'}`}>
          {title}
        </h4>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
};

interface SecurityFeatureProps {
  title: string;
  description: string;
}

const SecurityFeature = ({ title, description }: SecurityFeatureProps) => {
  return (
    <div className="space-y-1">
      <h4 className="font-semibold text-foreground">{title}</h4>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
};

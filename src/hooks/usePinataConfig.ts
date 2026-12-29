import { useState, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';

import { rustStorage } from '../services/rustApi';

export const usePinataConfig = () => {
  const [pinataApiKey, setPinataApiKey] = useState('');
  const [pinataSecretKey, setPinataSecretKey] = useState('');
  const { toast } = useToast();

  useEffect(() => {
    if (rustStorage) return;
    // Load saved API keys from localStorage
    const savedApiKey = localStorage.getItem('pinata_api_key');
    const savedSecretKey = localStorage.getItem('pinata_secret_key');
    if (savedApiKey) setPinataApiKey(savedApiKey);
    if (savedSecretKey) setPinataSecretKey(savedSecretKey);
  }, []);

  const saveConfig = (apiKey: string, secretKey: string) => {
    if (rustStorage) return;
    setPinataApiKey(apiKey);
    setPinataSecretKey(secretKey);
    localStorage.setItem('pinata_api_key', apiKey);
    localStorage.setItem('pinata_secret_key', secretKey);
    toast({
      title: "Configuration Saved",
      description: "Your Pinata API credentials have been saved locally.",
    });
  };

  const hasCredentials = rustStorage || !!(pinataApiKey && pinataSecretKey);

  return {
    pinataApiKey,
    pinataSecretKey,
    hasCredentials,
    saveConfig,
  };
};

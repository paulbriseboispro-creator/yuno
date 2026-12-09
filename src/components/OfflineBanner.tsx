import { useState, useEffect } from 'react';
import { WifiOff } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation } from 'react-router-dom';

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const { t } = useLanguage();
  // La Console CRM a son propre bandeau de connexion (src/crm/errors/OfflineBar.tsx). L'app du serveur VIP (/vip-host)
  // garde ses gestes hors réseau et les envoie au retour : « les actions ne seront pas enregistrées » y serait faux.
  const { pathname } = useLocation();
  const inCrm = pathname === '/crm' || pathname.startsWith('/crm/');
  const inVipHost = pathname === '/vip-host' || pathname.startsWith('/vip-host/');

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  return (
    <AnimatePresence>
      {isOffline && !inCrm && !inVipHost && (
        <motion.div
          initial={{ y: -50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -50, opacity: 0 }}
          className="fixed top-0 left-0 right-0 z-[9999] bg-destructive text-destructive-foreground px-4 py-2 flex items-center justify-center gap-2 text-sm font-medium"
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 8px)' }}
        >
          <WifiOff className="h-4 w-4" />
          {t('offline.banner') || 'Connexion perdue — les actions ne seront pas enregistrées'}
        </motion.div>
      )}
    </AnimatePresence>
  );
}


import React, { useState, useRef, useEffect } from 'react';
import Scene from './components/Scene';
import Controls from './components/Controls';
import WelcomeScreen from './components/WelcomeScreen';
import Assistant from './components/Assistant';
import { HouseState, Language } from './types';
import { getTranslation } from './services/i18n';

const LOGO_URL = "https://raw.githubusercontent.com/phparametric-cmd/ph/3a1686781dd89eb77cf6f7ca10c15c739ae48eff/Ph.jpeg";

const generateProjectID = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const random = Math.floor(1000 + Math.random() * 9000);
  return `PH-${year}${month}-${random}`;
};

const getFormattedDate = () => {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${d}.${m}.${y} | ${h}:${min}`;
};

const INITIAL_STATE: HouseState = {
  lang: 'ru',
  userName: "",
  userPhone: "",
  userEmail: "",
  name: generateProjectID(),
  description: "Stable PH HOME architectural framework.",
  type: "Modern Minimalism",
  format: "ordinary",
  styleDescription: "", 
  area: 120, 
  floors: 2,
  roofType: 'flat',
  wallColor: "#ffffff",
  roofColor: "#1e1e1e",
  doorColor: "#1e1e1e",
  plotWidth: 25, 
  plotLength: 40, 
  gatePosX: 0, 
  houseWidth: 12,
  houseLength: 10, 
  housePosX: 0,
  housePosZ: 5,
  houseRotation: 0,
  bedroomsCount: 3,
  bedroomArea: 16,
  bathroomsCount: 2,
  hasOffice: false,
  hasPantry: true,
  isKitchenLivingCombined: true,
  floorComments: ["", "", ""],
  calculatedPlan: [],
  planningWishes: "",
  hasTerrace: false,
  terraceWidth: 6,
  terraceDepth: 4,
  terracePosX: 0,
  terracePosZ: -8,
  hasBBQ: false,
  bbqLabel: "Зона BBQ",
  bbqWidth: 3.5,
  bbqDepth: 3.5,
  bbqPosX: -8,
  bbqPosZ: -12,
  hasSummerKitchen: false,
  summerKitchenWidth: 6,
  summerKitchenDepth: 5,
  summerKitchenPosX: 8,
  summerKitchenPosZ: -12,
  hasBath: false,
  bathWidth: 6,
  bathDepth: 6,
  bathPosX: -8,
  bathPosZ: -6,
  hasPool: false,
  poolWidth: 8,
  poolDepth: 4,
  poolPosX: 8,
  poolPosZ: -4,
  hasJacuzzi: false,
  jacuzziWidth: 2.5,
  jacuzziDepth: 2.5,
  jacuzziPosX: -9,
  jacuzziPosZ: -14,
  hasGarage: false,
  garageCars: 1,
  garageWeight: 3.5,
  garageGateOpen: false,
  garagePosX: 8,
  garagePosZ: 14,
  garageRotation: 0,
  hasCarport: false,
  carportCars: 2,
  carportWeight: 2.5,
  carportPosX: -8,
  carportPosZ: 15,
  carportRotation: 0,
  hasCustomObj: false,
  customObjLabel: "Хозблок",
  customObjWidth: 4,
  customObjDepth: 3,
  customObjPosX: 0,
  customObjPosZ: -16,
  extraWishes: "",
  projectFiles: []
};

const App: React.FC = () => {
  const [house, setHouse] = useState<HouseState>(INITIAL_STATE);
  const [currentStep, setCurrentStep] = useState(0);
  const [hasStarted, setHasStarted] = useState(false);
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
  const [isNextStepFlashing, setIsNextStepFlashing] = useState(false);
  const [customAssistantMsg, setCustomAssistantMsg] = useState<{ title: string, text: string } | undefined>(undefined);
  const captureRef = useRef<((mode?: 'current' | 'top') => string) | null>(null);

  // Auto-expand logic for mobile: triggers after 8 seconds of step change to show 3D first.
  useEffect(() => {
    if (hasStarted && window.innerWidth < 768) {
      const timer = setTimeout(() => {
        setIsMobileExpanded(true);
      }, 8000);
      return () => clearTimeout(timer);
    }
  }, [hasStarted, currentStep]);

  const handleStart = (config: Partial<HouseState>) => {
    setHouse(prev => ({ ...prev, ...config, projectDate: getFormattedDate() }));
    setHasStarted(true);
  };

  const handleBackToWelcome = () => {
    setHasStarted(false);
    setCurrentStep(0);
    setIsNextStepFlashing(false);
    setHouse(prev => ({ ...INITIAL_STATE, name: generateProjectID(), lang: prev.lang }));
  };

  const changeLang = (lang: Language) => {
    setHouse(prev => ({ ...prev, lang }));
  };

  return (
    <div className="relative w-full h-screen bg-white overflow-hidden select-none touch-none md:touch-auto">
      {!hasStarted ? (
        <>
          <WelcomeScreen onStart={handleStart} existingData={house} onLangChange={changeLang} />
          <Assistant step={-1} isWelcome={true} lang={house.lang} />
        </>
      ) : (
        <>
          <Scene 
            house={house} setHouse={setHouse}
            showHouse={currentStep > 0} 
            isStyleStep={true}
            currentStep={currentStep}
            onCaptureRef={captureRef}
            onBackgroundClick={() => {
              setIsMobileExpanded(false);
            }}
          />
          <Controls 
            house={house} setHouse={setHouse} 
            currentStep={currentStep} setCurrentStep={setCurrentStep} 
            onCaptureRef={captureRef}
            onBackToWelcome={handleBackToWelcome}
            onSetAssistantMsg={setCustomAssistantMsg}
            isMobileExpanded={isMobileExpanded}
            setIsMobileExpanded={setIsMobileExpanded}
            isNextStepFlashing={isNextStepFlashing}
            setIsNextStepFlashing={setIsNextStepFlashing}
          />
          <Assistant step={currentStep} customMessage={customAssistantMsg} lang={house.lang} />
          
          <div className="absolute top-4 left-4 pointer-events-none flex flex-col gap-3 z-[450]">
            <div className="flex items-center justify-between bg-white/80 p-2 rounded-2xl backdrop-blur-md pointer-events-auto border border-slate-200 shadow-lg gap-4">
               <div className="flex items-center gap-2 px-1">
                 <img src={LOGO_URL} className="w-8 h-8 rounded-lg shadow-sm object-cover" alt="PH Logo" />
                 <div className="flex flex-col">
                    <span className="text-[#1e1e1e] font-black text-[11px] tracking-tighter uppercase leading-none">PH HOME</span>
                    <span className="text-slate-400 text-[6px] font-bold uppercase tracking-[0.3em] mt-0.5">Architecture</span>
                 </div>
               </div>

               {/* PROJECT ID DISPLAY */}
               <div className="px-3 py-1 bg-slate-100 rounded-lg border border-slate-200 flex flex-col items-center">
                  <span className="text-[6px] font-black text-slate-400 uppercase tracking-widest leading-none mb-0.5">PROJECT ID</span>
                  <span className="text-[10px] font-black text-slate-900 leading-none">{house.name}</span>
               </div>

               <div className="flex gap-1.5">
                 {(['ru', 'en', 'kk'] as Language[]).map(l => (
                   <button 
                     key={l}
                     onClick={() => changeLang(l)}
                     className={`px-2 py-1 rounded-lg text-[10px] font-black transition-all ${house.lang === l ? 'bg-slate-900 text-white shadow-md scale-105' : 'bg-slate-100/50 text-slate-400 hover:text-slate-600'}`}
                   >
                     {l === 'kk' ? 'KZ' : l.toUpperCase()}
                   </button>
                 ))}
               </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default App;

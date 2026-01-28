
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { HouseState, FloorPlan, RoomInfo, ProjectFile } from '../types';
import { processProjectOrder } from '../services/orderService';
import { generatePDFBlob } from '../services/pdfService';
import { getTranslation } from '../services/i18n';
import fileSaver from "file-saver";

const MAX_FILE_SIZE = 180 * 1024 * 1024; // 180MB

const getGarageWidth = (cars: number) => cars === 1 ? 4.5 : (cars === 2 ? 7.5 : 10.5);
const getCarportWidth = (cars: number) => cars === 1 ? 4 : (cars === 2 ? 7 : 10);

const Slider = ({ label, value, min, max, onChange, unit = "м" }: any) => (
  <div className="space-y-4">
    <div className="flex justify-between items-end">
      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{label}</span>
      <span className="text-slate-900 font-black text-sm">{value.toFixed(1)} <span className="text-slate-300 text-[10px]">{unit}</span></span>
    </div>
    <input 
      type="range" min={min} max={max} step={0.1} value={value} 
      onChange={(e) => onChange(parseFloat(e.target.value))} 
      className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-[#ff5f1f]" 
    />
  </div>
);

const ToggleObject = ({ label, active, onToggle, children }: any) => (
  <div className={`p-5 rounded-[28px] border transition-all ${active ? 'bg-white border-slate-200 shadow-xl' : 'bg-slate-50 border-slate-100 opacity-60'}`}>
    <div className="flex justify-between items-center mb-3">
      <span className="text-[12px] font-black uppercase tracking-widest text-slate-900">{label}</span>
      <button 
        onClick={() => onToggle(!active)}
        className={`w-14 h-7 rounded-full transition-all relative ${active ? 'bg-[#ff5f1f]' : 'bg-slate-300'}`}
      >
        <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all ${active ? 'left-8' : 'left-1'}`} />
      </button>
    </div>
    {active && <div className="space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">{children}</div>}
  </div>
);

interface ControlsProps {
  house: HouseState;
  setHouse: React.Dispatch<React.SetStateAction<HouseState>>;
  currentStep: number;
  setCurrentStep: React.Dispatch<React.SetStateAction<number>>;
  onCaptureRef?: React.MutableRefObject<((mode?: 'current' | 'top') => string) | null>;
  onBackToWelcome?: () => void;
  onSetAssistantMsg?: (msg: { title: string, text: string } | undefined) => void;
  isMobileExpanded: boolean;
  setIsMobileExpanded: (val: boolean) => void;
  isNextStepFlashing?: boolean;
  setIsNextStepFlashing?: (val: boolean) => void;
}

const Controls: React.FC<ControlsProps> = ({ 
  house, setHouse, currentStep, setCurrentStep, onCaptureRef, onBackToWelcome, onSetAssistantMsg, 
  isMobileExpanded, setIsMobileExpanded, isNextStepFlashing, setIsNextStepFlashing 
}) => {
  const t = getTranslation(house.lang);
  const [isDownloadingPassport, setIsDownloadingPassport] = useState(false);
  const [isDownloadingCalc, setIsDownloadingCalc] = useState(false);
  const [isOrdering, setIsOrdering] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  
  const touchStartY = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const WALL_RATIO = 0.15;
  const HALL_RATIO = 0.09; 
  const STAIR_AREA = 7.5;

  const totalArea = house.houseWidth * house.houseLength * house.floors;
  const fArea = house.houseWidth * house.houseLength;

  // Helper to wrap text for PDF display
  const wrapText = (text: string, maxChars: number) => {
    if (!text) return "";
    const regex = new RegExp(`(.{1,${maxChars}})`, 'g');
    return text.match(regex)?.join('\n') || text;
  };

  const balanceFloorRooms = useCallback((rooms: RoomInfo[], targetFloorArea: number): RoomInfo[] => {
    const stairArea = house.floors > 1 ? STAIR_AREA : 0; 
    const NIA = targetFloorArea * (1 - WALL_RATIO - HALL_RATIO) - stairArea;
    let sortedByArea = [...rooms].sort((a, b) => b.area - a.area);
    const largestRoomId = sortedByArea[0]?.id;
    const processedRooms = rooms.map(r => r.id === largestRoomId ? { ...r, isLocked: false } : r);
    const lockedRooms = processedRooms.filter(r => r.isLocked);
    const unlockedRooms = processedRooms.filter(r => !r.isLocked);
    const totalLockedArea = lockedRooms.reduce((sum, r) => sum + r.area, 0);
    let remainingNIA = NIA - totalLockedArea;
    if (remainingNIA <= 0) return processedRooms.map(r => r.isLocked ? r : { ...r, area: 0.1 });
    if (unlockedRooms.length > 0) {
      const bufferRoom = unlockedRooms.find(r => r.id === largestRoomId) || unlockedRooms[0];
      const otherUnlocked = unlockedRooms.filter(r => r.id !== bufferRoom.id);
      const otherUnlockedArea = otherUnlocked.reduce((sum, r) => sum + r.area, 0);
      if (otherUnlockedArea > remainingNIA * 0.5 && otherUnlocked.length > 0) {
          const ratio = (remainingNIA * 0.3) / otherUnlockedArea;
          return processedRooms.map(r => {
            if (r.isLocked) return r;
            if (r.id === bufferRoom.id) return { ...r, area: Math.max(0.1, remainingNIA - (otherUnlockedArea * ratio)) };
            return { ...r, area: r.area * ratio };
          });
      } else {
          return processedRooms.map(r => {
            if (r.isLocked) return r;
            if (r.id === bufferRoom.id) return { ...r, area: Math.max(0.1, remainingNIA - otherUnlockedArea) };
            return r;
          });
      }
    }
    return processedRooms;
  }, [house.floors]);

  useEffect(() => {
    const floorArea = house.houseWidth * house.houseLength;
    const rt = t.rooms;
    if (house.calculatedPlan && house.calculatedPlan.length === house.floors) {
       const updated = house.calculatedPlan.map(floor => ({
         ...floor,
         rooms: balanceFloorRooms(floor.rooms, floorArea)
       }));
       if (JSON.stringify(updated) !== JSON.stringify(house.calculatedPlan)) {
         setHouse(p => ({ ...p, calculatedPlan: updated }));
       }
       return;
    }
    const newPlans: FloorPlan[] = [];
    for (let i = 1; i <= house.floors; i++) {
      let rooms: RoomInfo[] = [];
      if (i === 1) {
        rooms.push({ id: 'f1_hall', name: rt.hallway, area: 6, isLocked: true });
        rooms.push({ id: 'f1_wc', name: rt.guestWC, area: 4, isLocked: true });
        rooms.push({ id: 'f1_tech', name: rt.tech, area: 7, isLocked: true });
        rooms.push({ id: 'f1_kitchen', name: rt.kitchen, area: 15, isLocked: false });
        rooms.push({ id: 'f1_living', name: rt.living, area: 45, isLocked: false });
        rooms.push({ id: 'f1_office', name: rt.office, area: 14, isLocked: false });
      } else if (i === 2) {
        rooms.push({ id: 'f2_master', name: rt.masterSuite, area: 25, isLocked: false });
        rooms.push({ id: 'f2_bed2', name: rt.kids + " 1", area: 14, isLocked: false });
        rooms.push({ id: 'f2_bed3', name: rt.kids + " 2", area: 14, isLocked: false });
        rooms.push({ id: 'f2_bath1', name: rt.bathroom + " 1", area: 6, isLocked: true });
        rooms.push({ id: 'f2_bath2', name: rt.bathroom + " 2", area: 5, isLocked: true });
      } else {
        rooms.push({ id: 'f3_media', name: rt.media, area: 30, isLocked: false });
      }
      newPlans.push({ floorNumber: i, rooms: balanceFloorRooms(rooms, floorArea), comment: "" });
    }
    setHouse(p => ({ ...p, calculatedPlan: newPlans }));
  }, [house.floors, house.houseWidth, house.houseLength, balanceFloorRooms, setHouse, t.rooms]);

  const updateRoom = (fIdx: number, rId: string, updates: Partial<RoomInfo>) => {
    setHouse(prev => {
      if (!prev.calculatedPlan) return prev;
      const plans = [...prev.calculatedPlan];
      plans[fIdx].rooms = plans[fIdx].rooms.map(r => r.id === rId ? { ...r, ...updates } : r);
      plans[fIdx].rooms = balanceFloorRooms(plans[fIdx].rooms, prev.houseWidth * prev.houseLength);
      return { ...prev, calculatedPlan: plans };
    });
  };

  const addRoom = (fIdx: number) => {
    setHouse(prev => {
      if (!prev.calculatedPlan) return prev;
      const plans = [...prev.calculatedPlan];
      // Updated: New rooms are 15m2 and auto-locked
      plans[fIdx].rooms.push({ id: `rm_${Date.now()}`, name: 'Новое помещение', area: 15, isLocked: true });
      plans[fIdx].rooms = balanceFloorRooms(plans[fIdx].rooms, prev.houseWidth * prev.houseLength);
      return { ...prev, calculatedPlan: plans };
    });
  };

  const deleteRoom = (fIdx: number, rId: string) => {
    setHouse(prev => {
      if (!prev.calculatedPlan) return prev;
      const plans = [...prev.calculatedPlan];
      plans[fIdx].rooms = plans[fIdx].rooms.filter(r => r.id !== rId);
      plans[fIdx].rooms = balanceFloorRooms(plans[fIdx].rooms, prev.houseWidth * prev.houseLength);
      return { ...prev, calculatedPlan: plans };
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (file.size > MAX_FILE_SIZE) {
      setFileError(`Файл слишком большой. Лимит: 180МБ. Ваш файл: ${(file.size / 1024 / 1024).toFixed(1)}МБ`);
      return;
    }
    setFileError(null);

    const reader = new FileReader();
    reader.onload = () => {
      const base64Data = reader.result as string;
      setHouse(prev => ({
        ...prev,
        projectFiles: [...prev.projectFiles, { name: file.name, type: file.type, data: base64Data }]
      }));
    };
    reader.readAsDataURL(file);
  };

  const setHouseAndValidate = (updates: any) => {
    setHouse(prev => {
      const next = { ...prev, ...updates };
      const margin = 3.0;
      if (next.houseWidth > next.plotWidth - margin * 2) next.houseWidth = Math.max(4, next.plotWidth - margin * 2);
      if (next.houseLength > next.plotLength - margin * 2) next.houseLength = Math.max(4, next.plotLength - margin * 2);
      return next;
    });
  };

  useEffect(() => {
    if (currentStep === 5 && onCaptureRef?.current) {
        const topShot = onCaptureRef.current('top');
        setHouse(prev => ({ ...prev, sitePlanUrl: topShot }));
    }
  }, [currentStep, onCaptureRef, setHouse]);

  const handleDownloadPassport = async () => {
    setIsDownloadingPassport(true);
    try {
      const passportBlob = await generatePDFBlob(document.getElementById('passport-doc-root')!, `Passport_${house.name}`);
      const saveAs = (fileSaver as any).saveAs || fileSaver;
      saveAs(passportBlob, `Passport_${house.name}.pdf`);
    } catch (e) { console.error(e); } finally { setIsDownloadingPassport(false); }
  };

  const handleDownloadCalculation = async () => {
    setIsDownloadingCalc(true);
    try {
      const calculationBlob = await generatePDFBlob(document.getElementById('calculation-doc-root')!, `Calculation_${house.name}`);
      const saveAs = (fileSaver as any).saveAs || fileSaver;
      saveAs(calculationBlob, `Calculation_${house.name}.pdf`);
    } catch (e) { console.error(e); } finally { setIsDownloadingCalc(false); }
  };

  const handleOrderProject = async () => {
    if (!house.userEmail) return;
    setIsOrdering(true);
    try {
        const passportBlob = await generatePDFBlob(document.getElementById('passport-doc-root')!, `Passport_${house.name}`);
        const calculationBlob = await generatePDFBlob(document.getElementById('calculation-doc-root')!, `Calculation_${house.name}`);
        
        const success = await processProjectOrder({ house, passportBlob, calculationBlob });
        if (success) {
            setOrderSuccess(true);
            if (onSetAssistantMsg) {
                onSetAssistantMsg({ title: "УСПЕХ!", text: "Ваш проект успешно сформирован и скачан в ZIP-архиве. Мы свяжемся с вами в ближайшее время!" });
            }
        }
    } catch (e) {
        console.error(e);
    } finally {
        setIsOrdering(false);
    }
  };

  const handleStepClick = (idx: number) => {
    if (idx === currentStep) {
        // Toggle if currently active
        setIsMobileExpanded(!isMobileExpanded);
    } else {
        // Switch to clicked step and expand
        setCurrentStep(idx);
        setIsMobileExpanded(true);
        // Clear flashing if they manually picked the flashing next step
        if (setIsNextStepFlashing) setIsNextStepFlashing(false);
    }
  };

  const handleContinue = () => {
    if (window.innerWidth < 768) {
       // Return person to 3D: close controls
       setIsMobileExpanded(false);
       // Start blinking next step
       if (setIsNextStepFlashing) setIsNextStepFlashing(true);
    } else {
       // Default desktop behavior
       if (currentStep < 5) setCurrentStep(currentStep + 1);
    }
  };

  const STEPS = useMemo(() => [
    { id: 'site', label: t.plotParams.toUpperCase(), icon: 'fa-map-location-dot' },
    { id: 'structure', label: 'ДОМ', icon: 'fa-house-chimney' },
    { id: 'planning', label: t.planning, icon: 'fa-layer-group' },
    { id: 'landscape', label: t.objects, icon: 'fa-leaf' },
    { id: 'parking', label: t.parking, icon: 'fa-warehouse' },
    { id: 'additions', label: t.finish, icon: 'fa-flag-checkered' },
  ], [t]);

  const currentInstruction = t.stepInstructions[currentStep] || "";

  // COST CALCULATIONS
  const archPrice = Math.round(totalArea) * 4500;
  
  // Plot Siting Cost
  const plotSotka = (house.plotWidth * house.plotLength) / 100;
  const sitingPrice = plotSotka < 10 ? plotSotka * 50000 : plotSotka * 30000;

  // Additional Structures Areas rounded to whole integers
  const terraceArea = Math.round(house.hasTerrace ? house.terraceWidth * house.terraceDepth : 0);
  const poolArea = Math.round(house.hasPool ? house.poolWidth * house.poolDepth : 0);
  const bathArea = Math.round(house.hasBath ? house.bathWidth * house.bathDepth : 0);
  const bbqArea = Math.round(house.hasBBQ ? house.bbqWidth * house.bbqDepth : 0);
  const hozArea = Math.round(house.hasCustomObj ? house.customObjWidth * house.customObjDepth : 0);
  const garageArea = Math.round(house.hasGarage ? getGarageWidth(house.garageCars) * 6.5 : 0);
  const carportArea = Math.round(house.hasCarport ? getCarportWidth(house.carportCars) * 6 : 0);

  const totalStructuresArea = terraceArea + poolArea + bathArea + bbqArea + hozArea + garageArea + carportArea;
  const structureAreaPrice = totalStructuresArea * 1000;

  // Fixed Base Prices
  const terraceFixed = house.hasTerrace ? 48000 : 0;
  const poolFixed = house.hasPool ? 120000 : 0;
  const bathFixed = house.hasBath ? 72000 : 0;
  const bbqFixed = house.hasBBQ ? 24500 : 0;
  const hozFixed = house.hasCustomObj ? 35000 : 0;
  const garageFixed = house.hasGarage ? 136500 : 0;
  const carportFixed = house.hasCarport ? 84000 : 0;
  
  const landscapeFixedTotal = terraceFixed + poolFixed + bathFixed + bbqFixed + hozFixed + garageFixed + carportFixed;
  const grandTotal = archPrice + landscapeFixedTotal + sitingPrice + structureAreaPrice;

  const MOCKUP_PHOTO_URL = "https://raw.githubusercontent.com/phparametric-cmd/ph/6daf2fc233f4eefef2e9d9f79e3326aeb1560d39/%D1%84%D0%BE%D1%82%D0%BE%20%D0%BC%D0%B0%D0%BA%D0%B5%D1%82%D0%B0%20.jpg";

  return (
    <div 
      className={`fixed bottom-0 md:inset-y-0 right-0 w-full md:w-[600px] pointer-events-none p-4 md:p-6 flex flex-col gap-2 z-[400] transition-transform duration-500 ease-in-out ${!isMobileExpanded ? 'translate-y-[calc(100%-120px)] md:translate-y-0' : 'translate-y-0'}`}
      onTouchStart={e => { touchStartY.current = e.touches[0].clientY; }}
      onTouchEnd={e => { 
        const diff = e.changedTouches[0].clientY - touchStartY.current;
        if (diff > 50) setIsMobileExpanded(false);
        else if (diff < -50) setIsMobileExpanded(true);
      }}
    >
      <div className="bg-white/95 backdrop-blur-3xl p-5 md:p-8 rounded-[48px] border border-slate-200 pointer-events-auto shadow-2xl flex flex-col gap-6 overflow-y-auto max-h-[85vh] md:max-h-full scrollbar-hide">
        
        <div onClick={() => setIsMobileExpanded(!isMobileExpanded)} className="md:hidden w-16 h-1.5 bg-slate-300 rounded-full mx-auto -mb-2 shrink-0 cursor-pointer" />

        <div className="flex justify-between items-center bg-slate-100/95 p-1 rounded-[28px] shrink-0 sticky top-0 z-50 border border-slate-200 shadow-sm">
          {STEPS.map((step, i) => {
            const isFlashing = i === (currentStep + 1) && isNextStepFlashing;
            return (
                <button 
                  key={step.id} 
                  onClick={() => handleStepClick(i)} 
                  className={`flex-1 py-4 px-0.5 rounded-2xl flex flex-col items-center gap-1 transition-all ${i === currentStep ? 'bg-white shadow-lg text-[#ff5f1f]' : 'text-slate-400 hover:text-slate-600'} ${isFlashing ? 'animate-pulse ring-2 ring-[#ff5f1f]/30' : ''}`}
                >
                  <i className={`fas ${step.icon} text-[13px] ${i === currentStep && isMobileExpanded ? 'animate-pulse' : ''} ${isFlashing ? 'text-[#ff5f1f]' : ''}`}></i>
                  <span className={`text-[7.5px] font-black uppercase tracking-tighter text-center leading-none ${i === currentStep && isMobileExpanded ? 'text-[#ff5f1f]' : ''} ${isFlashing ? 'text-[#ff5f1f]' : ''}`}>{step.label}</span>
                </button>
            );
          })}
        </div>

        <div className="flex-1 space-y-6">
          <div className="bg-orange-50/80 p-4 rounded-3xl border border-orange-100">
             <span className="text-[10px] font-black uppercase text-orange-500 mb-1 block">ИНСТРУКЦИЯ</span>
             <p className="text-slate-700 text-[12px] font-bold leading-tight whitespace-pre-line">{currentInstruction}</p>
          </div>

          {currentStep === 0 && <div className="space-y-6">
            <Slider label={t.width} value={house.plotWidth} min={10} max={100} onChange={(v: number) => setHouseAndValidate({ plotWidth: v })} />
            <Slider label={t.length} value={house.plotLength} min={10} max={150} onChange={(v: number) => setHouseAndValidate({ plotLength: v })} />
            <Slider label={t.gatePos} value={house.gatePosX} min={-house.plotWidth/2 + 3} max={house.plotWidth/2 - 3} onChange={(v: number) => setHouse(p => ({...p, gatePosX: v}))} />
            
            <div className="bg-slate-50 p-6 rounded-[32px] border border-slate-100 flex justify-between items-center">
               <div className="flex flex-col">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{t.plotArea}</span>
                  <span className="text-slate-900 font-black text-3xl">{(house.plotWidth * house.plotLength / 100).toFixed(1)}</span>
               </div>
               <span className="bg-[#ff5f1f] text-white font-black px-4 py-2 rounded-xl text-xs uppercase tracking-widest">{t.sotka}</span>
            </div>

            <button 
              onClick={onBackToWelcome}
              className="w-full py-4 border-2 border-slate-100 rounded-2xl font-black uppercase text-[10px] text-slate-400 hover:bg-slate-50 transition-all flex items-center justify-center gap-2"
            >
              <i className="fas fa-arrow-left"></i>
              {t.backToStyles}
            </button>
          </div>}

          {currentStep === 1 && <div className="space-y-6">
            <div className="bg-[#0f172a] p-8 rounded-[40px] grid grid-cols-2 gap-6 shadow-2xl">
               <div className="flex flex-col"><span className="text-[9px] font-black uppercase text-slate-500 mb-1">{t.totalArea}</span><span className="text-white text-3xl font-black">{Math.round(totalArea)} <span className="text-[#ff5f1f] text-xs">M²</span></span></div>
               <div className="flex flex-col"><span className="text-[9px] font-black uppercase text-slate-500 mb-1">{t.floorArea}</span><span className="text-white text-3xl font-black">{Math.round(fArea)} <span className="text-[#ff5f1f] text-xs">M²</span></span></div>
               <button onClick={() => setHouse(p => ({...p, houseRotation: p.houseRotation + Math.PI/2}))} className="col-span-2 py-4 bg-[#ff5f1f] text-white rounded-[20px] font-black uppercase text-[10px]"><i className="fas fa-redo mr-2"></i>{t.rotateHouse}</button>
            </div>
            <Slider label={t.width} value={house.houseWidth} min={4} max={house.plotWidth-6} onChange={(v: number) => setHouseAndValidate({ houseWidth: v })} />
            <Slider label={t.length} value={house.houseLength} min={4} max={house.plotLength-6} onChange={(v: number) => setHouseAndValidate({ houseLength: v })} />
            <div className="flex bg-slate-50 p-2 rounded-[28px] gap-1">
              {[1, 2, 3].map(n => (<button key={n} onClick={() => setHouse(p => ({...p, floors: n}))} className={`flex-1 py-5 rounded-[22px] font-black text-[13px] uppercase transition-all ${house.floors === n ? 'bg-slate-900 text-white' : 'text-slate-400'}`}>{n} {t.floors}</button>))}
            </div>
          </div>}

          {currentStep === 2 && (
            <div className="space-y-6">
              <div className="bg-[#0f172a] p-5 rounded-[32px] space-y-6">
                {house.calculatedPlan?.map((floor, fIdx) => {
                    const floorArea = house.houseWidth * house.houseLength;
                    const wallArea = floorArea * WALL_RATIO;
                    const hallArea = floorArea * HALL_RATIO;
                    return (
                      <div key={`floor-${fIdx}`} className="space-y-4 border-b border-slate-800 pb-6 last:border-none last:pb-0">
                        <div className="flex justify-between items-center text-white font-black text-[12px] uppercase">
                          <span>Этаж {floor.floorNumber}</span>
                          <span className="text-[#ff5f1f]">{Math.round(floorArea)} м²</span>
                        </div>
                        <div className="space-y-2">
                          {floor.rooms.map(room => (
                              <div key={room.id} className="flex items-center gap-2 group">
                                <input type="text" value={room.name} onChange={e => updateRoom(fIdx, room.id, { name: e.target.value })} className="flex-1 bg-transparent border-none text-[12px] font-bold text-slate-300 outline-none" />
                                <div className="flex items-center bg-slate-800 px-2 py-1.5 rounded-xl border border-slate-700/50">
                                  <input 
                                    type="text" 
                                    inputMode="numeric" 
                                    pattern="[0-9]*"
                                    value={Math.round(room.area)} 
                                    onChange={e => {
                                      const cleanVal = e.target.value.replace(/\D/g, '');
                                      updateRoom(fIdx, room.id, { area: parseInt(cleanVal) || 0 });
                                    }} 
                                    className={`w-14 bg-transparent text-[14px] font-black text-right outline-none ${room.isLocked ? 'text-[#ff5f1f]' : 'text-white'}`} 
                                  />
                                  <span className="text-[10px] text-slate-500 ml-1">м²</span>
                                  <button onClick={() => setHouse(prev => { if(!prev.calculatedPlan) return prev; const p=[...prev.calculatedPlan]; p[fIdx].rooms=p[fIdx].rooms.map(r=>r.id===room.id?{...r,isLocked:!r.isLocked}:r); return {...prev, calculatedPlan:p}})} className="ml-2 text-slate-500 hover:text-[#ff5f1f] transition-colors"><i className={`fas ${room.isLocked ? 'fa-lock' : 'fa-lock-open'}`}></i></button>
                                  <button onClick={() => deleteRoom(fIdx, room.id)} className="ml-3 text-red-500/50 hover:text-red-500 transition-colors"><i className="fas fa-trash"></i></button>
                                </div>
                              </div>
                          ))}
                          <div className="flex items-center gap-2 pt-2 border-t border-slate-800/50 opacity-60 italic">
                             <span className="flex-1 text-[11px] font-bold text-slate-400 uppercase">{t.wallsArea}</span>
                             <div className="bg-slate-800/50 px-3 py-2 rounded-xl text-white text-[11px] font-black">{Math.round(wallArea)} м²</div>
                          </div>
                          <div className="flex items-center gap-2 opacity-60 italic">
                             <span className="flex-1 text-[11px] font-bold text-slate-400 uppercase">{t.hallsArea}</span>
                             <div className="bg-slate-800/50 px-3 py-2 rounded-xl text-white text-[11px] font-black">{Math.round(hallArea)} м²</div>
                          </div>
                          {house.floors > 1 && (
                            <div className="flex items-center gap-2 opacity-60 italic">
                               <span className="flex-1 text-[11px] font-bold text-slate-400 uppercase">Лестничный марш</span>
                               <div className="bg-slate-800/50 px-3 py-2 rounded-xl text-white text-[11px] font-black">{STAIR_AREA} м²</div>
                            </div>
                          )}
                          <button onClick={() => addRoom(fIdx)} className="w-full py-3 border border-dashed border-slate-700 rounded-2xl text-[10px] font-black text-slate-500 uppercase hover:text-white transition-colors mt-2"><i className="fas fa-plus mr-2"></i>Добавить помещение</button>
                        </div>
                      </div>
                    );
                })}
              </div>
            </div>
          )}

          {currentStep === 3 && <div className="space-y-4">
            <ToggleObject label={t.pool} active={house.hasPool} onToggle={(v: boolean) => setHouse(p => ({...p, hasPool: v}))}>
              <Slider label={t.width} value={house.poolWidth} min={3} max={15} onChange={(v: number) => setHouse(p => ({...p, poolWidth: v}))} />
              <Slider label={t.depth} value={house.poolDepth} min={2} max={10} onChange={(v: number) => setHouse(p => ({...p, poolDepth: v}))} />
            </ToggleObject>
            <ToggleObject label={t.terrace} active={house.hasTerrace} onToggle={(v: boolean) => setHouse(p => ({...p, hasTerrace: v}))}>
              <Slider label={t.width} value={house.terraceWidth} min={3} max={15} onChange={(v: number) => setHouse(p => ({...p, terraceWidth: v}))} />
              <Slider label={t.depth} value={house.terraceDepth} min={3} max={10} onChange={(v: number) => setHouse(p => ({...p, terraceDepth: v}))} />
            </ToggleObject>
            <ToggleObject label={t.bath} active={house.hasBath} onToggle={(v: boolean) => setHouse(p => ({...p, hasBath: v}))}>
              <Slider label={t.width} value={house.bathWidth} min={3} max={12} onChange={(v: number) => setHouse(p => ({...p, bathWidth: v}))} />
              <Slider label={t.depth} value={house.bathDepth} min={3} max={12} onChange={(v: number) => setHouse(p => ({...p, bathDepth: v}))} />
            </ToggleObject>
            <ToggleObject label={t.bbq} active={house.hasBBQ} onToggle={(v: boolean) => setHouse(p => ({...p, hasBBQ: v}))}>
              <Slider label={t.width} value={house.bbqWidth} min={2} max={8} onChange={(v: number) => setHouse(p => ({...p, bbqWidth: v}))} />
              <Slider label={t.depth} value={house.bbqDepth} min={2} max={8} onChange={(v: number) => setHouse(p => ({...p, bbqDepth: v}))} />
            </ToggleObject>
            <ToggleObject label={t.hozblock} active={house.hasCustomObj} onToggle={(v: boolean) => setHouse(p => ({...p, hasCustomObj: v}))}>
              <Slider label={t.width} value={house.customObjWidth} min={2} max={10} onChange={(v: number) => setHouse(p => ({...p, customObjWidth: v}))} />
              <Slider label={t.depth} value={house.customObjDepth} min={2} max={10} onChange={(v: number) => setHouse(p => ({...p, customObjDepth: v}))} />
            </ToggleObject>
          </div>}

          {currentStep === 4 && <div className="space-y-4">
             <ToggleObject label={t.garage} active={house.hasGarage} onToggle={(v: boolean) => setHouse(p => ({...p, hasGarage: v}))}>
                <div className="flex gap-2 mb-4">
                  {[1, 2, 3].map(n => (<button key={n} onClick={() => setHouse(p => ({...p, garageCars: n}))} className={`flex-1 py-4 rounded-xl text-[12px] font-black uppercase ${house.garageCars === n ? 'bg-slate-900 text-white shadow-md' : 'bg-slate-100 text-slate-400'}`}>{n} {t.cars}</button>))}
                </div>
                <button onClick={() => setHouse(p => ({...p, garageRotation: p.garageRotation === 0 ? Math.PI/2 : 0}))} className="w-full py-4 bg-slate-100 border rounded-xl font-black uppercase text-[11px] shadow-sm"><i className="fas fa-redo mr-2"></i> ПОВЕРНУТЬ</button>
             </ToggleObject>
             <ToggleObject label={t.carport} active={house.hasCarport} onToggle={(v: boolean) => setHouse(p => ({...p, hasCarport: v}))}>
                <div className="flex gap-2 mb-4">
                  {[1, 2, 3].map(n => (<button key={n} onClick={() => setHouse(p => ({...p, carportCars: n}))} className={`flex-1 py-4 rounded-xl text-[12px] font-black uppercase ${house.carportCars === n ? 'bg-slate-900 text-white shadow-md' : 'bg-slate-100 text-slate-400'}`}>{n} {t.cars}</button>))}
                </div>
                <button onClick={() => setHouse(p => ({...p, carportRotation: p.carportRotation === 0 ? Math.PI/2 : 0}))} className="w-full py-4 bg-slate-100 border rounded-xl font-black uppercase text-[11px] shadow-sm"><i className="fas fa-redo mr-2"></i> ПОВЕРНУТЬ</button>
             </ToggleObject>
          </div>}

          {currentStep === 5 && <div className="space-y-6 pb-12">
            <div className="bg-white rounded-[32px] p-6 border shadow-lg space-y-5">
                <div className="flex justify-between items-center px-1">
                   <h4 className="text-[11px] font-black uppercase text-slate-400 tracking-widest">ДОПОЛНИТЕЛЬНАЯ ИНФОРМАЦИЯ</h4>
                   <span className="text-[10px] font-bold text-slate-300">{(house.extraWishes?.length || 0)}/1000</span>
                </div>
                <textarea 
                  maxLength={1000}
                  value={house.extraWishes}
                  onChange={e => setHouse(p => ({...p, extraWishes: e.target.value}))}
                  className="w-full bg-slate-50 border border-slate-100 rounded-2xl px-4 py-3 text-[14px] font-bold outline-none focus:border-[#ff5f1f] min-h-[140px] resize-none"
                  placeholder="Любые дополнительные пожелания к проекту (до 1000 символов)..."
                />

                <div className="space-y-3">
                  <h4 className="text-[11px] font-black uppercase text-slate-400 tracking-widest px-1">ПРИКРЕПИТЬ ФАЙЛЫ (МАКС. 180МБ)</h4>
                  <div className="flex flex-col gap-2.5">
                    {house.projectFiles.map((f, i) => (
                      <div key={i} className="flex justify-between items-center bg-slate-50 px-4 py-3 rounded-xl text-[12px] font-bold border border-slate-100">
                        <span className="truncate max-w-[200px]">{f.name}</span>
                        <button onClick={() => setHouse(p => ({...p, projectFiles: p.projectFiles.filter((_, idx) => idx !== i)}))} className="text-red-500 p-1"><i className="fas fa-times"></i></button>
                      </div>
                    ))}
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-5 border-2 border-dashed border-slate-200 rounded-2xl text-[12px] font-black text-slate-400 uppercase hover:bg-slate-50 transition-colors"
                    >
                      <i className="fas fa-paperclip mr-2"></i>Добавить файл
                    </button>
                    {fileError && <p className="text-[10px] text-red-500 font-bold text-center mt-1">{fileError}</p>}
                    <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
                  </div>
                </div>

                <div className="pt-2 space-y-3">
                  <button onClick={handleDownloadPassport} className="w-full py-5 bg-[#0f172a] text-white rounded-2xl font-black uppercase text-[12px] flex items-center justify-center gap-3"><i className={`fas ${isDownloadingPassport ? 'fa-spinner fa-spin' : 'fa-file-pdf'}`}></i>{t.downloadPassport}</button>
                  <button onClick={handleDownloadCalculation} className="w-full py-5 bg-[#ff5f1f] text-white rounded-2xl font-black uppercase text-[12px] flex items-center justify-center gap-3"><i className={`fas ${isDownloadingCalc ? 'fa-spinner fa-spin' : 'fa-file-invoice-dollar'}`}></i>{t.downloadCalculation}</button>
                </div>
            </div>

            <div className="bg-white rounded-[32px] p-6 border shadow-lg space-y-5">
                <div className="space-y-2">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">{t.emailPlaceholder}</span>
                    <input 
                        type="email" 
                        inputMode="email"
                        value={house.userEmail} 
                        onChange={e => setHouse(p => ({...p, userEmail: e.target.value}))}
                        className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-4 text-[16px] font-bold outline-none focus:border-[#ff5f1f]"
                        placeholder="example@mail.com"
                    />
                </div>
                {!house.userEmail && <p className="text-[11px] font-bold text-red-500 text-center px-4 leading-tight">{t.emailWarning}</p>}
                <button 
                    disabled={!house.userEmail || isOrdering}
                    onClick={handleOrderProject}
                    className={`w-full py-6 rounded-2xl font-black uppercase text-[12px] flex items-center justify-center gap-3 transition-all ${!house.userEmail || isOrdering ? 'bg-slate-100 text-slate-300' : 'bg-slate-900 text-white hover:bg-black shadow-xl'}`}
                >
                    <i className={`fas ${isOrdering ? 'fa-spinner fa-spin' : (orderSuccess ? 'fa-check' : 'fa-paper-plane')}`}></i>
                    {orderSuccess ? 'ПРОЕКТ ЗАКАЗАН' : t.orderProject}
                </button>
            </div>
          </div>}
        </div>

        {currentStep < 5 && (
          <button 
            onClick={handleContinue} 
            className="w-full py-6 bg-[#0f172a] text-white rounded-[32px] text-[14px] font-black uppercase tracking-widest flex items-center justify-center gap-3 shrink-0 active:scale-95 transition-transform"
          >
            {t.continue} <i className="fas fa-chevron-right text-[12px]"></i>
          </button>
        )}
      </div>

      <div className="fixed top-[-10000px] left-[-10000px] pointer-events-none">
          {/* ARCHITECTURAL PASSPORT TEMPLATE */}
          <div id="passport-doc-root" className="w-[1200px] bg-white p-12 flex flex-col gap-6 text-[#1e1e1e]">
              <div className="flex justify-between items-start border-b border-slate-200 pb-8">
                  <div>
                    <h1 className="text-5xl font-black uppercase tracking-tighter leading-none m-0">АРХИТЕКТУРНЫЙ ПАСПОРТ</h1>
                    <div className="flex gap-2 mt-3">
                       <span className="text-xl font-black text-slate-800 tracking-widest uppercase">STANDARD</span>
                       <span className="text-xl font-black text-[#ff5f1f] tracking-widest uppercase">ORDINARY</span>
                    </div>
                  </div>
                  <div className="text-right flex items-center gap-4">
                    <div className="flex flex-col items-end leading-none">
                       <span className="text-[12px] font-black text-[#1e1e1e]">PH HOME</span>
                       <span className="text-[14px] font-black text-[#ff5f1f] mt-1">+7 707 220 7261</span>
                       <span className="text-[11px] font-bold text-slate-400 lowercase">ph.parametric@gmail.com</span>
                    </div>
                    <img src="https://raw.githubusercontent.com/phparametric-cmd/ph/3a1686781dd89eb77cf6f7ca10c15c739ae48eff/Ph.jpeg" className="w-16 h-16 rounded-xl object-cover shadow-sm" />
                  </div>
              </div>

              <div className="grid grid-cols-2 gap-x-20 gap-y-3 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-6">
                  <div className="flex justify-between"><span>Проект №: <span className="text-[#1e1e1e] ml-2">{house.name}</span></span></div>
                  <div className="flex justify-between"><span>Заказчик: <span className="text-[#1e1e1e] ml-2">{house.userName || 'Клиент'}</span></span></div>
                  <div className="flex justify-between"><span>Телефон: <span className="text-[#1e1e1e] ml-2">{house.userPhone || '---'}</span></span></div>
                  <div className="flex justify-between"><span>Email: <span className="text-[#1e1e1e] ml-2">{house.userEmail || '---'}</span></span></div>
                  <div className="flex justify-between col-span-2"><span>Дата проекта: <span className="text-[#1e1e1e] ml-2">{house.projectDate}</span></span></div>
              </div>

              <div className="grid grid-cols-[1fr_1fr] gap-10 mt-2">
                  <div className="flex flex-col gap-8">
                      <div className="relative aspect-video bg-slate-50 rounded-[32px] overflow-hidden border border-slate-200 shadow-sm flex items-center justify-center p-1">
                          {house.styleImageUrl && (
                            <img src={house.styleImageUrl} className="max-w-full max-h-full object-contain" style={{ objectFit: 'contain' }} alt="Style visualization" />
                          )}
                          <div className="absolute top-4 left-4 bg-[#1e293b]/60 backdrop-blur-md px-4 py-1.5 rounded-full text-[9px] font-black text-white uppercase tracking-widest border border-white/20">Визуализация стиля</div>
                      </div>
                      <div className="relative aspect-square bg-[#f8fafc] rounded-[32px] overflow-hidden border border-slate-200 flex items-center justify-center p-10">
                          {house.sitePlanUrl ? (
                            <img src={house.sitePlanUrl} className="max-w-full max-h-full object-contain" style={{ objectFit: 'contain' }} alt="Site plan" />
                          ) : (
                            <div className="text-slate-300 font-black uppercase text-xl text-center">Генплан не сформирован</div>
                          )}
                          <div className="absolute top-4 left-4 bg-white/80 backdrop-blur-md px-4 py-1.5 rounded-full text-[9px] font-black text-[#1e1e1e] uppercase tracking-widest border border-slate-200 shadow-sm">Схема участка (Генплан)</div>
                      </div>
                      
                      {/* Описание стиля и пожелания */}
                      <div className="space-y-4">
                        <div className="bg-[#0f172a] p-6 rounded-[32px] text-white shadow-xl border border-white/10">
                            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-2">Концепция: {house.type}</h4>
                            <p className="text-[13px] font-medium leading-relaxed italic text-slate-200">"{house.styleDescription || 'Индивидуальное архитектурное решение.'}"</p>
                        </div>
                        {house.extraWishes && (
                          <div className="bg-slate-50 p-8 rounded-[32px] border border-slate-100 min-h-[160px] flex flex-col">
                            <h4 className="text-[12px] font-black uppercase tracking-widest mb-3 text-slate-400">Дополнительная информация</h4>
                            {/* Fixed: Line break every 50 characters */}
                            <p className="text-[13px] font-bold text-slate-700 italic whitespace-pre-wrap leading-relaxed flex-1">
                                {wrapText(house.extraWishes, 50)}
                            </p>
                          </div>
                        )}
                      </div>
                  </div>

                  <div className="flex flex-col gap-6">
                      <div className="bg-slate-50 rounded-[32px] p-6 border border-slate-100 flex flex-col gap-4">
                          <div className="flex items-center gap-3">
                             <div className="w-1.5 h-6 bg-[#ff5f1f] rounded-full" />
                             <h4 className="text-[14px] font-black uppercase tracking-widest">Ведомость строений</h4>
                          </div>
                          <div className="flex justify-between text-[11px] font-black uppercase text-slate-400 border-b border-slate-200 pb-2">
                             <span>Участок ({(house.plotWidth * house.plotLength / 100).toFixed(1)} сот.)</span>
                             <span className="text-[#1e1e1e]">{house.plotWidth}x{house.plotLength}м</span>
                          </div>
                          <div className="space-y-2">
                             <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Основной дом</span><span className="font-black text-slate-900">{house.houseWidth}x{house.houseLength}м ({Math.round(totalArea)} м²)</span></div>
                             {house.hasTerrace && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Терраса</span><span className="font-black text-slate-900">{house.terraceWidth}x{house.terraceDepth}м ({terraceArea} м²)</span></div>}
                             {house.hasPool && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Бассейн</span><span className="font-black text-slate-900">{house.poolWidth}x{house.poolDepth}м ({poolArea} м²)</span></div>}
                             {house.hasBath && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Баня</span><span className="font-black text-slate-900">{house.bathWidth}x{house.bathDepth}м ({bathArea} м²)</span></div>}
                             {house.hasBBQ && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Зона BBQ</span><span className="font-black text-slate-900">{house.bbqWidth}x{house.bbqDepth}м ({bbqArea} м²)</span></div>}
                             {house.hasGarage && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Гараж</span><span className="font-black text-slate-900">{house.garageCars} авто ({garageArea} м²)</span></div>}
                             {house.hasCarport && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">Навес</span><span className="font-black text-slate-900">{house.carportCars} авто ({carportArea} м²)</span></div>}
                             {house.hasCustomObj && <div className="flex justify-between text-[12px] font-bold"><span className="text-slate-500">{house.customObjLabel || 'Хозблок'}</span><span className="font-black text-slate-900">{house.customObjWidth}x{house.customObjDepth}м ({hozArea} м²)</span></div>}
                          </div>
                      </div>

                      <div className="bg-white rounded-[32px] p-6 border border-slate-100 flex flex-col gap-6 shadow-sm overflow-hidden">
                          <div className="text-center flex flex-col items-center">
                             <h4 className="text-[14px] font-black uppercase tracking-widest text-[#ff5f1f]">Экспликация помещений</h4>
                             <span className="text-[9px] font-black uppercase text-slate-400 mt-1">Общая площадь: {Math.round(totalArea)} м²</span>
                          </div>
                          <div className="space-y-6">
                             {house.calculatedPlan?.map(floor => {
                               const floorArea = house.houseWidth * house.houseLength;
                               return (
                               <div key={floor.floorNumber} className="space-y-2">
                                  <div className="flex justify-between items-center border-b border-slate-900 pb-1 mb-2">
                                     <span className="text-[12px] font-black uppercase">Этаж {floor.floorNumber}</span>
                                     <span className="text-[11px] font-black">{Math.round(floorArea)} м²</span>
                                  </div>
                                  <div className="flex flex-col gap-1">
                                     {floor.rooms.map(r => (
                                       <div key={r.id} className="flex justify-between items-center text-[10px] font-bold border-b border-slate-50 pb-0.5">
                                          <span className="text-slate-600">{r.name}</span>
                                          <span className="font-black text-slate-900">{Math.round(r.area)} м²</span>
                                       </div>
                                     ))}
                                     <div className="flex justify-between items-center text-[10px] font-bold border-b border-slate-50 pb-0.5 italic text-slate-400">
                                        <span>{t.wallsArea}</span>
                                        <span>{Math.round(floorArea * WALL_RATIO)} м²</span>
                                     </div>
                                     <div className="flex justify-between items-center text-[10px] font-bold border-b border-slate-50 pb-0.5 italic text-slate-400">
                                        <span>{t.hallsArea}</span>
                                        <span>{Math.round(floorArea * HALL_RATIO)} м²</span>
                                     </div>
                                     {house.floors > 1 && (
                                       <div className="flex justify-between items-center text-[10px] font-bold border-b border-slate-50 pb-0.5 italic text-slate-400">
                                          <span>Лестничный марш</span>
                                          <span>{STAIR_AREA} м²</span>
                                       </div>
                                     )}
                                  </div>
                               </div>
                             )})}
                          </div>
                      </div>
                  </div>
              </div>
          </div>

          {/* COST CALCULATION TEMPLATE */}
          <div id="calculation-doc-root" className="w-[1200px] h-[1690px] bg-white p-16 flex flex-col text-[#1e1e1e] relative overflow-hidden">
              <div className="flex justify-between items-start shrink-0 mb-8">
                  <div>
                    <h1 className="text-3xl font-black uppercase tracking-tighter leading-none m-0">ПРЕДВАРИТЕЛЬНАЯ СТОИМОСТЬ</h1>
                    <div className="mt-2">
                       <span className="text-base font-black text-[#ff5f1f] tracking-[0.3em] uppercase leading-tight block">РАЗРАБОТКИ ПРОЕКТА</span>
                    </div>
                  </div>
                  <div className="text-right flex items-center gap-6">
                    <div className="flex flex-col items-end leading-none">
                       <span className="text-[11px] font-black">PH HOME</span>
                       <span className="text-[14px] font-black text-[#ff5f1f] mt-1">+7 707 220 7261</span>
                       <span className="text-[9px] font-bold text-slate-400 lowercase">ph.parametric@gmail.com</span>
                    </div>
                    <img src="https://raw.githubusercontent.com/phparametric-cmd/ph/3a1686781dd89eb77cf6f7ca10c15c739ae48eff/Ph.jpeg" className="w-16 h-16 rounded-xl object-cover shadow-md" />
                  </div>
              </div>

              <div className="grid grid-cols-[1.1fr_1fr] gap-12 flex-1 items-stretch">
                  <div className="flex flex-col gap-8 h-full">
                      <h2 className="text-xl font-black uppercase tracking-widest mb-1">ДЕТАЛИЗАЦИЯ СТОИМОСТИ</h2>
                      
                      <div className="bg-[#0f172a] p-8 rounded-[28px] flex justify-between items-center text-white shadow-lg">
                          <span className="text-sm font-black uppercase tracking-widest">АРХИТЕКТУРНЫЙ ПАКЕТ</span>
                          <span className="text-lg font-black">{archPrice.toLocaleString()} ₸</span>
                      </div>

                      <div className="bg-[#f8fafc] p-8 rounded-[28px] flex justify-between items-center text-[#1e293b] border border-slate-100">
                          <span className="text-sm font-black uppercase tracking-widest">ЛАНДШАФТ И УЧАСТОК</span>
                          <span className="text-lg font-black">{(landscapeFixedTotal + sitingPrice + structureAreaPrice).toLocaleString()} ₸</span>
                      </div>

                      <div className="px-8 space-y-4">
                         <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">ДЕТАЛИЗАЦИЯ УЧАСТКА</span>
                         <div className="space-y-3">
                           <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>{t.sitingCost}</span><span className="font-black text-slate-900">{sitingPrice.toLocaleString()} ₸</span></div>
                           <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>{t.structureAreaCost} ({totalStructuresArea} м²)</span><span className="font-black text-slate-900">{structureAreaPrice.toLocaleString()} ₸</span></div>
                           
                           {house.hasTerrace && <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>ТЕРРАСА (БАЗА)</span><span className="font-black text-slate-900">{terraceFixed.toLocaleString()} ₸</span></div>}
                           {house.hasPool && <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>БАССЕЙН (БАЗА)</span><span className="font-black text-slate-900">{poolFixed.toLocaleString()} ₸</span></div>}
                           {house.hasBath && <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>БАНЯ (БАЗА)</span><span className="font-black text-slate-900">{bathFixed.toLocaleString()} ₸</span></div>}
                           {house.hasBBQ && <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>ЗОНА BBQ (БАЗА)</span><span className="font-black text-slate-900">{bbqFixed.toLocaleString()} ₸</span></div>}
                           {house.hasGarage && <div className="flex justify-between text-[11px] font-bold border-b border-slate-50 pb-1.5"><span>ГАРАЖ (БАЗА)</span><span className="font-black text-slate-900">{garageFixed.toLocaleString()} ₸</span></div>}
                         </div>
                      </div>

                      <div className="mt-auto bg-[#0f172a] p-10 rounded-[32px] flex flex-col gap-2 shadow-xl relative overflow-hidden">
                          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">ИТОГО К ИНВЕСТИЦИЯМ</span>
                          <div className="flex items-center gap-4">
                             <span className="text-2xl font-black text-white tracking-tighter">{grandTotal.toLocaleString()}</span>
                             <span className="text-xl font-black text-[#ff5f1f]">₸</span>
                          </div>
                          <div className="absolute right-0 bottom-0 top-0 w-3 bg-[#ff5f1f]" />
                      </div>
                  </div>

                  <div className="flex flex-col gap-8 h-full">
                      <h2 className="text-xl font-black uppercase tracking-widest mb-1">СОСТАВ ПРОЕКТА</h2>
                      
                      <div className="space-y-6">
                         <div className="bg-slate-50 p-6 rounded-[28px]">
                            <span className="bg-[#ff5f1f] text-white text-[9px] font-black px-2.5 py-1.2 rounded-full uppercase mb-3 inline-block tracking-widest">МОДЕЛЬ:</span>
                            <p className="text-[12px] font-bold text-slate-600 leading-relaxed">- Разборный макет Вашего дома в масштабе 1:50</p>
                         </div>
                         
                         <div className="bg-slate-50 p-6 rounded-[28px]">
                            <span className="bg-[#ff5f1f] text-white text-[9px] font-black px-2.5 py-1.2 rounded-full uppercase mb-3 inline-block tracking-widest">ЧЕРТЕЖИ ЭСКИЗНОГО ПРОЕКТА:</span>
                            <ul className="space-y-2">
                               {['Генплан участка', 'Перспективные виды', 'Планы этажей', 'Фасадные решения', 'Схема расстановки мебели'].map(item => (
                                 <li key={item} className="flex items-center gap-2 text-[12px] font-bold text-slate-800">
                                   <div className="w-1.5 h-1.5 rounded-full bg-[#ff5f1f]" /> {item}
                                 </li>
                               ))}
                            </ul>
                         </div>
                      </div>

                      <div className="flex flex-col gap-4 mt-auto">
                          <div className="relative aspect-video bg-slate-100 rounded-[28px] overflow-hidden border border-slate-200 shadow-sm flex items-center justify-center p-2">
                             <img 
                                src={MOCKUP_PHOTO_URL} 
                                className="max-w-full max-h-full object-contain" 
                                style={{ objectFit: 'contain' }}
                                alt="Model Mockup" 
                             />
                             <div className="absolute top-3 left-3 bg-white/90 backdrop-blur px-2 py-1 rounded-full text-[8px] font-black shadow-sm uppercase tracking-widest">Архитектурный макет</div>
                          </div>
                      </div>
                  </div>
              </div>

              <div className="mt-8 pt-6 flex justify-center border-t border-slate-100 shrink-0">
                 <span className="text-[9px] font-bold text-slate-300 uppercase tracking-[0.5em]">PH HOME ARCHITECTURE SYSTEM • 2025</span>
              </div>
          </div>
      </div>
    </div>
  );
};

export default Controls;
